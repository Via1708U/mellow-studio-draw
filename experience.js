const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
$('.skip-link').addEventListener('click', e => { if(document.body.classList.contains('editing')) { e.preventDefault(); $('#editor').focus(); } });
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const still = new URLSearchParams(location.search).has('still');
let paused = false;
try { paused = localStorage.getItem('mellow-motion-paused') === 'true'; } catch {}

// Native dialog supplies focus containment and Escape; closing restores the opener.
const menu = $('#mobileMenu');
const menuToggle = $('.menu-toggle');
function closeMenu() {
  if (menu.open) menu.close();
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', '打开导航');
  document.body.classList.remove('menu-open');
}
menuToggle.addEventListener('click', () => {
  if (menu.open) return closeMenu();
  menu.showModal();
  menuToggle.setAttribute('aria-expanded', 'true');
  menuToggle.setAttribute('aria-label', '关闭导航');
  document.body.classList.add('menu-open');
});
$('.menu-close').addEventListener('click', closeMenu);
menu.addEventListener('close', closeMenu);
menu.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
matchMedia('(min-width: 721px)').addEventListener('change', e => { if (e.matches) closeMenu(); });

const information = {
  privacy: {title: '你的作品，留在你的设备', paragraphs: [
    '画室的照片编辑、自动抠图和作品保存都在当前浏览器中进行。应用不会把你导入的照片或作品发送到生成服务。首次抠图需要从站点下载模型。',
    '浏览器会使用 IndexedDB 保存作品，使用本地存储记住配色、提示词草稿、桌面摆放和动画偏好。清理站点数据、使用无痕模式或更换浏览器，可能让这些内容无法继续访问。',
    '当前没有跨设备自动同步。请定期导出 .mellow 工程文件作为备份。本应用未添加广告或第三方访客分析脚本；站点登录和访问权限由托管平台管理。'
  ]},
  terms: {title: '轻松创作，也好好保存', paragraphs: [
    '慢慢画室用于个人艺术创作与日常放松。所有练习均可跳过或结束，没有评分，也不要求完成。',
    '请使用你有权使用的照片、字体与其他素材。上传内容和导出作品由你管理。自动抠图可能遗漏细节，应用前可通过修整画笔检查边缘。',
    '作品保存依赖当前浏览器的存储空间。建议定期导出工程文件；PNG 和 JPG 适合分享，工程文件用于继续编辑。当前没有真实压感笔刷或实时 AI 生图。'
  ]}
};
const infoModal = $('#infoModal');
$$('[data-info]').forEach(button => button.addEventListener('click', () => {
  const content = information[button.dataset.info];
  $('#infoTitle').textContent = content.title;
  $('#infoContent').replaceChildren(...content.paragraphs.map(text => {
    const p = document.createElement('p'); p.textContent = text; return p;
  }));
  infoModal.showModal();
}));
$('#infoClose').addEventListener('click', () => infoModal.close());

// Readable HTML is the source of truth. No screenshot crops or hidden areas are reconstructed.
const reveals = $$('.reveal');
const words = $$('.tagline-word');
const revealObserver = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (entry.intersectionRatio < .3 && !reduced.matches && !still) return;
    entry.target.classList.add('is-revealed');
    revealObserver.unobserve(entry.target);
  });
}, {threshold: [0, .3]});
reveals.forEach((element, index) => {
  if (element.classList.contains('start-card')) element.style.transitionDelay = `${(index - reveals.indexOf($('.start-card'))) * 85}ms`;
  if (reduced.matches || still) element.classList.add('is-revealed');
  else revealObserver.observe(element);
});
// Each Chinese phrase is a semantic word unit; stagger only the units entering together.
const wordObserver = new IntersectionObserver(entries => {
  entries.filter(e => e.isIntersecting).sort((a,b) => words.indexOf(a.target) - words.indexOf(b.target)).forEach((entry, index) => {
    entry.target.style.transitionDelay = `${index * 100}ms`;
    entry.target.classList.add('is-revealed'); wordObserver.unobserve(entry.target);
  });
}, {threshold:.8, rootMargin:'0px 0px -15% 0px'});
words.forEach(word => { if (reduced.matches || still) word.classList.add('is-revealed'); else wordObserver.observe(word); });

