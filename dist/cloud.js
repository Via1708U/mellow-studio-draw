// Supabase 数据层：profiles / cloud_projects / friendships / collab_*
// 所有 RLS 都要求 auth，所以匿名用户调用任一方法都会返回 401。
import {SUPABASE_URL, SUPABASE_ANON_KEY} from './supabase-config.js?v=2';
import {t} from './i18n.js';

let client = null;
let configured = null;

export function supabaseClient() {
  if (!configured) {
    configured = Boolean(
      globalThis.supabase?.createClient &&
      SUPABASE_URL &&
      SUPABASE_ANON_KEY
    );
    if (configured && !client) {
      try {
        client = globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}
        });
      } catch { client = null; configured = false; }
    }
  }
  return client;
}

// 注意：configured 只在 supabaseClient() 里惰性求值，所以这里必须先触发一次初始化，
// 否则未调用过任何云方法的页面（例如刚打开好友面板）会一直读到 null → 误判为"未配置"。
export function isCloudConfigured() {
  supabaseClient();
  return configured === true;
}

export class CloudError extends Error {
  constructor(message, {code = '', status = 0} = {}) {
    super(message);
    this.name = 'CloudError';
    this.code = code;
    this.status = status;
  }
}

function requireClient() {
  const c = supabaseClient();
  if (!c) throw new CloudError(t('还没有配置 Supabase，请先填 supabase-config.js。'), {code: 'NOT_CONFIGURED'});
  return c;
}

function requireSession(auth) {
  if (!auth?.isAuthenticated) throw new CloudError(t('请先登录。'), {code: 'UNAUTHENTICATED'});
}

function handle(result, label) {
  if (result.error) {
    const err = result.error;
    // PostgrestError: 一般是 401/403/409（RLS 拦截）；AuthError 已在 auth.js 转了
    const message = err.message || t('{label}未完成', {label});
    const status = err.code === 'PGRST116' ? 0 : (typeof err.status === 'number' ? err.status : 0);
    if (status === 401) throw new CloudError(t('登录已过期，请重新登录。'), {code: 'EXPIRED', status});
    if (status === 403) throw new CloudError(t('当前账号没有权限做这件事。'), {code: 'FORBIDDEN', status});
    if (/duplicate key|already exists/i.test(message)) throw new CloudError(t('这条记录已经存在了。'), {code: 'DUPLICATE', status});
    throw new CloudError(t('{label}失败：{message}', {label, message}), {code: err.code || '', status});
  }
  return result.data;
}

// 按用户名搜索用户（用于发送好友申请）
export async function searchProfiles(auth, keyword) {
  requireSession(auth);
  const client = requireClient();
  const q = String(keyword || '').trim();
  if (!q) return [];
  const data = handle(
    await client
      .from('profiles')
      .select('user_id,username,avatar_url')
      .ilike('username', `%${q}%`)
      .neq('user_id', auth.user.id)
      .limit(10),
    t('搜索用户')
  );
  return Array.isArray(data) ? data : [];
}

// ============================================================================
// Profiles
// ============================================================================
export async function upsertProfile(auth, {username, avatar_url} = {}) {
  requireSession(auth);
  const client = requireClient();
  return handle(await client.from('profiles').upsert({
    user_id: auth.user.id,
    username: username ?? auth.displayName,
    avatar_url: avatar_url ?? null
  }, {onConflict: 'user_id'}), t('更新个人资料'));
}

export async function getProfiles(ids) {
  if (!ids?.length) return [];
  const client = requireClient();
  return handle(await client.from('profiles').select('user_id, username, avatar_url, created_at').in('user_id', ids), t('读取用户资料'));
}

// ============================================================================
// Cloud projects
// ============================================================================
export async function listCloudProjects(auth) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('cloud_projects')
      .select('id, name, thumbnail, updated_at, meta')
      .order('updated_at', {ascending: false}),
    t('读取云端作品')
  );
}

