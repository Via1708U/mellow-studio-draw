// 账号会话：使用 Supabase Auth（邮箱 + 密码），JWT 由官方 SDK 保存在本机浏览器。
// 前端保持纯静态，不需要自己的后端；项目地址与 anon key 写在 supabase-config.js。
import {SUPABASE_URL, SUPABASE_ANON_KEY} from './supabase-config.js';
import {icons} from './icons.js';

const PROTECTED = new Set(['gallery', 'studio']);
const NEXT_KEY = 'mellow.auth.next';
const RETIRED_KEYS = ['mellow.auth.token', 'mellow.auth.user'];

function pageOf() {
  return (location.hash.replace(/^#/, '').split('/')[0] || 'home');
}

export class AuthError extends Error {
  constructor(message, {status = 0, code = ''} = {}) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

function configured() {
  return Boolean(
    globalThis.supabase?.createClient &&
    SUPABASE_URL &&
    SUPABASE_ANON_KEY
  );
}

function createClient() {
  if (!configured()) return null;
  try {
    return globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce'
      }
    });
  } catch {
    return null;
  }
}

// 确认邮件回到当前页面（GitHub Pages 的子路径也能正确处理）。
function redirectTo() {
  return location.href.split('#')[0].split('?')[0];
}

function displayNameOf(user) {
  return user?.user_metadata?.display_name?.trim() || user?.email?.split('@')[0] || '我';
}

function toAuthError(error) {
  const code = error?.code || error?.error_code || '';
  const messages = {
    invalid_credentials: '邮箱或密码不正确。',
    email_not_confirmed: '邮箱还没有确认，请先到邮箱点击确认链接。',
    user_already_exists: '这个邮箱已经注册过了，可以直接登录。',
    email_exists: '这个邮箱已经注册过了，可以直接登录。',
    weak_password: '密码强度不够，请换一个更复杂一点的密码。',
    over_email_send_rate_limit: '邮件发送得太频繁了，请稍后再试。',
    over_request_rate_limit: '请求有点频繁，请稍后再试。',
    signup_disabled: '当前项目关闭了注册。',
    email_provider_disabled: '当前项目还没有开启邮箱密码登录。',
    session_not_found: '登录状态已失效，请重新登录。',
    session_expired: '登录状态已过期，请重新登录。',
    validation_failed: '请检查邮箱和密码的格式。'
  };
  if (messages[code]) return new AuthError(messages[code], {code, status: error.status || 0});
  const detail = String(error?.message || '');
  if (error?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(detail)) {
    return new AuthError('连不上 Supabase，请检查网络，以及 supabase-config.js 里的项目地址。', {code: 'NETWORK'});
  }
  return new AuthError(detail || '这一步没有完成，请稍后再试。', {code: code || 'UNKNOWN', status: error?.status || 0});
}

function notConfigured() {
  return new AuthError('还没有配置 Supabase：请填写 dist/supabase-config.js 里的 Project URL 和 anon key。', {
    code: 'NOT_CONFIGURED'
  });
}

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
}

function icon(name) {
  return icons[name] || '';
}

