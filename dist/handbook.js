// 电子手账 · 书籍视图
// 职责：心情标签定义、把每页 Fabric scene 渲染成图片、书籍（封面 / 目录 / 翻页）展示、导出 PDF 与长图。
// 依赖全局 fabric（index.html 已加载 assets/fabric.min.js）。
import {icons} from './icons.js';
import {t} from './i18n.js';

// ============================================================================
// 心情预设
// ============================================================================
export const MOODS = [
  {key: 'happy',    get label() { return t('开心'); }, emoji: '🌞', color: '#F7DCA0', ink: '#8a6a1f'},
  {key: 'calm',     get label() { return t('平静'); }, emoji: '🌿', color: '#CFE0C6', ink: '#3f5d3a'},
  {key: 'hopeful',  get label() { return t('期待'); }, emoji: '✨', color: '#DBD2F2', ink: '#544a7d'},
  {key: 'tired',    get label() { return t('疲惫'); }, emoji: '🌙', color: '#D7DBE6', ink: '#4a5568'},
  {key: 'sad',      get label() { return t('难过'); }, emoji: '🌧', color: '#BFD3E6', ink: '#33556e'},
  {key: 'anxious',  get label() { return t('焦虑'); }, emoji: '🌀', color: '#EBC9BF', ink: '#7a4335'},
  {key: 'grateful', get label() { return t('感激'); }, emoji: '🫧', color: '#F3DECB', ink: '#7a5637'},
  {key: 'blank',    get label() { return t('放空'); }, emoji: '☁️', color: '#E7E2DA', ink: '#5c564d'}
];

export function moodOf(key) {
  return MOODS.find(m => m.key === key) || null;
}

const DEFAULT_BOOK = {title: '', subtitle: '一本慢慢写下的手账', author: '', createdAt: 0};

export function normalizeBook(project) {
  const b = {...DEFAULT_BOOK, ...(project?.book || {})};
  if (!b.title) b.title = project?.name || '我的慢慢手账';
  return b;
}

export function normalizePages(project) {
  const raw = Array.isArray(project?.pages) && project.pages.length
    ? project.pages
    : [{id: 'p1', scene: project?.scene || null, mood: null, note: ''}];
  return raw.map((p, i) => ({
    id: p.id || `p${i + 1}`,
    scene: p.scene || null,
    mood: p.mood || null,
    note: p.note || '',
    updated: p.updated || 0
  }));
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

// ============================================================================
// scene → 图片
// ============================================================================
export async function renderSceneImage(scene, width, height, multiplier = 2) {
  if (!globalThis.fabric) throw new Error(t('画布资源未加载，请刷新重试。'));
  const el = document.createElement('canvas');
  const sc = new fabric.StaticCanvas(el, {
    width, height, backgroundColor: '#fffdf6', renderOnAddRemove: false
  });
  try {
    if (scene) await sc.loadFromJSON(scene);
    sc.renderAll();
    return sc.toDataURL({format: 'png', multiplier, filter: o => !o.guide});
  } finally {
    try { sc.dispose(); } catch {}
  }
}

export async function buildBookPages(project) {
  const w = project.width || 900;
  const h = project.height || 700;
  const pages = normalizePages(project);
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    out.push({
      index: i,
      mood: p.mood,
      note: p.note,
      image: await renderSceneImage(p.scene, w, h, 2)
    });
  }
  return out;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(t('页面图片读取失败')));
    im.src = src;
  });
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function safeName(s) {
  return String(s || '我的手账').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60);
}

// ============================================================================
// 书籍视图
// ============================================================================
let bookState = null;   // {project, book, pages, view: 'cover'|'toc'|number, images}
let bookBound = false;  // 事件委托只绑一次（#book 元素常驻）

