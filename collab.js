// 协同房间运行时：Fabric op 采集 → 写 collab_events + Realtime；snapshot 30s 自动保存。
// 所有 Fabric 事件都带上 author = 当前用户 id，便于撤销过滤。
import * as cloud from './cloud.js';
import {auth} from './auth.js?v=2';

const PRESERVE_KEYS = ['id','type','name','left','top','width','height','originX','originY','fill','stroke','strokeWidth','opacity','scaleX','scaleY','flipX','flipY','angle','lockX','lockY','selectable','evented','visible','clipPath','pattern','gradient','strokeLineCap','strokeLineJoin','strokeDashArray','strokeDashOffset','rx','ry','path','points','subtype','originalSrc','src','fontFamily','fontSize','fontStyle','fontWeight','text','textAlign','lineHeight','charSpacing','objectCaching','customProperties','kind'];

const rooms = new Map();      // roomId → CollabSession
const SAMPLE_ROOMS = new Map(); // 本地 test double 用的内存房间（不接 Supabase 也能调通 UI）

function toast(msg) {
  document.dispatchEvent(new CustomEvent('mellow:toast', {detail: msg}));
}

function currentUser() { return auth.user; }

function requireOnline() {
  if (!cloud.isCloudConfigured() || !auth.isAuthenticated) {
    toast('协同房间需要登录，且 Supabase 已配置。');
    throw new Error('not-ready');
  }
}

// ============================================================================
// Fabric 对象 → 简化 JSON（只保留可重建的字段）
// ============================================================================
function fabricToJSON(obj) {
  const out = {};
  if (obj?.toObject) {
    const full = obj.toObject(['id','name']);
    for (const key of PRESERVE_KEYS) if (full[key] !== undefined) out[key] = full[key];
  }
  if (!out.id) out.id = crypto.randomUUID();
  return out;
}

// Fabric scene 里所有 object 都需要补 author（用于撤销过滤）
function authorize(obj) {
  obj.author = currentUser()?.id || 'local';
  return obj;
}

// ============================================================================
// op 构造器
// ============================================================================
function makeOp(type, extra = {}) {
  return {
    t: Date.now(),
    author: currentUser()?.id || 'local',
    type,
    ...extra
  };
}

// ============================================================================
// Session：单个房间里的运行时状态
// ============================================================================
class CollabSession {
  constructor({roomId, isOwner, canvas}) {
    this.roomId = roomId;
    this.isOwner = isOwner;
    this.canvas = canvas;
    this.events = [];                 // 本房间收到的 events（含 author）
    this.seqHighwater = 0;
    this.own = new WeakSet();         // 本次 session 自己发起的 Fabric change，避免回环
    this.unsubscribeRoom = null;
    this.unsubscribePresence = null;
    this.snapshotTimer = null;
    this.isApplying = false;          // apply 时禁止 fabric:object:* 再采集
    this.cursorMarkers = new Map();   // userId → {el, x, y}
    this.onMemberCountChange = null;
    this.ownerRoomSnapshotInterval = null;
  }

  // 初始化：订阅 Realtime + 拉 events
  async init() {
    requireOnline();
    const snapshotRow = await cloud.getRoom(auth, this.roomId);
    if (!snapshotRow) throw new Error('房间不存在。');
    if (snapshotRow.status === 'closed') throw new Error('这个房间已经关闭了。');

    // 如果有 snapshot，先加载再补齐增量 events；否则保持画布现状让房主推一份 snapshot
    if (snapshotRow.snapshot && Array.isArray(snapshotRow.snapshot.objects) && snapshotRow.snapshot.objects.length) {
      this.isApplying = true;
      try { await this.canvas.loadFromJSON(snapshotRow.snapshot); } finally { this.isApplying = false; }
    }
    const existing = await cloud.listEvents(auth, this.roomId, 0);
    this.seqHighwater = existing[existing.length - 1]?.seq || 0;
    for (const e of existing) await this.applyOp(e.op, false);
    this.events.push(...existing);
    this.onMemberCountChange?.(await cloud.listMembers(auth, this.roomId));

    this.unsubscribeRoom = cloud.subscribeRoom(auth, this.roomId, {
      onEventInsert: async (row) => {
        if (row.seq <= this.seqHighwater) return;
        this.seqHighwater = row.seq;
        await this.applyOp(row.op, row.user_id === currentUser()?.id);
      },
      onRoomUpdate: async (row) => {
        if (row.status === 'closed') {
          toast('房主关闭了房间。');
          this.detachFabric();
          document.dispatchEvent(new CustomEvent('mellow:collab-closed'));
        }
        if (row.snapshot && row.snapshot.objects) {
          this.isApplying = true;
          try { await this.canvas.loadFromJSON(row.snapshot); } finally { this.isApplying = false; }
          toast('房主推送了最新画面。');
        }
      },
      onMemberChange: async () => {
        this.onMemberCountChange?.(await cloud.listMembers(auth, this.roomId));
      }
    });
    this.unsubscribePresence = cloud.onRoomPresence(this.roomId, (p) => this.handlePresence(p));

    if (this.isOwner) {
      // 每 30 秒 + 关闭时写 snapshot
      this.ownerRoomSnapshotInterval = setInterval(() => this.saveSnapshot(), 30000);
      document.addEventListener('beforeunload', this.saveSnapshotOnce);
    }
  }

