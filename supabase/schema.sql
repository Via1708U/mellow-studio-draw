-- 慢慢画室 Supabase 初始化脚本
-- 在 Supabase Dashboard → SQL Editor 一次性执行
-- 所有 RLS 策略均为幂等写法（DROP IF EXISTS + CREATE），可安全重复运行
-- 执行完后需手动在 Dashboard 勾选 Realtime publication（见 README / DEPLOYMENT）
--
-- ⚠️ 必须用 postgres 超级用户执行（Supabase SQL Editor 默认就是 postgres）。
--    协同房间的权限函数是 SECURITY DEFINER，只有 owner = postgres（自带 BYPASSRLS）
--    才能真正绕过 RLS，否则依旧报 infinite recursion detected in policy。
--    执行完可用文件末尾的验证 SQL 确认函数 owner。

-- ============================================================================
-- 0. 确保 pgcrypto 可用（gen_random_uuid 在此扩展里）
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. profiles — 用户公开资料，注册时自动插一行
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id       uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username      text,                         -- 显示昵称，允许重复
  avatar_url    text,                         -- 预留：头像 URL
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_any"   ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_self"  ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_self"  ON public.profiles;

CREATE POLICY "profiles_select_any" ON public.profiles
  FOR SELECT USING (true);

CREATE POLICY "profiles_insert_self" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE USING (auth.uid() = user_id)
              WITH CHECK (auth.uid() = user_id);