export async function openBookView(project) {
  const host = document.querySelector('#book');
  if (!host) return;
  const book = normalizeBook(project);
  host.hidden = false;
  host.innerHTML = `<div class="book-loading"><span class="book-loading-dot"></span>${t('正在装订你的手账…')}</div>`;

  let pages;
  try {
    pages = await buildBookPages(project);
  } catch (error) {
    host.innerHTML = `<div class="book-empty">${esc(error.message || t('手账暂时打不开。'))}</div>`;
    return;
  }

  bookState = {project, book, pages, view: 'cover'};

  host.innerHTML = `
    <div class="book-view" data-view="cover">
      <header class="book-toolbar">
        <button class="quiet-button" data-book-action="close"><i data-icon="arrow-left"></i><span>${t('返回')}</span></button>
        <div class="book-title-mini">${esc(book.title)}</div>
        <div class="book-toolbar-actions">
          <button class="secondary" data-book-action="export-pdf"><i data-icon="download"></i><span>${t('导出 PDF')}</span></button>
          <button class="secondary" data-book-action="export-image"><i data-icon="image"></i><span>${t('导出长图')}</span></button>
        </div>
      </header>

      <div class="book-stage">
        <section class="book-cover" data-book-action="open" role="button" tabindex="0" aria-label="${t('打开手账')}">
          <span class="cover-tape" aria-hidden="true"></span>
          <div class="cover-inner">
            <p class="cover-overline">MY LITTLE JOURNAL</p>
            <h2 class="cover-title">${esc(book.title)}</h2>
            <p class="cover-subtitle">${esc(t(book.subtitle || ''))}</p>
            <div class="cover-meta">
              <span>${esc(book.author || t('慢慢写下的'))}</span>
              <span>${t('{n} 页', {n: pages.length})}</span>
            </div>
          </div>
          <span class="cover-hint">${t('轻点打开')}</span>
        </section>

        <section class="book-reader" hidden>
          <div class="flip-stage" id="flipStage">
            <div class="flip-page" id="flipPage">
              <img id="flipImage" alt="">
            </div>
            <div class="flip-toc" id="flipToc" hidden>
              <h3>${t('目录')}</h3>
              <ol id="tocList"></ol>
            </div>
          </div>
          <nav class="book-nav">
            <button class="icon-button" data-book-action="prev" aria-label="${t('上一页')}">←</button>
            <span class="book-page-indicator" id="bookIndicator">${t('封面')}</span>
            <button class="icon-button" data-book-action="next" aria-label="${t('下一页')}">→</button>
          </nav>
        </section>
      </div>
    </div>`;

  drawIcons(host);
  if (!bookBound) { bindBookEvents(host); bookBound = true; }
  renderToc();
  renderIndicator();
}

function drawIcons(root) {
  root.querySelectorAll('[data-icon]').forEach(el => {
    const svg = icons[el.dataset.icon];
    if (svg) el.outerHTML = svg.replace('<svg ', '<svg class="icon" aria-hidden="true" ');
  });
}

function renderToc() {
  const list = document.querySelector('#tocList');
  if (!list || !bookState) return;
  list.innerHTML = bookState.pages.map(p => {
    const mood = moodOf(p.mood?.key);
    return `<li data-book-action="goto" data-index="${p.index}">
      <span class="toc-no">${String(p.index + 1).padStart(2, '0')}</span>
      <span class="toc-mood" style="background:${mood ? mood.color : 'transparent'}">${mood ? mood.emoji : '·'}</span>
      <span class="toc-text">${esc(p.note || (mood ? mood.label : t('还没有写备注')))}</span>
    </li>`;
  }).join('');
}

function renderIndicator() {
  const el = document.querySelector('#bookIndicator');
  if (!el || !bookState) return;
  const total = bookState.pages.length;
  if (bookState.view === 'cover') el.textContent = t('封面');
  else if (bookState.view === 'toc') el.textContent = t('目录');
  else el.textContent = `${bookState.view + 1} / ${total}`;
}

function showCover() {
  if (!bookState) return;
  bookState.view = 'cover';
  document.querySelector('.book-view')?.setAttribute('data-view', 'cover');
  document.querySelector('.book-reader').hidden = true;
  document.querySelector('.book-cover').hidden = false;
  renderIndicator();
}

async function openReader() {
  if (!bookState) return;
  document.querySelector('.book-view')?.setAttribute('data-view', 'open');
  document.querySelector('.book-cover').hidden = true;
  const reader = document.querySelector('.book-reader');
  reader.hidden = false;
  bookState.view = 'toc';
  paintToc();
  renderIndicator();
}

function paintToc() {
  const toc = document.querySelector('#flipToc');
  const img = document.querySelector('#flipPage');
  if (!toc || !img) return;
  toc.hidden = false;
  img.hidden = true;
}