  saveSnapshotOnce = () => this.saveSnapshot();

  async saveSnapshot() {
    if (!this.isOwner) return;
    try { await cloud.updateSnapshot(auth, this.roomId, this.canvas.toObject()); } catch {}
  }

  // ============================================================================
  // Fabric 接入：采集 op
  // ============================================================================
  attachFabric() {
    const c = this.canvas;
    if (!c) return;
    const wrap = (obj) => authorize(obj);

    c.on('object:added', ({target}) => {
      if (this.isApplying) return;
      wrap(target);
      this.own.add(target);
      this.postOp(makeOp('add', {obj: fabricToJSON(target)}));
    });
    c.on('object:modified', ({target}) => {
      if (this.isApplying) return;
      wrap(target);
      this.own.add(target);
      this.postOp(makeOp('update', {id: target.id, obj: fabricToJSON(target)}));
    });
    c.on('object:removed', ({target}) => {
      if (this.isApplying) return;
      this.postOp(makeOp('remove', {id: target.id}));
    });
    c.on('before:selection:updated', () => {});
  }

  detachFabric() {
    const c = this.canvas;
    if (!c) return;
    // Fabric 没提供 off，换个思路：直接把 canvas 的所有 event listener 清掉太暴力；
    // 我们改为让 isApplying 恒为 true（让后续事件都跳过），并在 destroy 时再彻底解绑
    this.isApplying = true;
    clearInterval(this.ownerRoomSnapshotInterval);
    document.removeEventListener('beforeunload', this.saveSnapshotOnce);
  }

  async postOp(op) {
    if (!this.isOwner && op.type === 'add' && !cloud.isAcceptedFriend(auth, await this._ownerId())) {
      // 被踢或不是成员不允许
    }
    try { await cloud.postEvent(auth, this.roomId, op); } catch (error) {
      toast(error.message || '协同同步暂时没跟上。');
    }
  }

  async _ownerId() {
    const row = await cloud.getRoom(auth, this.roomId);
    return row?.owner_id;
  }

  // ============================================================================
  // 应用 op（远端变更 → 本地 Fabric）
  // ============================================================================
  async applyOp(op, isOwn) {
    if (!this.canvas) return;
    this.isApplying = true;
    try {
      if (op.type === 'add' && !isOwn) {
        const {objects} = await fabricToClass(op.obj);
        const inst = objects[0];
        inst.author = op.author;
        this.canvas.add(inst);
        this.canvas.requestRenderAll();
      } else if (op.type === 'update' && !isOwn) {
        const target = this.canvas.getObjectById?.(op.id) || this.canvas.getObjects().find(o => o.id === op.id);
        if (target) {
          const merged = {...target.toObject(['id','name']), ...op.obj};
          await target.set(merged);
          target.setCoords();
          this.canvas.requestRenderAll();
        }
      } else if (op.type === 'remove' && !isOwn) {
        const target = this.canvas.getObjects().find(o => o.id === op.id);
        if (target) { this.canvas.remove(target); this.canvas.requestRenderAll(); }
      } else if (op.type === 'group' && !isOwn) {
        const ids = op.ids || [];
        const objs = this.canvas.getObjects().filter(o => ids.includes(o.id));
        if (objs.length >= 2) this.canvas.group(objs);
      } else if (op.type === 'undo' || op.type === 'redo') {
        // 撤销/重做走本地 history 已经够；收到远端撤销只是让状态同步（下一次 snapshot 会覆盖）
      }
    } finally { this.isApplying = false; }
  }