-- 新用户注册自动补一行 profile（username 默认是邮箱前缀）
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, username)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data->>'display_name',
      split_part(NEW.email, '@', 1),
      '慢慢同学'
    )
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 2. cloud_projects — 登录用户可选同步到云端的作品副本
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.cloud_projects (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name             text NOT NULL DEFAULT '未命名的美好',
  scene            jsonb NOT NULL,                -- 完整 Fabric JSON
  thumbnail        text,                          -- dataURL
  meta             jsonb NOT NULL DEFAULT '{}',   -- width, height, mode, paper
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  last_synced_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cloud_projects_owner_idx ON public.cloud_projects(owner_id, updated_at DESC);

ALTER TABLE public.cloud_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cloud_projects_select_owner" ON public.cloud_projects;
DROP POLICY IF EXISTS "cloud_projects_insert_owner" ON public.cloud_projects;
DROP POLICY IF EXISTS "cloud_projects_update_owner" ON public.cloud_projects;
DROP POLICY IF EXISTS "cloud_projects_delete_owner" ON public.cloud_projects;

CREATE POLICY "cloud_projects_select_owner" ON public.cloud_projects
  FOR SELECT USING (auth.uid() = owner_id);

CREATE POLICY "cloud_projects_insert_owner" ON public.cloud_projects
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "cloud_projects_update_owner" ON public.cloud_projects
  FOR UPDATE USING (auth.uid() = owner_id)
              WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "cloud_projects_delete_owner" ON public.cloud_projects
  FOR DELETE USING (auth.uid() = owner_id);

-- ============================================================================
-- 3. friendships — 双向好友请求 / 接受 / 拒绝 / 删除
--    约定：pending = receiver 还没回复；accepted = 是好友；rejected = 被拒绝
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.friendships (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status          text NOT NULL CHECK (status IN ('pending','accepted','rejected')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  responded_at    timestamptz,
  UNIQUE (requester_id, receiver_id)
);

CREATE INDEX IF NOT EXISTS friendships_req_idx    ON public.friendships(requester_id);
CREATE INDEX IF NOT EXISTS friendships_rec_idx    ON public.friendships(receiver_id);
CREATE INDEX IF NOT EXISTS friendships_status_idx ON public.friendships(status);

-- "我和对方已是 accepted 好友"判定函数，供协同房间 RLS 用。
-- 必须用 plpgsql：LANGUAGE sql 的简单函数会被 Postgres 内联展开，
-- 内联后 SECURITY DEFINER 失效，RLS 递归依旧。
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

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "friendships_select_participant" ON public.friendships;
DROP POLICY IF EXISTS "friendships_insert_requester"   ON public.friendships;
DROP POLICY IF EXISTS "friendships_update_participant" ON public.friendships;
DROP POLICY IF EXISTS "friendships_delete_participant" ON public.friendships;

CREATE POLICY "friendships_select_participant" ON public.friendships
  FOR SELECT USING (auth.uid() IN (requester_id, receiver_id));

CREATE POLICY "friendships_insert_requester" ON public.friendships
  FOR INSERT WITH CHECK (
    auth.uid() = requester_id
    AND requester_id <> receiver_id
    AND status = 'pending'
  );

-- UPDATE 拆分 USING 和 WITH CHECK：
--   USING    : receiver 只能处理 pending；requester 能取消自己的 pending 或删好友
--   WITH CHECK: receiver 处理 pending → accepted/rejected；
--             requester 取消 pending → rejected，删好友 accepted → pending
CREATE POLICY "friendships_update_participant" ON public.friendships
  FOR UPDATE
  USING (
    auth.uid() = requester_id
    OR (auth.uid() = receiver_id AND status = 'pending')
  )
  WITH CHECK (
    (auth.uid() = receiver_id AND status IN ('accepted','rejected'))
    OR (auth.uid() = requester_id AND status IN ('pending','rejected'))
  );

CREATE POLICY "friendships_delete_participant" ON public.friendships
  FOR DELETE USING (auth.uid() IN (requester_id, receiver_id));

-- ============================================================================
-- 4. collab_rooms — 协同房间本身
--    只建表 + 索引 + ENABLE RLS；策略放到最后统一加
--    （因为策略里的子查询要引用 collab_room_members）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.collab_rooms (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name            text NOT NULL DEFAULT '慢慢一间房',
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  snapshot        jsonb,                          -- 房主每 30 秒 + 关闭时写入的 Fabric scene
  created_at      timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz
);

ALTER TABLE public.collab_rooms ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 5. collab_room_members — 房间成员（role: owner / member / kicked）
--    必须在 collab_events 之前建（events RLS 同时引用 rooms + members）
--    策略放到最后统一加
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.collab_room_members (
  room_id   uuid NOT NULL REFERENCES public.collab_rooms(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role      text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member','kicked')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at   timestamptz,
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS collab_members_user_idx ON public.collab_room_members(user_id);

ALTER TABLE public.collab_room_members ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6. collab_events — 协同操作日志（Fabric op JSON）
--    只建表 + 索引 + ENABLE RLS；策略放到最后统一加
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.collab_events (
  id          bigserial PRIMARY KEY,
  room_id     uuid NOT NULL REFERENCES public.collab_rooms(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seq         bigint NOT NULL,                      -- per-room 单调递增
  op          jsonb NOT NULL,                       -- Fabric op: add / update / remove / group / undo / redo
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, seq)
);

CREATE INDEX IF NOT EXISTS collab_events_room_seq_idx ON public.collab_events(room_id, seq);

ALTER TABLE public.collab_events ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 7. 协同房间权限函数（PL/pgSQL + SECURITY DEFINER）
--
-- 为什么必须用 plpgsql：LANGUAGE sql 的简单函数会被 Postgres 内联展开，
-- 内联后 SECURITY DEFINER 直接失效，策略里仍然以当前用户身份查表，
-- 于是 collab_rooms ↔ collab_room_members 继续互相触发 → 无限递归。
-- PL/pgSQL 函数不会被内联，SECURITY DEFINER 才能生效。
--
-- 另外三条硬约束：
--   1) 每个函数体只查自己需要的那张表，函数之间禁止互相调用（无环路）；
--   2) 所有表名写全限定名 public.xxx；
--   3) SET search_path = public 固定搜索路径，防 search_path 注入。
--
-- 执行环境要求：在 Supabase SQL Editor 里执行（默认 postgres 超级用户），
-- 保证函数 owner = postgres，自带 BYPASSRLS，函数体内的查询才真正绕过 RLS。
-- ============================================================================

-- 房间的房主 id（房间不存在时返回 null）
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

-- 当前用户是否是该房间的房主（只查 collab_rooms）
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

-- 当前用户是否是该房间的正常成员（只查 collab_room_members）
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

-- 当前用户能否加入该房间（自包含，不调用其它函数）：
-- 房间 open + 自己不是房主 + 自己是房主的 accepted 好友 + 未被踢过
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

  -- 房间必须存在、处于 open 状态、且自己不是房主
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

  -- 自己必须与房主是 accepted 好友（直接查 friendships，不经 are_friends）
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

  -- 之前被踢过就不许再加入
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

-- 当前用户能否读写该房间数据（自包含：房主 或 正常成员）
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

-- 只给登录用户执行权限；anon 无权调用
REVOKE ALL ON FUNCTION public.collab_room_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_room_owner(uuid)     FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_room_member(uuid)    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_join_room(uuid)     FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_room(uuid)   FROM PUBLIC;
REVOKE ALL ON FUNCTION public.are_friends(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.collab_room_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_room_owner(uuid)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_room_member(uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_join_room(uuid)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_room(uuid)   TO authenticated;
GRANT EXECUTE ON FUNCTION public.are_friends(uuid, uuid) TO authenticated;

-- 确保函数 owner 是 postgres（超级用户自带 BYPASSRLS）。
-- CREATE OR REPLACE 会保留原有 owner，所以这里显式改一次；
-- 若当前连接不是超级用户则只提示、不中断。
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
      RAISE NOTICE '无法把 % 的 owner 设为 postgres：%', v_sig, SQLERRM;
    END;
  END LOOP;
END;
$$;

-- ============================================================================
-- 8. 三张协同表的 RLS 策略（策略内只调用上面的函数，不直接查询对方表）
-- ============================================================================

-- 8.0 先彻底清空这三张表的全部旧策略（动态按 pg_policies 删，不依赖名字）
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
  END LOOP;
  RAISE NOTICE '已清空 % 条协同表旧策略', v_count;
END;
$$;

-- --- collab_rooms ---
DROP POLICY IF EXISTS "collab_rooms_select_member" ON public.collab_rooms;
DROP POLICY IF EXISTS "collab_rooms_insert_owner"  ON public.collab_rooms;
DROP POLICY IF EXISTS "collab_rooms_update_owner"  ON public.collab_rooms;
DROP POLICY IF EXISTS "collab_rooms_delete_owner"  ON public.collab_rooms;

-- 房主 + 房间内正常成员可读
CREATE POLICY "collab_rooms_select_member" ON public.collab_rooms
  FOR SELECT USING (public.can_access_room(id));

CREATE POLICY "collab_rooms_insert_owner" ON public.collab_rooms
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

-- 只有房主能改房间（改名、写快照、关闭房间）
CREATE POLICY "collab_rooms_update_owner" ON public.collab_rooms
  FOR UPDATE USING (public.is_room_owner(id))
              WITH CHECK (public.is_room_owner(id));

CREATE POLICY "collab_rooms_delete_owner" ON public.collab_rooms
  FOR DELETE USING (public.is_room_owner(id));

-- --- collab_room_members ---
DROP POLICY IF EXISTS "collab_members_select_member" ON public.collab_room_members;
DROP POLICY IF EXISTS "collab_members_insert_friend" ON public.collab_room_members;
DROP POLICY IF EXISTS "collab_members_insert_owner"  ON public.collab_room_members;
DROP POLICY IF EXISTS "collab_members_update_role"   ON public.collab_room_members;
DROP POLICY IF EXISTS "collab_members_delete_allowed" ON public.collab_room_members;

-- 自己那行、房主、以及同房间正常成员之间互相可见
CREATE POLICY "collab_members_select_member" ON public.collab_room_members
  FOR SELECT USING (
    user_id = auth.uid() OR public.can_access_room(room_id)
  );

-- 加入房间：必须是房主的 accepted 好友 + 房间 open + 未被踢过
-- 房主建房间时插入自己的 owner 行单独放行
CREATE POLICY "collab_members_insert_self" ON public.collab_room_members
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (
      (role = 'member' AND public.can_join_room(room_id))
      OR (role = 'owner' AND public.is_room_owner(room_id))
    )
  );

-- 房主可把成员改为 kicked（踢出）；成员只能更新自己那行（退出时写 left_at），
-- 且任何情况下都不能把自己改成 kicked 之外还越权改别人的行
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

-- 房主可移除任意成员；成员可移除自己（退出房间）
CREATE POLICY "collab_members_delete_allowed" ON public.collab_room_members
  FOR DELETE USING (
    public.is_room_owner(room_id)
    OR (user_id = auth.uid() AND role <> 'kicked')
  );

-- --- collab_events ---
DROP POLICY IF EXISTS "collab_events_select_member" ON public.collab_events;
DROP POLICY IF EXISTS "collab_events_insert_member" ON public.collab_events;

-- 房主 + 房间内正常成员可读
CREATE POLICY "collab_events_select_member" ON public.collab_events
  FOR SELECT USING (public.can_access_room(room_id));

-- 只有房主或正常成员能以自己名义写 op
CREATE POLICY "collab_events_insert_member" ON public.collab_events
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND public.can_access_room(room_id)
  );

-- events 只读：不允许 UPDATE / DELETE（RLS 默认 deny，无需额外策略）

-- ============================================================================
-- 9. 执行后自检（可选，建议跑一遍确认无误）
-- ============================================================================

-- 9.1 六个权限函数的 owner 必须全是 postgres，language 必须全是 plpgsql，
--     security_definer 必须全是 true。任一项不符 → SECURITY DEFINER 不生效。
SELECT p.proname                    AS function_name,
       pg_get_userbyid(p.proowner)  AS owner,
       l.lanname                    AS language,
       p.prosecdef                  AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language  l ON l.oid = p.prolang
WHERE n.nspname = 'public'
  AND p.proname IN ('are_friends','collab_room_owner','is_room_owner',
                    'is_room_member','can_join_room','can_access_room')
ORDER BY p.proname;

-- 9.2 确认三张协同表的策略不再直接子查询对方表（正确结果应为 0 行）。
--     若返回行，说明旧策略没被删干净，需手动 DROP 后重跑本脚本。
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