// upsertProject：如果传 project.id 已经在云端存在，会覆盖；否则新建。
// 和 IndexedDB 双向同步时，两边 id 保持一致，这样"本地改完→推云端"不会变另一条。
export async function upsertProject(auth, project) {
  requireSession(auth);
  const client = requireClient();
  const now = Date.now();
  const row = {
    id: project.id,
    owner_id: auth.user.id,
    name: project.name || t('未命名的美好'),
    scene: project.scene,
    thumbnail: project.thumbnail || '',
    meta: {
      paper: project.paper, schema: project.schema, version: project.version,
      width: project.width, height: project.height, mode: project.mode,
      // 电子手账：分页内容、书籍信息、当前页
      pages: project.pages || null,
      book: project.book || null,
      pageIndex: project.pageIndex || 0
    },
    updated_at: new Date(now).toISOString(),
    last_synced_at: new Date(now).toISOString()
  };
  return handle(
    await client.from('cloud_projects').upsert(row, {onConflict: 'id'}),
    t('保存到云端')
  );
}

export async function fetchCloudProject(auth, id) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('cloud_projects').select('*').eq('id', id).maybeSingle(),
    t('读取云端作品')
  );
}

export async function deleteCloudProject(auth, id) {
  requireSession(auth);
  const client = requireClient();
  return handle(await client.from('cloud_projects').delete().eq('id', id), t('删除云端作品'));
}

// ============================================================================
// Friendships
// ============================================================================
// "我发出去的 + 发给我的 accepted 好友" → 好友列表
export async function listFriends(auth) {
  requireSession(auth);
  const client = requireClient();
  const uid = auth.user.id;
  const rows = handle(
    await client.from('friendships')
      .select('requester_id, receiver_id, status, responded_at')
      .or(`requester_id.eq.${uid},receiver_id.eq.${uid}`),
    t('读取好友列表')
  ) || [];
  const accepted = rows.filter(r => r.status === 'accepted');
  const ids = accepted.map(r => r.requester_id === uid ? r.receiver_id : r.requester_id);
  const profiles = ids.length ? await getProfiles(ids) : [];
  return accepted.map(r => {
    const friendId = r.requester_id === uid ? r.receiver_id : r.requester_id;
    const p = profiles.find(x => x.user_id === friendId);
    return {
      user_id: friendId,
      username: p?.username || t('慢慢同学'),
      avatar_url: p?.avatar_url || null,
      friendship_id: r.id,
      status: 'accepted',
      responded_at: r.responded_at
    };
  });
}

// 待我处理的 pending 请求（receiver_id = 我）
export async function listPendingRequests(auth) {
  requireSession(auth);
  const client = requireClient();
  const rows = handle(
    await client.from('friendships')
      .select('id, requester_id, status, created_at')
      .eq('receiver_id', auth.user.id).eq('status', 'pending'),
    t('读取好友请求')
  ) || [];
  const profiles = rows.length ? await getProfiles(rows.map(r => r.requester_id)) : [];
  return rows.map(r => ({
    friendship_id: r.id,
    user_id: r.requester_id,
    username: profiles.find(x => x.user_id === r.requester_id)?.username || t('慢慢同学'),
    created_at: r.created_at
  }));
}

export async function sendFriendRequest(auth, receiverId) {
  requireSession(auth);
  if (receiverId === auth.user.id) throw new CloudError(t('不能把自己加为好友。'), {code: 'SELF_FRIEND'});
  const client = requireClient();
  // 先查现有记录：如果已有一条 rejected 行，改为 pending（重发）；accepted 则报错
  const existing = handle(
    await client.from('friendships')
      .select('id, status')
      .or(`requester_id.eq.${auth.user.id},receiver_id.eq.${auth.user.id}`)
      .or(`requester_id.eq.${receiverId},receiver_id.eq.${receiverId}`),
    t('检查已有好友关系')
  ) || [];
  const bidirectional = existing.filter(r =>
    (r.requester_id === auth.user.id && r.receiver_id === receiverId) ||
    (r.requester_id === receiverId && r.receiver_id === auth.user.id)
  );
  const cur = bidirectional[0];
  if (cur?.status === 'accepted') throw new CloudError(t('你们已经是好友了。'), {code: 'ALREADY_FRIENDS'});
  if (cur?.status === 'pending') throw new CloudError(t('已经在等对方回复了。'), {code: 'ALREADY_PENDING'});
  if (cur?.status === 'rejected') {
    return handle(
      await client.from('friendships')
        .update({status: 'pending', responded_at: null})
        .eq('id', cur.id),
      t('重新发送好友请求')
    );
  }
  return handle(
    await client.from('friendships')
      .insert({requester_id: auth.user.id, receiver_id: receiverId, status: 'pending'}),
    t('发送好友请求')
  );
}

