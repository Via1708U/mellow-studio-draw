// 好友面板：好友列表、收到的请求、好友码（基于 auth.user.id）
// UI 通过 #friendModal 展示；登录后才可用，未登录时按钮会触发 auth.guard()
import * as cloud from './cloud.js';
import {auth} from './auth.js?v=2';
import {t} from './i18n.js';

const state = {
  friends: [],
  pending: [],
  unsubscribe: null,
  modalOpen: false
};

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function toast(msg) {
  document.dispatchEvent(new CustomEvent('mellow:toast', {detail: msg}));
}

function ensureModal() {
  let modal = document.querySelector('#friendModal');
  if (modal) return modal;
  modal = document.createElement('dialog');
  modal.id = 'friendModal';
  modal.className = 'friend-modal';
  modal.innerHTML = `
    <form method="dialog" class="friend-card">
      <div class="friend-card-head">
        <div class="friend-card-titles">
          <span class="overline">${t('慢慢 · 好友')}</span>
          <h2>${t('一间可以慢慢邀请的房间')}</h2>
        </div>
        <button type="button" class="friend-close" data-friend-close aria-label="${t('关闭好友面板')}" title="${t('关闭')}">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <div class="friend-card-body">
        <div class="friend-tabs" role="tablist">
          <button type="button" role="tab" id="friendsTab" data-friend-tab="friends" aria-selected="true">${t('好友')}</button>
          <button type="button" role="tab" id="pendingTab" data-friend-tab="pending" aria-selected="false" tabindex="-1">${t('收到的请求')} <span id="friendBadge" class="friend-badge" hidden>0</span></button>
          <button type="button" role="tab" id="inviteTab" data-friend-tab="invite" aria-selected="false" tabindex="-1">${t('邀请')}</button>
        </div>
        <section id="friendsPanel" class="friend-panel" role="tabpanel" aria-labelledby="friendsTab"></section>
        <section id="pendingPanel" class="friend-panel" hidden role="tabpanel" aria-labelledby="pendingTab"></section>
        <section id="invitePanel" class="friend-panel" hidden role="tabpanel" aria-labelledby="inviteTab"></section>
      </div>
    </form>
  `;
  document.body.appendChild(modal);
  // 点击遮罩空白处也能关掉，退出更顺手
  modal.addEventListener('click', event => { if (event.target === modal) closeFriendPanel(); });
  import('./icons.js').then(() => modal.querySelectorAll('[data-icon]').forEach(el => {
    const icons = globalThis.icons;
    if (icons?.[el.dataset.icon]) el.innerHTML = icons[el.dataset.icon];
  }));
  return modal;
}

function renderFriends() {
  const panel = document.querySelector('#friendsPanel');
  if (!panel) return;
  if (state.friends.length === 0) {
    panel.innerHTML = `<div class="empty-state friend-empty"><span>✦</span><h2>${t('还没有好友')}</h2><p>${t('把你的好友码分享给朋友，或去邀请面板粘进对方的好友码。')}</p></div>`;
    return;
  }
  panel.innerHTML = state.friends.map(f => `
    <article class="friend-row">
      <span class="user-avatar" aria-hidden="true">${escapeText((f.username || t('慢慢同学'))[0])}</span>
      <div>
        <strong>${escapeText(f.username)}</strong>
        <small>${escapeText(f.user_id?.slice(0, 8) || '')}</small>
      </div>
      <button type="button" class="secondary" data-friend-action="open-collab" data-user-id="${escapeText(f.user_id)}">${t('开一间协同 →')}</button>
      <button type="button" class="icon-button danger" data-friend-action="delete" data-friendship-id="${escapeText(f.friendship_id)}" aria-label="${t('删除好友')}"><i data-icon="trash"></i></button>
    </article>
  `).join('');
}

