// 画廊增强："本地作品 / 云端同步作品"双标签
// renderGallery() 原本在 app.js 里直接操作 DOM，这里扩展它：
//   - 默认走 IndexedDB（未登录时和现在一样）
//   - 登录时在头部加双标签，"云端"标签下用 cloud.listCloudProjects 渲染
import * as cloud from './cloud.js';
import {auth} from './auth.js?v=2';
import {t} from './i18n.js';

const TAB_LOCAL = 'local';
const TAB_CLOUD = 'cloud';

let currentTab = TAB_LOCAL;

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

export function injectGalleryTabs(selector = '#galleryGrid') {
  const grid = document.querySelector(selector);
  if (!grid) return;
  const existing = document.querySelector('#galleryTabs');
  if (existing) return;
  const tabs = document.createElement('div');
  tabs.id = 'galleryTabs';
  tabs.className = 'gallery-tabs';
  tabs.innerHTML = `
    <button type="button" class="gallery-tab active" data-gallery-tab="local">🗂 ${t('本地作品')}</button>
    <button type="button" class="gallery-tab" data-gallery-tab="cloud" ${auth.isAuthenticated ? '' : 'disabled'}>☁ ${t('云端同步作品')}</button>
  `;
  grid.parentNode.insertBefore(tabs, grid);
  tabs.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-gallery-tab]');
    if (!btn) return;
    if (btn.disabled) { toast(t('登录后可以使用云端同步。')); return; }
    currentTab = btn.dataset.galleryTab;
    tabs.querySelectorAll('.gallery-tab').forEach(b => b.classList.toggle('active', b === btn));
    await renderGalleryTab();
  });
}

async function renderGalleryTab() {
  const grid = document.querySelector('#galleryGrid');
  if (!grid) return;
  grid.innerHTML = `<div class="gallery-skeleton" aria-hidden="true"></div><span class="sr-only" role="status">${t('正在读取作品')}</span>`;
  try {
    if (currentTab === TAB_LOCAL || !auth.isAuthenticated) {
      await window.__mellow_renderLocal?.();
      return;
    }
    const rows = await cloud.listCloudProjects(auth);
    grid.innerHTML = rows.length
      ? rows.map(p => `
          <article class="gallery-card gallery-cloud-card">
            <button class="gallery-cover" data-action="open-cloud-project" data-id="${esc(p.id)}" aria-label="${t('打开 {name}', {name: esc(p.name)})}">
              ${p.thumbnail ? `<img src="${esc(p.thumbnail)}" alt="${esc(p.name)}">` : '<i data-icon="cloud"></i>'}
            </button>
            <div class="gallery-info">
              <div>
                <h3>${esc(p.name)}</h3>
                <small>${new Date(p.updated_at).toLocaleDateString('zh-CN')} · ${t('云端')}</small>
              </div>
              <div class="button-row">
                <button class="icon-button" data-action="download-cloud" data-id="${esc(p.id)}" aria-label="${t('下载到本地')}" title="${t('下载到本地')}"><i data-icon="download"></i></button>
                <button class="icon-button danger" data-action="delete-cloud-project" data-id="${esc(p.id)}" aria-label="${t('删除云端作品')}"><i data-icon="trash"></i></button>
              </div>
            </div>
          </article>`).join('')
      : `<div class="empty-state"><span>☁</span><h2>${t('还没有同步到云端的作品')}</h2><p>${t('打开一张本地作品，在编辑器里点"同步到云端"就能存过来。')}</p></div>`;
    import('./icons.js').then(() => grid.querySelectorAll('[data-icon]').forEach(el => {
      const icons = globalThis.icons; if (icons?.[el.dataset.icon]) el.innerHTML = icons[el.dataset.icon];
    }));
  } catch (error) {
    grid.innerHTML = `<div class="empty-state">${error.message || t('云端作品暂时没拿到。')}</div>`;
  }
}

export function onAuthChanged() {
  const cloudBtn = document.querySelector('[data-gallery-tab="cloud"]');
  if (cloudBtn) {
    cloudBtn.disabled = !auth.isAuthenticated;
    if (!auth.isAuthenticated) { cloudBtn.classList.remove('active'); document.querySelector('[data-gallery-tab="local"]')?.classList.add('active'); currentTab = TAB_LOCAL; }
  }
}

// 让 app.js 可以用：renderGallery 里拉 IndexedDB 时顺手调这里
export function getCurrentTab() { return currentTab; }
export function setCurrentTab(tab) { currentTab = tab; }
