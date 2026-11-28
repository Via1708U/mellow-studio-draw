-- ============================================================================
-- 修复：collab_room_members / collab_rooms RLS 无限递归
--
-- 根因：LANGUAGE sql 的权限函数会被 Postgres 内联展开（inlining），
--       内联后 SECURITY DEFINER 失效，策略里实际以调用者身份查表，
--       于是 collab_rooms ↔ collab_room_members 的策略互相触发 → 无限递归。
-- 做法：① 彻底清空旧策略（动态按 pg_policies 删，不依赖名字）
--       ② 删除旧函数（含缺失或残留的 sql 版本）
--       ③ 用 PL/pgSQL 重建（plpgsql 函数不会被内联）
--       ④ 重建策略 + 校验
--
-- 执行：Supabase Dashboard → SQL Editor（默认 postgres 超级用户）→ 整段 Run
-- 本脚本幂等，可重复执行。
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 0. 执行前诊断：确认现状（language 若为 sql，正是递归原因）
-- ---------------------------------------------------------------------------
SELECT p.proname                    AS function_name,
       l.lanname                    AS language,
       p.prosecdef                  AS security_definer,
       pg_get_userbyid(p.proowner)  AS owner
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language  l ON l.oid = p.prolang
WHERE n.nspname = 'public'
  AND p.proname IN ('are_friends','collab_room_owner','is_room_owner',
                    'is_room_member','can_join_room','can_access_room')
ORDER BY p.proname;

SELECT tablename, policyname
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('collab_rooms','collab_room_members','collab_events')
ORDER BY tablename, policyname;


-- ---------------------------------------------------------------------------
-- 1. 清空三张协同表的全部旧策略（不依赖策略名，历史遗留也能删干净）
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_count int := 0;
BEGIN
  FOR r IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('collab_rooms','collab_room_members','collab_events')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
    v_count := v_count + 1;
    RAISE NOTICE '已删除策略: %.%', r.tablename, r.policyname;
  END LOOP;
  RAISE NOTICE '共删除 % 条旧策略', v_count;
END;
$$;


-- ---------------------------------------------------------------------------
-- 2. 删除旧函数（CASCADE 清理残留依赖；顺序无关，都已清空策略）
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.collab_room_owner(uuid)  CASCADE;
DROP FUNCTION IF EXISTS public.is_room_owner(uuid)      CASCADE;
DROP FUNCTION IF EXISTS public.is_room_member(uuid)     CASCADE;
DROP FUNCTION IF EXISTS public.can_join_room(uuid)      CASCADE;
DROP FUNCTION IF EXISTS public.can_access_room(uuid)    CASCADE;
DROP FUNCTION IF EXISTS public.are_friends(uuid, uuid)  CASCADE;


-- ---------------------------------------------------------------------------
-- 3. 重建权限函数
--
--    硬约束：
--    ① 全部 LANGUAGE plpgsql —— 不会被内联，SECURITY DEFINER 才真正生效；
--    ② 表名一律 public.xxx 全限定；
--    ③ SET search_path = public 防注入；
--    ④ 函数之间零调用（无环路）：每个函数体只直接查自己需要的表。
-- ---------------------------------------------------------------------------

-- 3.1 是否已是 accepted 好友（只查 friendships）
CREATE OR REPLACE FUNCTION public.are_friends(a uuid, b uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ok boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.friendships
    WHERE status = 'accepted'
      AND ((requester_id = a AND receiver_id = b)
        OR (requester_id = b AND receiver_id = a))
  ) INTO v_ok;
  RETURN COALESCE(v_ok, false);
END;
$$;