// One shared clock; individual story time advances only while that card is visible.
const stories = $$('[data-story]').map(element => ({element, time:0, visible:false}));
const collage = $('.collage-story');
const photo = collage.querySelector('.story-photo');
const tape = collage.querySelector('.story-tape');
const sticker = collage.querySelector('.story-sticker');
const lines = $$('.story-line');
lines.forEach(line => { line.style.strokeDasharray = '1'; });
const strokes = $$('.color-stroke');
const cursor = $('.paint-cursor');
let raf = 0, previous = 0;
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => { x=clamp(x); return x*x*(3-2*x); };
function track(keys, t) {
  if(t<=keys[0][0]) return keys[0][1];
  for(let i=1;i<keys.length;i++) if(t<=keys[i][0]) {
    const [a,v]=keys[i-1], [b,w]=keys[i]; return v+(w-v)*ease((t-a)/(b-a));
  }
  return keys.at(-1)[1];
}
function renderStory(story) {
  if (story.time < 2400) return;
  const t = ((story.time - 2400) % 6400) / 1000;
  if(story.element.dataset.story === 'collage') {
    // The photo is tried in a new position, placed back, and a heart seals the composition.
    const lift=track([[0,0],[1,-16],[1.5,-16],[2.4,0],[6.4,0]],t);
    const rotation=track([[0,8],[1,-8],[2.4,8],[6.4,8]],t);
    photo.style.transform=`translate(${lift}px,${lift}px) rotate(${rotation}deg)`;
    tape.style.opacity=track([[0,1],[.7,0],[2.1,0],[2.7,1],[6.4,1]],t);
    sticker.style.transform=`rotate(12deg) scale(${track([[0,1],[2.6,.8],[3.3,1.15],[3.8,1],[6.4,1]],t)})`;
  } else if(story.element.dataset.story === 'tangle') {
    // Four repeats build a small tangle, then the finished design rests.
    lines.forEach((line,i) => {
      const progress=t<.7?1-ease(t/.7):ease((t-.7-i*.6)/1.15);
      line.style.strokeDashoffset=1-progress;
    });
  } else {
    // Three colors are painted in sequence; the brush follows the active stroke.
    strokes.forEach((stroke,i) => {
      const progress=t<.6?1-ease(t/.6):ease((t-.8-i*.9)/1.1);
      stroke.style.clipPath=`inset(0 ${(1-progress)*100}% 0 0)`;
    });
    const active=Math.min(2,Math.max(0,Math.floor((t-.8)/.9)));
    const progress=clamp((t-.8-active*.9)/1.1);
    if(t>=.8&&t<3.7){
      const path=strokes[active], point=path.getPointAtLength(path.getTotalLength()*ease(progress));
      cursor.style.transform=`translate(${(point.x/300-.7)*cursor.parentElement.clientWidth}px,${(point.y/200-.5)*cursor.parentElement.clientHeight}px)`;
      cursor.style.opacity='1';
    }else{cursor.style.transform='';cursor.style.opacity=t<.6?'1':'0';}
    if(t>5.5)cursor.style.opacity=String(ease((t-5.5)/.9));
  }
}
function resetStory() {
  [photo,tape,sticker,cursor,...lines,...strokes].forEach(el => {
    ['transform','opacity','clip-path','stroke-dashoffset'].forEach(p => el.style.removeProperty(p));
  });
}
function shouldRun(){return !paused && !reduced.matches && !still && !document.hidden && !$('#home').hidden && stories.some(s=>s.visible);}
function tick(now) {
  raf=0;
  if(!shouldRun()){previous=0;return;}
  const delta=previous?Math.min(80,now-previous):0; previous=now;
  stories.forEach(story=>{if(story.visible){story.time+=delta;renderStory(story);}});
  raf=requestAnimationFrame(tick);
}
function updateClock(){if(!shouldRun()){cancelAnimationFrame(raf);raf=0;previous=0;}else if(!raf)raf=requestAnimationFrame(tick);}
const storyObserver=new IntersectionObserver(entries=>{
  entries.forEach(entry=>{stories.find(s=>s.element===entry.target).visible=entry.intersectionRatio>=.3;});updateClock();
},{threshold:[0,.3]});
stories.forEach(s=>storyObserver.observe(s.element));
document.addEventListener('visibilitychange',updateClock);
document.addEventListener('mellow:page',()=>{closeMenu();updateClock();});
function updateMotionPreference(){
  const off=paused||reduced.matches||still;
  document.documentElement.dataset.motion=off?'off':'on';
  $('#motionToggle').textContent=off?'开启示意动画':'暂停示意动画';
  $('#motionToggle').setAttribute('aria-pressed',String(off));
  $('#motionToggle').disabled=reduced.matches||still;
  if(reduced.matches)$('#motionToggle').textContent='已随系统减少动态';
  if(off)resetStory();
  if(reduced.matches||still){reveals.concat(words).forEach(el=>el.classList.add('is-revealed'));}
  if(still)document.documentElement.classList.remove('motion-ready');
  updateClock();
}
$('#motionToggle').addEventListener('click',()=>{paused=!paused;try{localStorage.setItem('mellow-motion-paused',String(paused));}catch{}updateMotionPreference();});
reduced.addEventListener('change',updateMotionPreference);
updateMotionPreference();

// Animate only a deliberate tool change, never every brush/slider update.
let previousTool = document.querySelector('.tool.active')?.dataset.tool;
const toolRail = document.querySelector('.tool-rail');
new MutationObserver(() => {
  const nextTool = toolRail.querySelector('.tool.active')?.dataset.tool;
  if (nextTool === previousTool) return;
  previousTool = nextTool;
  if (paused || reduced.matches || still) return;
  const panel = document.querySelector('#panelContent');
  panel.getAnimations().forEach(animation => animation.cancel());
  panel.animate([{opacity:0,translate:'0 5px'},{opacity:1,translate:'0 0'}], {duration:200,easing:'ease-out'});
}).observe(toolRail,{subtree:true,attributes:true,attributeFilter:['class']});