function renderPending() {
  const panel = document.querySelector('#pendingPanel');
  const badge = document.querySelector('#friendBadge');
  if (badge) { badge.textContent = state.pending.length; badge.hidden = state.pending.length === 0; }
  if (!panel) return;
  if (state.pending.length === 0) {
    panel.innerHTML = `<div class="empty-state friend-empty"><span>✳</span><h2>${t('没有待处理的请求')}</h2><p>${t('等收到好友申请，我会悄悄提醒你。')}</p></div>`;
    return;
  }
  panel.innerHTML = state.pending.map(r => `
    <article class="friend-row">
      <span class="user-avatar" aria-hidden="true">${escapeText((r.username || t('慢慢同学'))[0])}</span>
      <div>
        <strong>${escapeText(r.username)}</strong>
        <small>${new Date(r.created_at).toLocaleString('zh-CN')}</small>
      </div>
      <button type="button" class="primary" data-friend-action="accept" data-friendship-id="${escapeText(r.friendship_id)}">${t('同意')}</button>
      <button type="button" class="secondary" data-friend-action="reject" data-friendship-id="${escapeText(r.friendship_id)}">${t('拒绝')}</button>
    </article>
  `).join('');
}

async function doSearch() {
  const input = document.querySelector('#friendSearch');
  const box = document.querySelector('#friendSearchResults');
  if (!box) return;
  const q = (input?.value || '').trim();
  if (!q) { box.innerHTML = `<p class="friend-foot">${t('输入用户名再搜。')}</p>`; return; }
  box.innerHTML = `<p class="friend-foot">${t('搜索中…')}</p>`;
  try {
    const rows = await cloud.searchProfiles(auth, q);
    if (!rows.length) { box.innerHTML = `<p class="friend-foot">${t('没有找到这个用户名。')}</p>`; return; }
    box.innerHTML = rows.map(u => `<div class="friend-search-item"><span class="friend-search-name">${escapeText(u.username || t('未命名'))}</span><button type="button" class="primary" data-friend-action="add-friend" data-user-id="${escapeText(u.user_id)}">${t('加为好友')}</button></div>`).join('');
  } catch (error) {
    box.innerHTML = `<p class="friend-foot">${escapeText(error.message || t('搜索失败'))}</p>`;
  }
}

function renderInvite() {
  const panel = document.querySelector('#invitePanel');
  if (!panel) return;
  const myId = auth.user?.id || '';
  panel.innerHTML = `
    <div class="friend-invite">
      <label for="friendSearch">${t('搜索用户名加好友')}</label>
      <div class="friend-search-row">
        <input id="friendSearch" placeholder="${t('输入对方昵称，例如 yuxin')}" maxlength="32">
        <button type="button" class="secondary" data-friend-action="search">${t('搜索')}</button>
      </div>
      <div id="friendSearchResults" class="friend-search-results"></div>
    </div>
    <div class="friend-invite">
      <label for="myCode">${t('你的好友码（对方要把这串粘进邀请面板）')}</label>
      <input id="myCode" readonly value="${escapeText(myId)}">
      <button type="button" class="secondary" data-friend-action="copy-code">${t('复制好友码')}</button>
    </div>
    <div class="friend-invite">
      <label for="theirCode">${t('粘进对方的好友码')}</label>
      <input id="theirCode" placeholder="${t('例如 e0a1…abcdef')}" maxlength="64">
      <button type="button" class="primary" data-friend-action="send-request">${t('发送好友请求')}</button>
      <p class="friend-foot">${t('双方都要发送并同意，才会是好友。')}</p>
    </div>
  `;
}

function setTab(name) {
  const tabs = ['friends', 'pending', 'invite'];
  tabs.forEach(t => {
    const tab = document.querySelector(`[data-friend-tab="${t}"]`);
    const panel = document.querySelector(`#${t}Panel`);
    const selected = t === name;
    if (tab) { tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; }
    if (panel) panel.hidden = !selected;
  });
  if (name === 'friends') renderFriends();
  if (name === 'pending') renderPending();
  if (name === 'invite') renderInvite();
}