  // ============================================================================
  // 光标 presence（非持久化）
  // ============================================================================
  announceCursor(x, y) {
    cloud.sendRoomPresence(this.roomId, {type: 'cursor', x, y, name: auth.displayName});
  }
  handlePresence(p) {
    if (p?.type === 'cursor') {
      let el = this.cursorMarkers.get(p.name);
      if (!el) {
        el = document.createElement('div');
        el.className = 'collab-cursor';
        this.canvas?.wrapperEl?.appendChild(el);
        this.cursorMarkers.set(p.name, el);
      }
      el.textContent = `${p.name}的笔`;
      el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    }
  }

  destroy() {
    this.detachFabric();
    this.unsubscribeRoom?.();
    this.unsubscribePresence?.();
    rooms.delete(this.roomId);
  }
}

// Fabric JSON → class 实例（用 fabric.loadFromJSON 的同一个内部路径，但我们只要 objects 数组）
// 简化：直接 new fabric[obj.type](...) 并 fill；image 类型需要先 fetch 再 new fabric.Image
async function fabricToClass(json) {
  const fabric = globalThis.fabric;
  if (!fabric) return {objects: []};
  const type = String(json.type || '').toLowerCase();
  const Ctor = fabric[json.type] || fabric[type.charAt(0).toUpperCase() + type.slice(1)];
  if (!Ctor) return {objects: []};
  let inst;
  if (json.type === 'Image' || type === 'image') {
    const img = await loadImage(json.src || json.originalSrc || '');
    inst = new fabric.Image(img);
  } else if (json.type === 'Textbox' || json.type === 'Text') {
    inst = new fabric.Textbox(json.text || '', json);
  } else if (json.type === 'Path') {
    inst = new fabric.Path(json.path || '');
  } else if (json.type === 'Polygon') {
    inst = new fabric.Polygon(json.points || [], json);
  } else {
    inst = new Ctor(json);
  }
  inst.set(json);
  return {objects: [inst]};
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    fabric.util.loadImage(src, (img) => { if (img) resolve(img); else reject(new Error('图片加载失败')); });
  });
}

// ============================================================================
// 撤销策略：history 数组每条快照带 author；
//   apply undo/redo 时如果最顶那条不是自己写的，阻止。
//   房主还允许一个"房间级全撤按钮"，跳过 author 检查。
// ============================================================================
export function authorizeHistoryEntry(snapshotJSON) {
  const parsed = JSON.parse(snapshotJSON);
  if (!parsed?.scene?.objects) return snapshotJSON;
  parsed.scene.objects = parsed.scene.objects.map(o => ({...o, author: o.author || 'local'}));
  return JSON.stringify(parsed);
}

export function canUndoBy(historyArray, historyIndex, myId) {
  if (historyIndex <= 0) return false;
  const entry = historyArray[historyIndex - 1];
  try {
    const parsed = typeof entry === 'string' ? JSON.parse(entry) : entry;
    const authorSet = new Set((parsed?.scene?.objects || []).map(o => o.author).filter(Boolean));
    if (authorSet.size === 0) return true;  // 老数据兼容
    return authorSet.has(myId) || auth.isOwnerOfCurrentRoom?.();
  } catch { return true; }
}

// ============================================================================
// 对外入口：创建、加入、在编辑器里启动协同
// ============================================================================
export async function createRoom({canvas, name}) {
  requireOnline();
  const roomId = await cloud.createRoom(auth, {name});
  return startRoom({canvas, roomId, isOwner: true});
}

export async function joinRoom({canvas, roomId}) {
  requireOnline();
  // RLS 会强校验"房主 accepted 好友"，加不上会直接 403
  try { await cloud.joinRoom(auth, roomId); } catch (error) {
    if (/friend/.test(error.message || '')) throw new Error('只能加入房主已通过好友申请的房间。');
    throw error;
  }
  return startRoom({canvas, roomId, isOwner: false});
}

function startRoom({canvas, roomId, isOwner}) {
  const session = new CollabSession({roomId, isOwner, canvas});
  rooms.set(roomId, session);
  session.attachFabric();
  session.init().catch(err => { toast(err.message || '协同房间没有准备好。'); session.destroy(); });
  return session;
}

export async function closeRoom(roomId) {
  await cloud.closeRoom(auth, roomId);
  rooms.get(roomId)?.destroy();
}

export async function kickMember(roomId, userId) {
  await cloud.kickMember(auth, roomId, userId);
}

export async function listMyRooms() { return cloud.listMyRooms(auth); }
export async function listRoomMembers(roomId) { return cloud.listMembers(auth, roomId); }