export async function respondFriendRequest(auth, friendshipId, accept) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('friendships')
      .update({status: accept ? 'accepted' : 'rejected', responded_at: new Date().toISOString()})
      .eq('id', friendshipId)
      .eq('receiver_id', auth.user.id)
      .eq('status', 'pending'),
    accept ? t('接受好友请求') : t('拒绝好友请求')
  );
}

export async function deleteFriendship(auth, friendshipId) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('friendships').delete().eq('id', friendshipId),
    t('删除好友')
  );
}

export async function isAcceptedFriend(auth, otherId) {
  if (!auth?.user?.id || !otherId) return false;
  const client = requireClient();
  const rows = handle(
    await client.from('friendships')
      .select('id')
      .eq('status', 'accepted')
      .or(`and(requester_id.eq.${auth.user.id},receiver_id.eq.${otherId}),and(requester_id.eq.${otherId},receiver_id.eq.${auth.user.id})`)
      .limit(1),
    t('检查好友关系')
  );
  return Boolean(rows && rows.length);
}

// ============================================================================
// Collab rooms
// ============================================================================
export async function createRoom(auth, {name} = {}) {
  requireSession(auth);
  const client = requireClient();
  const roomId = crypto.randomUUID();
  // 一条事务式插入：先 room，再 owner member。用 RPC 简化（Postgres 里不能一条事务同时插两个表）
  // 所以分两步；owner 自己那行用 "collab_members_insert_owner" policy。
  await handle(
    await client.from('collab_rooms').insert({
      id: roomId, owner_id: auth.user.id, name: name || t('慢慢一间房'), snapshot: null
    }),
    t('创建协同房间')
  );
  await handle(
    await client.from('collab_room_members').insert({room_id: roomId, user_id: auth.user.id, role: 'owner'}),
    t('加入房间')
  );
  return roomId;
}

export async function getRoom(auth, roomId) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_rooms').select('*').eq('id', roomId).maybeSingle(),
    t('读取协同房间')
  );
}

export async function listMyRooms(auth) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_room_members')
      .select('room_id, role, left_at, collab_rooms ( id, name, status, closed_at, owner_id, created_at )')
      .eq('user_id', auth.user.id)
      .order('joined_at', {ascending: false}),
    t('读取我的协同房间')
  );
}

export async function joinRoom(auth, roomId) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_room_members').insert({room_id: roomId, user_id: auth.user.id, role: 'member'}),
    t('加入协同房间')
  );
}

export async function closeRoom(auth, roomId) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_rooms').update({status: 'closed', closed_at: new Date().toISOString()}).eq('id', roomId),
    t('关闭协同房间')
  );
}

export async function updateSnapshot(auth, roomId, scene) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_rooms').update({snapshot: scene}).eq('id', roomId).eq('owner_id', auth.user.id),
    t('保存房间快照')
  );
}

export async function kickMember(auth, roomId, userId) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_room_members').update({role: 'kicked', left_at: new Date().toISOString()})
      .eq('room_id', roomId).eq('user_id', userId)
      .neq('role', 'owner'),
    t('踢出成员')
  );
}

export async function leaveRoom(auth, roomId) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_room_members').update({left_at: new Date().toISOString()})
      .eq('room_id', roomId).eq('user_id', auth.user.id).eq('role', 'member'),
    t('退出协同房间')
  );
}