async function loadAll() {
  if (!auth.isAuthenticated) return;
  try {
    [state.friends, state.pending] = await Promise.all([cloud.listFriends(auth), cloud.listPendingRequests(auth)]);
  } catch (error) {
    toast(error.message || t('好友列表暂时没拉到。'));
  }
  renderFriends();
  renderPending();
}

export function openFriendPanel() {
  if (!auth.isAuthenticated) { auth.guard('gallery'); return; }
  if (!cloud.isCloudConfigured()) { toast(t('还没有配置 Supabase，好友功能暂时不可用。')); return; }
  const modal = ensureModal();
  state.modalOpen = true;
  setTab('friends');
  modal.showModal();
  loadAll();
  if (!state.unsubscribe) {
    state.unsubscribe = cloud.subscribeFriendshipChanges(auth, {
      onPendingRequest: () => loadAll(),
      onAccepted: () => loadAll(),
      onRemoved: () => loadAll()
    });
  }
}

function closeFriendPanel() {
  state.modalOpen = false;
  document.querySelector('#friendModal')?.close();
  if (state.unsubscribe) { state.unsubscribe(); state.unsubscribe = null; }
}

document.addEventListener('click', async (event) => {
  const modal = document.querySelector('#friendModal');
  if (!modal) return;
  const tab = event.target.closest('[data-friend-tab]');
  if (tab) { setTab(tab.dataset.friendTab); return; }
  if (event.target.closest('[data-friend-close]')) { closeFriendPanel(); return; }
  const action = event.target.closest('[data-friend-action]');
  if (!action) return;
  const a = action.dataset.friendAction;
  try {
    if (a === 'copy-code') {
      const code = document.querySelector('#myCode')?.value || '';
      await navigator.clipboard.writeText(code);
      toast(t('好友码已复制。'));
      return;
    }
    if (a === 'search') { await doSearch(); return; }
    if (a === 'add-friend') {
      await cloud.sendFriendRequest(auth, action.dataset.userId);
      toast(t('好友请求已发出，等对方回复。'));
      return;
    }
    if (a === 'send-request') {
      const theirs = document.querySelector('#theirCode')?.value.trim();
      if (!theirs) { toast(t('请粘贴对方的好友码。')); return; }
      await cloud.sendFriendRequest(auth, theirs);
      toast(t('好友请求已发出，等对方回复。'));
      document.querySelector('#theirCode').value = '';
      return;
    }
    if (a === 'accept') { await cloud.respondFriendRequest(auth, action.dataset.friendshipId, true); toast(t('你们现在是好友了。')); loadAll(); return; }
    if (a === 'reject') { await cloud.respondFriendRequest(auth, action.dataset.friendshipId, false); toast(t('已拒绝。')); loadAll(); return; }
    if (a === 'delete') { await cloud.deleteFriendship(auth, action.dataset.friendshipId); toast(t('好友已删除。')); loadAll(); return; }
    if (a === 'open-collab') {
      closeFriendPanel();
      document.dispatchEvent(new CustomEvent('mellow:collab-invite', {detail: {friendId: action.dataset.userId}}));
      return;
    }
  } catch (error) {
    toast(error.message || t('操作没有完成。'));
  }
});

document.addEventListener('mellow:auth', () => {
  state.unsubscribe?.(); state.unsubscribe = null;
  if (state.modalOpen) loadAll();
});

document.addEventListener('mellow:langchange', () => {
  const current = document.querySelector('#friendModal');
  if (!state.modalOpen || !current?.open) return;
  const activeTab = document.querySelector('[data-friend-tab][aria-selected="true"]')?.dataset.friendTab || 'friends';
  current.close();
  current.remove();
  const modal = ensureModal();
  setTab(activeTab);
  renderPending();
  modal.showModal();
});
