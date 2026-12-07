import {t} from './i18n.js';
const tour = document.querySelector('#studioTour');
const settings = document.querySelector('#studioSettings');
const pref = 'mellow.tour.hidden';
const visited = 'mellow.tour.session';
function read(key, session = false) {
  try { return (session ? sessionStorage : localStorage).getItem(key) === '1'; }
  catch { return false; }
}
function save(key, value, session = false) {
  try { (session ? sessionStorage : localStorage).setItem(key, value ? '1' : '0'); }
  catch { /* The guide also works when browser storage is unavailable. */ }
}
const steps = [
  ['home', '.hero-copy', '欢迎来慢慢画室', '用一分钟逛逛画室。你可以跟着提示走，也可以随时退出，按自己的节奏探索。'],
  ['home', '#collageDesk', '从一张拼贴桌开始', '首页上的照片、便签和猫咪标记都可以拖动。退出导览后，试着把它们挪到喜欢的位置。'],
  ['home', '.start-grid', '选一种方式动手', '选「拼贴时光」上传照片、一键抠图，再添加文字、调整图层。喜欢画线的话，可以从「一笔一画」或「随心涂画」开始。'],
  ['practice', '#practiceGrid', '跟着小练习画几笔', '在练习页挑一张卡片，跟着提示慢慢画。想听些声音时，点耳机就能选择音景和音量。'],
  ['gallery', '#gallery .page-heading', '回来接着画', '作品会保存在当前浏览器的作品库里。下次点作品就能继续，也可以导出工程备份。以后想再逛一次，从「设置」就能打开导览。']
];
let index = 0;
let origin = 'home';
let originalScroll = 0;
let marked;
let frame;
const hideNext = document.querySelector('#tourHide');
function move(page) {
  if (location.hash !== '#' + page) location.replace('#' + page);
}
function highlight() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    marked?.classList.remove('tour-highlight');
    if (!tour.open) return;
    marked = document.querySelector(steps[index][1]);
    if (marked && marked.getClientRects().length) {
      marked.classList.add('tour-highlight');
      window.scrollTo(0, Math.max(0, window.scrollY + marked.getBoundingClientRect().top - 94));
    }
  });
}
function render() {
  const [page, , title, copy] = steps[index];
  const last = index === steps.length - 1;
  tour.querySelector('h2').textContent = t(title);
  tour.querySelector('p').textContent = t(copy);
  tour.querySelector('.tour-count').textContent = t('画室导览 · {n} / {total}', {n: index + 1, total: steps.length});
  tour.querySelector('progress').value = index + 1;
  tour.querySelector('.tour-choice').hidden = !last;
  tour.querySelector('[data-back]').disabled = index === 0;
  tour.querySelector('[data-next]').textContent = last ? t('完成导览') : t('下一步 →');
  move(page);
  highlight();
}
document.addEventListener('mellow:langchange', () => { if (tour.open) render(); });
function start() {
  origin = ['practice','gallery'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  originalScroll = window.scrollY;
  index = 0;
  hideNext.checked = read(pref);
  save(visited, true, true);
  tour.showModal();
  render();
}
document.addEventListener('mellow:page', () => { if (tour.open) highlight(); });
tour.addEventListener('close', () => {
  marked?.classList.remove('tour-highlight');
  move(origin);
  requestAnimationFrame(() => window.scrollTo(0, originalScroll));
});
tour.querySelector('[data-back]').onclick = () => { if (index > 0) { index--; render(); } };
tour.querySelector('[data-next]').onclick = () => {
  if (index + 1 < steps.length) { index++; render(); }
  else { save(pref, hideNext.checked); tour.close(); }
};
tour.querySelector('[data-skip]').onclick = () => tour.close();
const auto = settings.querySelector('input');
document.querySelector('#openStudioSettings').onclick = () => { auto.checked = !read(pref); settings.showModal(); };
auto.onchange = () => save(pref, !auto.checked);
settings.querySelector('[data-replay]').onclick = () => { settings.close(); start(); };
settings.querySelector('[data-close]').onclick = () => settings.close();
if (['', '#home'].includes(location.hash) && !read(pref) && !read(visited)) start();