export async function listMembers(auth, roomId) {
  requireSession(auth);
  const client = requireClient();
  const rows = handle(
    await client.from('collab_room_members')
      .select('user_id, role, joined_at, left_at, profiles ( user_id, username, avatar_url )')
      .eq('room_id', roomId).order('role'),
    t('读取房间成员')
  );
  return (rows || []).map(r => ({
    user_id: r.user_id, role: r.role, joined_at: r.joined_at, left_at: r.left_at,
    username: r.profiles?.username || t('慢慢同学'), avatar_url: r.profiles?.avatar_url || null
  }));
}

export async function listEvents(auth, roomId, afterSeq = 0) {
  requireSession(auth);
  const client = requireClient();
  return handle(
    await client.from('collab_events').select('*').eq('room_id', roomId).gt('seq', afterSeq).order('seq'),
    t('读取协同事件')
  ) || [];
}

export async function postEvent(auth, roomId, op) {
  requireSession(auth);
  const client = requireClient();
  // seq 用一个简单的递增：先查最大 seq，然后 POSTGRES 端在 transaction 里会更稳。
  // 单写者（协同里每次只有一个人在执行操作）所以读-写不会出竞态；真要严格可改成 RPC。
  const max = await handle(
    await client.from('collab_events').select('seq').eq('room_id', roomId).order('seq', {ascending: false}).limit(1),
    t('取当前事件序号')
  );
  const seq = (max?.[0]?.seq || 0) + 1;
  return handle(
    await client.from('collab_events').insert({room_id: roomId, user_id: auth.user.id, seq, op}),
    t('发布协同操作')
  );
}

// ============================================================================
// Realtime 订阅：封装成 async iterator 风格，让调用方 on(event)
// ============================================================================
export function subscribeFriendshipChanges(auth, {onPendingRequest, onAccepted, onRemoved}) {
  const client = requireClient();
  if (!client || !auth?.user) return () => {};
  const channel = client.realtime.channel(`friendships:${auth.user.id}`, {
    config: {broadcast: {self: true}}
  }).on('postgres_changes',
    {event: '*', schema: 'public', table: 'friendships', filter: `receiver_id=eq.${auth.user.id}`},
    (payload) => {
      if (payload.eventType === 'INSERT' && payload.new?.status === 'pending') onPendingRequest?.(payload.new);
      if (payload.eventType === 'UPDATE' && payload.new?.status === 'accepted') onAccepted?.(payload.new);
      if (payload.eventType === 'DELETE') onRemoved?.(payload.old);
    }
  ).subscribe();
  return () => client.removeChannel(channel);
}

export function subscribeRoom(auth, roomId, {onEventInsert, onRoomUpdate, onMemberChange}) {
  const client = requireClient();
  if (!client || !auth?.user || !roomId) return () => {};
  const channel = client.realtime.channel(`room:${roomId}`, {
    config: {broadcast: {self: true}}
  })
    .on('postgres_changes',
      {event: 'INSERT', schema: 'public', table: 'collab_events', filter: `room_id=eq.${roomId}`},
      (payload) => onEventInsert?.(payload.new))
    .on('postgres_changes',
      {event: 'UPDATE', schema: 'public', table: 'collab_rooms', filter: `id=eq.${roomId}`},
      (payload) => onRoomUpdate?.(payload.new))
    .on('postgres_changes',
      {event: '*', schema: 'public', table: 'collab_room_members', filter: `room_id=eq.${roomId}`},
      (payload) => onMemberChange?.({eventType: payload.eventType, row: payload.new || payload.old}))
    .subscribe();
  return () => client.removeChannel(channel);
}

// 房间内的非持久化消息：光标位置、房主推送快照
export function sendRoomPresence(roomId, payload) {
  const client = requireClient();
  if (!client || !roomId) return;
  client.realtime.channel(`room:${roomId}`).send({event: 'presence', payload}).catch(() => {});
}

export function onRoomPresence(roomId, handler) {
  const client = requireClient();
  if (!client || !roomId) return () => {};
  const channel = client.realtime.channel(`room:${roomId}`).on('broadcast', {event: 'presence'}, ({payload}) => handler(payload)).subscribe();
  return () => client.removeChannel(channel);
}