const auth = {
  client: null,
  session: null,
  configured: false,

  get user() {
    return this.session?.user || null;
  },

  get isAuthenticated() {
    return Boolean(this.session?.user);
  },

  get displayName() {
    return displayNameOf(this.user);
  },

  init() {
    try {
      RETIRED_KEYS.forEach(key => localStorage.removeItem(key));
    } catch { /* 忽略无痕模式下的存储异常。 */ }
    this.configured = configured();
    this.client = createClient();
    if (!this.client) return;
    this.client.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      this.applySession(session);
      if (event === 'SIGNED_OUT') {
        this.closeMenu();
        if (PROTECTED.has(pageOf()) && location.hash !== '#login') location.hash = 'login';
      }
    });
  },

  // 只有用户发生变化时才刷新界面，避免 SDK 事件与手动调用重复通知。
  applySession(session) {
    const previous = this.session?.user?.id || '';
    this.session = session || null;
    const next = this.session?.user?.id || '';
    if (previous !== next) this.notify();
    return this.isAuthenticated;
  },

  async login(email, password) {
    if (!this.client) throw notConfigured();
    const {data, error} = await this.client.auth.signInWithPassword({email, password});
    if (error) throw toAuthError(error);
    this.applySession(data.session);
    return this.user;
  },

  async register({email, password, displayName}) {
    if (!this.client) throw notConfigured();
    const {data, error} = await this.client.auth.signUp({
      email,
      password,
      options: {
        data: {display_name: displayName || ''},
        emailRedirectTo: redirectTo()
      }
    });
    if (error) throw toAuthError(error);
    this.applySession(data.session);
    return {user: data.user, needsConfirmation: !data.session};
  },

  async logout() {
    this.closeMenu();
    try {
      // 只清空当前浏览器的会话，不影响其它设备
      if (this.client) await this.client.auth.signOut({scope: 'local'});
    } catch { /* 网络异常也要清掉本地登录状态。 */ }
    this.applySession(null);
    if (location.hash !== '#login') location.hash = 'login';
  },

  // 读取 SDK 持久化的会话；失效时 SDK 会自动刷新，刷新失败会触发 SIGNED_OUT。
  async restore() {
    if (!this.client) {
      this.notify();
      return false;
    }
    try {
      const {data, error} = await this.client.auth.getSession();
      if (error) throw error;
      this.session = data.session || null;
    } catch {
      this.session = null;
    }
    this.notify();
    return this.isAuthenticated;
  },

  remember(page) {
    try { sessionStorage.setItem(NEXT_KEY, page); } catch {}
  },

  takeNext() {
    let next = '';
    try {
      next = sessionStorage.getItem(NEXT_KEY) || '';
      sessionStorage.removeItem(NEXT_KEY);
    } catch {}
    return next;
  },

  // 返回 true 表示已经拦下本次跳转并送往登录页。
  guard(page) {
    if (!PROTECTED.has(page) || this.isAuthenticated) return false;
    this.remember(page === 'studio' ? 'gallery' : page);
    document.dispatchEvent(new CustomEvent('mellow:auth-required', {detail: {page}}));
    if (location.hash !== '#login') location.hash = 'login';
    return true;
  },

  notify() {
    this.renderAccount();
    document.dispatchEvent(new CustomEvent('mellow:auth', {
      detail: {user: this.user, configured: this.configured}
    }));
  },

  closeMenu() {
    const menu = document.querySelector('.account-menu');
    const trigger = document.querySelector('[data-auth-menu]');
    if (menu) menu.hidden = true;
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  },

  renderAccount() {
    const account = document.querySelector('#accountArea');
    const mobile = document.querySelector('#mobileAccount');
    const user = this.user;
    const name = displayNameOf(user);
    const initial = [...name][0] || '我';
    const hint = user?.email ? ` title="${escapeText(user.email)}"` : '';
    if (account) {
      account.innerHTML = user
        ? `<div class="account-menu-wrap">
             <button class="account-chip" type="button" data-auth-menu aria-haspopup="menu" aria-expanded="false"${hint}>
               <span class="user-avatar" aria-hidden="true">${escapeText(initial)}</span>
               <span class="account-name">${escapeText(name)}</span>
               <svg class="account-caret" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
             </button>
             <div class="account-menu" role="menu" hidden>
               <div class="account-menu-head">
                 <strong>${escapeText(name)}</strong>
                 <small>${escapeText(user.email || '')}</small>
               </div>
               <button class="account-menu-item" type="button" role="menuitem" data-auth-action="logout">
                 <span>退出登录</span>
                 <small>仅退出当前浏览器</small>
               </button>
             </div>
           </div>`
        : `<a class="quiet-button account-login" href="#login" aria-label="登录或注册账号">${icon('lock')}<span>登录 / 注册</span></a>`;
    }
    if (mobile) {
      mobile.innerHTML = user
        ? `<div class="mobile-account-row"><span class="user-avatar" aria-hidden="true">${escapeText(initial)}</span><div><strong>${escapeText(name)}</strong><small>${escapeText(user.email || '')}</small></div><button class="secondary" type="button" data-auth-action="logout">退出登录</button></div>`
        : `<a class="secondary mobile-login" href="#login">登录 / 注册</a>`;
    }
  }
};

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-auth-menu]');
  if (trigger) {
    event.preventDefault();
    const menu = document.querySelector('.account-menu');
    const willOpen = menu ? menu.hidden : false;
    auth.closeMenu();
    if (menu && willOpen) {
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
    }
    return;
  }
  if (!event.target.closest('.account-menu-wrap')) auth.closeMenu();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') auth.closeMenu();
});

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-auth-action="logout"]');
  if (!trigger) return;
  event.preventDefault();
  trigger.disabled = true;
  auth.logout();
});

auth.init();
auth.renderAccount();

export {auth};