function paintPage(index, animate, dir) {
  if (!bookState) return;
  const page = bookState.pages[index];
  if (!page) return;
  const toc = document.querySelector('#flipToc');
  const holder = document.querySelector('#flipPage');
  const image = document.querySelector('#flipImage');
  const stage = document.querySelector('#flipStage');
  if (!toc || !holder || !image || !stage) return;

  const apply = () => {
    toc.hidden = true;
    holder.hidden = false;
    image.src = page.image;
    image.alt = t('第 {n} 页', {n: index + 1});
    bookState.view = index;
    renderIndicator();
    holder.dataset.index = String(index);
  };

  if (!animate) { apply(); return; }

  stage.classList.remove('turning-next', 'turning-prev');
  void stage.offsetWidth;                     // 强制回流，重启动画
  stage.classList.add(dir > 0 ? 'turning-next' : 'turning-prev');
  setTimeout(apply, 300);
  setTimeout(() => stage.classList.remove('turning-next', 'turning-prev'), 620);
}

function goto(delta) {
  if (!bookState) return;
  const total = bookState.pages.length;
  if (bookState.view === 'cover') { openReader(); return; }
  if (bookState.view === 'toc') {
    paintPage(delta > 0 ? 0 : total - 1, true, delta);
    return;
  }
  const next = bookState.view + delta;
  if (next < 0) { bookState.view = 'toc'; paintToc(); renderIndicator(); return; }
  if (next >= total) { showCover(); return; }
  paintPage(next, true, delta);
}

function bindBookEvents(host) {
  host.addEventListener('click', async event => {
    const el = event.target.closest('[data-book-action]');
    if (!el) return;
    const action = el.dataset.bookAction;
    if (action === 'close') { closeBookView(); return; }
    if (action === 'open') { openReader(); return; }
    if (action === 'prev') { goto(-1); return; }
    if (action === 'next') { goto(1); return; }
    if (action === 'goto') { paintPage(Number(el.dataset.index), true, 1); return; }
    if (action === 'export-pdf') { exportBookPDF(bookState); return; }
    if (action === 'export-image') { await exportLongImage(bookState); return; }
  });
  host.addEventListener('keydown', event => {
    if (!bookState) return;
    if (event.key === 'ArrowRight') goto(1);
    if (event.key === 'ArrowLeft') goto(-1);
  });
}

export function closeBookView() {
  bookState = null;
  const host = document.querySelector('#book');
  if (host) { host.hidden = true; host.innerHTML = ''; }
  if (location.hash.startsWith('#book')) location.hash = 'gallery';
}

document.addEventListener('mellow:langchange', () => {
  const host = document.querySelector('#book');
  if (bookState && host && !host.hidden) openBookView(bookState.project);
});