-- 3.2 房间房主 id（只查 collab_rooms）
CREATE OR REPLACE FUNCTION public.collab_room_owner(p_room uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  SELECT owner_id INTO v_owner
  FROM public.collab_rooms
  WHERE id = p_room;
  RETURN v_owner;
END;
$$;

-- 3.3 当前用户是否房主（只查 collab_rooms）
CREATE OR REPLACE FUNCTION public.is_room_owner(p_room uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ok  boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  SELECT EXISTS (
    SELECT 1
    FROM public.collab_rooms
    WHERE id = p_room
      AND owner_id = v_uid
  ) INTO v_ok;
  RETURN COALESCE(v_ok, false);
END;
$$;

-- 3.4 当前用户是否正常成员（只查 collab_room_members）
CREATE OR REPLACE FUNCTION public.is_room_member(p_room uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ok  boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  SELECT EXISTS (
    SELECT 1
    FROM public.collab_room_members
    WHERE room_id = p_room
      AND user_id = v_uid
      AND role <> 'kicked'
      AND left_at IS NULL
  ) INTO v_ok;
  RETURN COALESCE(v_ok, false);
END;
$$;

-- 3.5 能否加入房间（自包含：直接 JOIN 三张表，不调其它函数）
CREATE OR REPLACE FUNCTION public.can_join_room(p_room uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_open   boolean;
  v_friend boolean;
  v_kicked boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  -- 房间存在、open、且自己不是房主
  SELECT EXISTS (
    SELECT 1
    FROM public.collab_rooms
    WHERE id = p_room
      AND status = 'open'
      AND owner_id <> v_uid
  ) INTO v_open;
  IF NOT COALESCE(v_open, false) THEN
    RETURN false;
  END IF;

  -- 与房主是 accepted 好友（直接查 friendships）
  SELECT EXISTS (
    SELECT 1
    FROM public.collab_rooms r
    JOIN public.friendships f
      ON f.status = 'accepted'
     AND ((f.requester_id = v_uid AND f.receiver_id = r.owner_id)
       OR (f.requester_id = r.owner_id AND f.receiver_id = v_uid))
    WHERE r.id = p_room
  ) INTO v_friend;
  IF NOT COALESCE(v_friend, false) THEN
    RETURN false;
  END IF;

  -- 未被踢过
  SELECT EXISTS (
    SELECT 1
    FROM public.collab_room_members
    WHERE room_id = p_room
      AND user_id = v_uid
      AND role = 'kicked'
  ) INTO v_kicked;

  RETURN NOT COALESCE(v_kicked, false);
END;
$$;

-- 3.6 能否读写房间数据（自包含：房主 或 正常成员，不调其它函数）
CREATE OR REPLACE FUNCTION public.can_access_room(p_room uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.collab_rooms
    WHERE id = p_room
      AND owner_id = v_uid
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.collab_room_members
    WHERE room_id = p_room
      AND user_id = v_uid
      AND role <> 'kicked'
      AND left_at IS NULL
  );
END;
$$;


-- ---------------------------------------------------------------------------
-- 4. 权限：只给登录用户；并把 owner 统一改成 postgres（自带 BYPASSRLS）
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.collab_room_owner(uuid)  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_room_owner(uuid)      FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_room_member(uuid)     FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_join_room(uuid)      FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_room(uuid)    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.are_friends(uuid, uuid)  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.collab_room_owner(uuid)  TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_room_owner(uuid)      TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_room_member(uuid)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_join_room(uuid)      TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_room(uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.are_friends(uuid, uuid)  TO authenticated;

DO $$
DECLARE
  v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public.collab_room_owner(uuid)',
    'public.is_room_owner(uuid)',
    'public.is_room_member(uuid)',
    'public.can_join_room(uuid)',
    'public.can_access_room(uuid)',
    'public.are_friends(uuid, uuid)'
  ] LOOP
    BEGIN
      EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', v_sig);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE '无法把 % 的 owner 设为 postgres（当前非超级用户？）：%', v_sig, SQLERRM;
    END;
  END LOOP;
END;
$$;


-- ---------------------------------------------------------------------------
-- 5. 重建策略（策略体内只调用上面的函数，绝不直接子查询另一张协同表）
-- ---------------------------------------------------------------------------

-- 5.1 collab_rooms
CREATE POLICY "collab_rooms_select_member" ON public.collab_rooms
  FOR SELECT USING (public.can_access_room(id));

CREATE POLICY "collab_rooms_insert_owner" ON public.collab_rooms
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "collab_rooms_update_owner" ON public.collab_rooms
  FOR UPDATE USING (public.is_room_owner(id))
              WITH CHECK (public.is_room_owner(id));

CREATE POLICY "collab_rooms_delete_owner" ON public.collab_rooms
  FOR DELETE USING (public.is_room_owner(id));

-- 5.2 collab_room_members
CREATE POLICY "collab_members_select_member" ON public.collab_room_members
  FOR SELECT USING (
    user_id = auth.uid() OR public.can_access_room(room_id)
  );

CREATE POLICY "collab_members_insert_self" ON public.collab_room_members
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (
      (role = 'member' AND public.can_join_room(room_id))
      OR (role = 'owner' AND public.is_room_owner(room_id))
    )
  );

CREATE POLICY "collab_members_update_allowed" ON public.collab_room_members
  FOR UPDATE
  USING (
    public.is_room_owner(room_id)
    OR (user_id = auth.uid() AND role <> 'kicked')
  )
  WITH CHECK (
    (public.is_room_owner(room_id) AND role IN ('member','kicked','owner'))
    OR (user_id = auth.uid() AND role = 'member')
  );

CREATE POLICY "collab_members_delete_allowed" ON public.collab_room_members
  FOR DELETE USING (
    public.is_room_owner(room_id)
    OR (user_id = auth.uid() AND role <> 'kicked')
  );

-- 5.3 collab_events
CREATE POLICY "collab_events_select_member" ON public.collab_events
  FOR SELECT USING (public.can_access_room(room_id));

CREATE POLICY "collab_events_insert_member" ON public.collab_events
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND public.can_access_room(room_id)
  );

-- events 只读：不建 UPDATE / DELETE 策略（默认 deny）


-- ---------------------------------------------------------------------------
-- 6. 校验
--   6.1 应返回 0 行；有行说明策略体里仍在直接查另一张协同表
--   6.2 六行全部应为：language = plpgsql，security_definer = true，owner = postgres
-- ---------------------------------------------------------------------------
SELECT tablename, policyname, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    (tablename = 'collab_rooms'
      AND (coalesce(qual,'') || coalesce(with_check,'')) ~* 'collab_room_members')
    OR
    (tablename = 'collab_room_members'
      AND (coalesce(qual,'') || coalesce(with_check,'')) ~* 'collab_rooms')
    OR
    (tablename = 'collab_events'
      AND (coalesce(qual,'') || coalesce(with_check,'')) ~* 'collab_room')
  );

-- 6.2 函数体检（这条放在最后，确保 SQL Editor 展示的就是它）
SELECT p.proname                    AS function_name,
       l.lanname                    AS language,
       p.prosecdef                  AS security_definer,
       pg_get_userbyid(p.proowner)  AS owner
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language  l ON l.oid = p.prolang
WHERE n.nspname = 'public'
  AND p.proname IN ('are_friends','collab_room_owner','is_room_owner',
                    'is_room_member','can_join_room','can_access_room')
ORDER BY p.proname;
