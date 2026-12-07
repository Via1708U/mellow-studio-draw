// 中英切换核心。
//
// 约定：
//   1) 静态页面（index.html）里的文案不用改，脚本按“中文原文”作为键自动替换。
//   2) 脚本动态生成的文案，用 t('中文') 包一层，字典里给对应英文。
//   3) 用户自己输入的内容（作品名、昵称、画布文字）不会经过这里，永远保持原样。
import {shell} from './i18n-dict/shell.js';
import {app} from './i18n-dict/app.js';
import {social} from './i18n-dict/social.js';
import {misc} from './i18n-dict/misc.js';

const DICT = Object.assign({}, misc, social, app, shell);

const STORAGE_KEY = 'mellow:lang';
const CJK = /[\u4e00-\u9fa5]/;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);
const ATTR_NAMES = ['placeholder', 'title', 'aria-label', 'alt'];

const textOriginals = new WeakMap();
const attrOriginals = new WeakMap();

let lang = detect();

function detect() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch { /* 隐私模式下 localStorage 可能不可用 */ }
  const nav = String(navigator.languages?.[0] || navigator.language || '').toLowerCase();
  return nav.startsWith('zh') ? 'zh' : 'en';
}

export function getLang() {
  return lang;
}

export function t(text, vars) {
  if (text === null || text === undefined) return '';
  let out = lang === 'zh' ? String(text) : (DICT[text] ?? String(text));
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, key) => (vars[key] ?? m));
  return out;
}

function translateTextNode(node) {
  let rec = textOriginals.get(node);
  if (!rec) {
    rec = {zh: node.nodeValue};
    textOriginals.set(node, rec);
  }
  if (lang === 'zh') {
    if (node.nodeValue !== rec.zh) node.nodeValue = rec.zh;
    return;
  }
  const key = rec.zh.trim();
  if (!key || !CJK.test(key)) {
    if (node.nodeValue !== rec.zh) node.nodeValue = rec.zh;
    return;
  }
  const hit = DICT[key];
  if (hit === undefined) {
    if (node.nodeValue !== rec.zh) node.nodeValue = rec.zh;
    return;
  }
  node.nodeValue = rec.zh.replace(key, hit);
}

function translateAttrs(root) {
  const nodes = root.querySelectorAll('[placeholder],[title],[aria-label],[alt]');
  for (const el of nodes) {
    if (el.closest('[data-no-i18n]')) continue;
    let store = attrOriginals.get(el);
    for (const name of ATTR_NAMES) {
      const current = el.getAttribute(name);
      if (current === null) continue;
      if (!store) {
        store = {};
        attrOriginals.set(el, store);
      }
      if (!(name in store)) store[name] = current;
      const zh = store[name];
      const key = zh.trim();
      let next = zh;
      if (lang === 'en' && key && CJK.test(key)) {
        const hit = DICT[key];
        if (hit !== undefined) next = zh.replace(key, hit);
      }
      if (current !== next) el.setAttribute(name, next);
    }
  }
}

export function applyTranslations(root = document) {
  const scope = root.body || root;
  if (!scope) return;
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-no-i18n]')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) translateTextNode(node);
  translateAttrs(scope);
}

function syncSwitchers() {
  const label = lang === 'zh' ? 'EN' : '中文';
  const title = lang === 'zh' ? 'Switch to English' : '切换到中文';
  document.querySelectorAll('[data-lang-switch]').forEach(btn => {
    btn.textContent = label;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('title', title);
    btn.setAttribute('aria-pressed', String(lang === 'en'));
  });
  document.querySelectorAll('[data-lang-option]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.langOption === lang));
  });
}

export function setLang(next) {
  if (next !== 'zh' && next !== 'en') return;
  lang = next;
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* 忽略 */ }
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.lang = next;
  document.title = next === 'zh' ? '慢慢画室 · Mellow Studio' : 'Mellow Studio';
  applyTranslations(document);
  syncSwitchers();
  document.dispatchEvent(new CustomEvent('mellow:langchange', {detail: {lang: next}}));
}

export function toggleLang() {
  setLang(lang === 'zh' ? 'en' : 'zh');
}

function mount() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.lang = lang;
  if (lang === 'en') document.title = 'Mellow Studio';
  applyTranslations(document);
  syncSwitchers();
  document.querySelectorAll('[data-lang-switch]').forEach(btn => {
    if (btn.dataset.langBound === '1') return;
    btn.dataset.langBound = '1';
    btn.addEventListener('click', toggleLang);
  });
  document.querySelectorAll('[data-lang-option]').forEach(btn => {
    if (btn.dataset.langBound === '1') return;
    btn.dataset.langBound = '1';
    btn.addEventListener('click', () => setLang(btn.dataset.langOption));
  });
  document.addEventListener('mellow:langchange', syncSwitchers);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, {once: true});
} else {
  mount();
}