// ============================================================================
// 导出
// ============================================================================
export function exportBookPDF(state) {
  if (!state) return;
  const {book, pages} = state;
  const win = window.open('', '_blank');
  if (!win) { alert(t('浏览器拦截了弹窗，请允许后重试。')); return; }

  const cover = `
    <section class="sheet cover-sheet">
      <div class="cover-box">
        <p class="cover-overline">MY LITTLE JOURNAL</p>
        <h1>${esc(book.title)}</h1>
        <p class="cover-sub">${esc(t(book.subtitle || ''))}</p>
        <p class="cover-meta">${esc(book.author || '')}</p>
      </div>
    </section>`;

  const toc = pages.length > 1 ? `
    <section class="sheet toc-sheet">
      <h2>${t('目录')}</h2>
      <ol>${pages.map(p => {
        const mood = moodOf(p.mood?.key);
        return `<li><span>${String(p.index + 1).padStart(2, '0')}</span><span>${mood ? mood.emoji + ' ' + mood.label : '—'}</span><span>${esc(p.note || '')}</span></li>`;
      }).join('')}</ol>
    </section>` : '';

  const body = pages.map(p => {
    const mood = moodOf(p.mood?.key);
    return `
      <section class="sheet page-sheet">
        <div class="page-frame"><img src="${p.image}" alt="${t('第 {n} 页', {n: p.index + 1})}"></div>
        <div class="page-caption">
          <span class="caption-no">${String(p.index + 1).padStart(2, '0')}</span>
          ${mood ? `<span class="caption-mood">${mood.emoji} ${esc(mood.label)}</span>` : ''}
          ${p.note ? `<span class="caption-note">${esc(p.note)}</span>` : ''}
        </div>
      </section>`;
  }).join('');

  win.document.open();
  win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>${esc(book.title)}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; font-family: "Noto Serif SC", "Songti SC", serif; color: #4a4237; }
  .sheet { width: 210mm; height: 297mm; padding: 18mm 16mm; page-break-after: always; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .page-frame { width: 100%; flex: 1; display: flex; align-items: center; justify-content: center; }
  .page-frame img { max-width: 100%; max-height: 100%; border-radius: 6px; box-shadow: 0 6px 24px rgba(90,75,55,.16); }
  .page-caption { margin-top: 10mm; display: flex; gap: 8mm; align-items: baseline; font-size: 12pt; }
  .caption-no { color: #b0a494; letter-spacing: .2em; }
  .caption-mood { padding: 1mm 4mm; border-radius: 99px; background: #f3ede3; }
  .caption-note { color: #6f6353; }
  .cover-sheet { background: linear-gradient(160deg, #fdf8f0, #f3e9dc); }
  .cover-box { text-align: center; padding: 24mm 12mm; border: 1px solid #e2d6c5; border-radius: 4px; width: 100%; }
  .cover-overline { letter-spacing: .4em; font-size: 9pt; color: #a89a86; }
  .cover-box h1 { font-size: 30pt; margin: 10mm 0 6mm; font-weight: 500; }
  .cover-sub { color: #857663; font-size: 12pt; }
  .cover-meta { margin-top: 20mm; color: #9c8e7b; font-size: 10pt; }
  .toc-sheet h2 { font-size: 20pt; font-weight: 500; margin-bottom: 10mm; }
  .toc-sheet ol { list-style: none; padding: 0; width: 100%; }
  .toc-sheet li { display: grid; grid-template-columns: 16mm 26mm 1fr; gap: 6mm; padding: 4mm 2mm; border-bottom: 1px dotted #dfd3c2; font-size: 11pt; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .sheet:last-child { page-break-after: auto; } }
</style></head><body>${cover}${toc}${body}
<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},400);});<\/script>
</body></html>`);
  win.document.close();
}

export async function exportLongImage(state) {
  if (!state) return;
  const {project, book, pages} = state;
  const w = project.width || 900;
  const h = project.height || 700;
  const scale = 2;
  const gap = 28;
  const pad = 28;
  const captionH = 46;
  const pageW = w * scale;
  const pageH = h * scale;

  const canvas = document.createElement('canvas');
  canvas.width = pageW + pad * 2;
  canvas.height = pad * 2 + pages.length * (pageH + captionH + gap) + 90;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fdf8f0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 书眉
  ctx.fillStyle = '#4a4237';
  ctx.font = `500 ${34}px "Songti SC", serif`;
  ctx.textAlign = 'center';
  ctx.fillText(book.title, canvas.width / 2, 62);
  ctx.fillStyle = '#a89a86';
  ctx.font = `400 ${18}px "Songti SC", serif`;
  if (book.subtitle) ctx.fillText(t(book.subtitle), canvas.width / 2, 92);

  let y = 118;
  for (const page of pages) {
    const im = await loadImage(page.image);
    const x = pad;
    ctx.save();
    ctx.shadowColor = 'rgba(120,100,75,.18)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, pageW, pageH);
    ctx.restore();
    ctx.drawImage(im, x, y, pageW, pageH);

    const mood = moodOf(page.mood?.key);
    const captionY = y + pageH + 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#b0a494';
    ctx.font = `400 ${16}px "Songti SC", serif`;
    ctx.fillText(String(page.index + 1).padStart(2, '0'), x + 4, captionY);
    if (mood) {
      ctx.fillStyle = mood.ink || '#6f6353';
      ctx.font = `400 ${16}px "Songti SC", serif`;
      ctx.fillText(`${mood.emoji} ${mood.label}`, x + 52, captionY);
    }
    if (page.note) {
      ctx.fillStyle = '#6f6353';
      ctx.font = `400 ${16}px "Songti SC", serif`;
      ctx.fillText(page.note.slice(0, 60), x + 156, captionY);
    }
    y += pageH + captionH + gap;
  }

  canvas.toBlob(blob => {
    if (blob) downloadBlob(blob, `${safeName(book.title)}-长图.png`);
  }, 'image/png');
}
