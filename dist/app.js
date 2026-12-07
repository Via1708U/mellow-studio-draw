import {papers} from './paper-designs.js';
import {icons} from './icons.js';
import {paintPattern,patternData,exercises} from './patterns.js';
import {putProject,allProjects,getProject,removeProject,putSession,getSession,allSessions} from './storage.js?v=3';
import {removeBackground} from './cutout.js';
import {createGestureStudio} from './gesture-studio.js';
import {auth} from './auth.js?v=2';
import * as cloud from './cloud.js';
import * as collab from './collab.js';
import * as galleryCloud from './gallery-cloud.js';
import * as handbook from './handbook.js';
import {t, getLang} from './i18n.js';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>(icons[n]||icons.sparkles).replace('<svg ','<svg class="icon" aria-hidden="true" ');
function hydrateIcons(root=document){$$('[data-icon]',root).forEach(el=>el.outerHTML=icon(el.dataset.icon));}
let toastTimer;function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3400);}
const colors=['#8f3b55','#f78da7','#ffb477','#ffd26f','#a99aef','#7dc6c6','#fff8e7','#40323c'];
const styles=[{name:'暖阳纸片',colors:['#ffb4c2','#b84462','#ffd26f'],bg:'#fff8ef'},{name:'透明水彩',colors:['#bbd2c6','#e8c2b4','#b4c4d8'],bg:'#f8faf7'},{name:'蜡笔童趣',colors:['#e7b94e','#7d9c78','#d48c78'],bg:'#fff9e7'},{name:'复古手帐',colors:['#b0976e','#788064','#9c654f'],bg:'#f4ead4'},{name:'植物标本',colors:['#667b55','#b8be8a','#dab974'],bg:'#f6f4e9'},{name:'梦境剪纸',colors:['#b5a6c4','#8aabab','#d9b6a5'],bg:'#f5eef8'}];
let selectedStyle=0,canvas,projectId,artW=900,artH=700,currentMode='collage',activeTool='select',history=[],historyIndex=-1,loading=false,saveTimer,saveRevision=0,saveChain=Promise.resolve(),dirty=false,baseScale=1,userZoom=1,penOnly=false,brushColor=colors[0],brushSize=4,brushOpacity=1,brushPreset='pen',smooth=true,shapeAssist=false,symmetry='none',eraser=false,practiceId=null,practiceStep=0,cutoutState=null,modalEpoch=0;
let aiState={busy:false,error:'',image:''};
// ---- 协同运行时全局状态 ----
let collabSession = null;       // collab.CollabSession 实例
let collabRoomId = null;        // 当前加入的房间 id
let collabIsOwner = false;      // 当前用户是否房主
// ---- 电子手账：分页与心情 ----
let pages = [];                 // [{id, scene, mood:{key,label}, note, updated}]
let pageIndex = 0;
let bookMeta = null;            // {title, subtitle, author, createdAt}
let pageBusy = false;           // 翻页过程中禁止重复触发
// ---- 创作流程：情绪签到 → 艺术创作 → 反思回响 ----
let pendingCreation = null;     // 情绪前测完成后要去的地方
let pendingOpen = null;         // 已有作品：继续 / 新记录的上下文
let pendingSession = null;      // 已保存、等待关联新作品的前测记录
let currentSessionId = null;    // 当前作品对应的唯一前测 sessionId
let currentSession = null;      // 当前 session 缓存，包含前测与后测
let checkinPhase = 'pre';       // pre：创作前测；post：创作后测
let pendingPostAction = null;   // 后测后继续导出或退出
let checkinSubmitting = false;
const checkinResponses = new Map();
let checkinSpeech = null;
const CHECKIN_ITEMS = [
  {key:'tired-awake',left:'疲倦',leftEn:'Tired',right:'清醒',rightEn:'Awake'},
  {key:'content-discontent',left:'满足',leftEn:'Content',right:'不满足',rightEn:'Discontent'},
  {key:'agitated-calm',left:'烦躁',leftEn:'Agitated',right:'平静',rightEn:'Calm'},
  {key:'energy-without-energy',left:'精力充沛',leftEn:'Full of energy',right:'缺乏精力',rightEn:'Without energy'},
  {key:'unwell-well',left:'感觉不好',leftEn:'Unwell',right:'感觉良好',rightEn:'Well'},
  {key:'relaxed-tense',left:'放松',leftEn:'Relaxed',right:'紧张',rightEn:'Tense'}
];
// ---- 创作前后测：统一量表与三维度计分 ----
// 量表版本：Short Mood Scale (Wilhelm & Schoebi, 2007)，0–5 评分 (Kanning, 2013)
const SCALE_VERSION='short-mood-scale@1';
const SCALE_META={name:'Short Mood Scale',reference:'Wilhelm & Schoebi, 2007',responseFormat:'0-5',formatReference:'Kanning, 2013',version:SCALE_VERSION};
const SCALE_INSTRUCTION={zh:'此刻，我感觉……',en:'At this moment, I feel...'};
// 题号 Q1..Q6 与 CHECKIN_ITEMS 的顺序一一对应；q 为 0 基索引
const DIMENSIONS=[
  {key:'valence',label:'愉悦度',en:'Valence',formula:'(5 − Q2 + Q5) / 2',q:[1,4]},        // Q2 满足—不满足，Q5 感觉不好—感觉良好
  {key:'calmness',label:'平静程度',en:'Calmness',formula:'(Q3 + 5 − Q6) / 2',q:[2,5]},     // Q3 烦躁—平静，Q6 放松—紧张
  {key:'energeticArousal',label:'精力状态',en:'Energetic Arousal',formula:'(Q1 + 5 − Q4) / 2',q:[0,3]} // Q1 疲倦—清醒，Q4 精力充沛—缺乏精力
];
// 仅当六题顺序与本量表完全一致时才计分，避免把不同量表的数据混合计算
function computeScores(responses){
  if(!Array.isArray(responses)||responses.length!==CHECKIN_ITEMS.length) return null;
  const expected=CHECKIN_ITEMS.map(i=>i.key);
  if(!responses.every((r,i)=>r&&r.key===expected[i])) return null;
  const vals=responses.map(r=>(r&&r.declined!==true&&r.value!=null&&Number.isFinite(Number(r.value)))?Number(r.value):null);
  const out={};
  DIMENSIONS.forEach(def=>{
    const a=vals[def.q[0]],b=vals[def.q[1]];
    const recorded=a!=null&&b!=null;
    let value=null;
    if(recorded){
      if(def.key==='valence') value=(5-a+b)/2;            // (5 − Q2 + Q5) / 2
      else if(def.key==='calmness') value=(a+5-b)/2;      // (Q3 + 5 − Q6) / 2
      else value=(a+5-b)/2;                               // (Q1 + 5 − Q4) / 2
      value=Math.round(value*10)/10;
    }
    out[def.key]={key:def.key,label:def.label,en:def.en,formula:def.formula,value,recorded,note:recorded?null:'未记录'};
  });
  return out;
}
// 把任意版本的 session 归一化成统一结构（前测块 / 后测块 + 三维度得分 + 作品快照），不破坏旧数据
function normalizeSession(session,project){
  if(!session) return session;
  const s={...session};
  if(!s.pretest&&Array.isArray(s.responses)){
    s.pretest={status:'completed',completedAt:s.createdAt,scale:s.scale||SCALE_META,instruction:s.instruction||SCALE_INSTRUCTION,responses:s.responses,notes:s.notes||{}};
  }
  if(s.pretest){
    if(!s.pretest.scale) s.pretest.scale=SCALE_META;
    if(!s.pretest.scores) s.pretest.scores=computeScores(s.pretest.responses);
  }
  if(s.posttest&&Array.isArray(s.posttest.responses)&&!s.posttest.scores){
    s.posttest={...s.posttest,scores:computeScores(s.posttest.responses)};
  }
  if(!s.scaleVersion) s.scaleVersion=SCALE_VERSION;
  s.artworkId=s.artworkId||s.projectId||s.artwork?.id||null;
  if(!s.artwork&&project){
    s.artwork={id:project.id,name:project.name||'',thumbnail:project.thumbnail||'',mode:project.mode||'',createdAt:project.createdAt||project.updated||s.createdAt,updatedAt:project.updated||s.updatedAt};
  }
  return s;
}
function scoresHtml(scores){
  if(!scores) return '';
  return `<ul class="journal-dimensions">${DIMENSIONS.map(d=>{const r=scores[d.key];if(!r)return '';return `<li><span>${esc(r.label)}<small lang="en">${esc(r.en)}</small></span><strong>${r.recorded?`${r.value} / 5`:t('未记录')}</strong></li>`;}).join('')}</ul>`;
}
const FLOW_STEPS = [{no:'01',label:'情绪签到'},{no:'02',label:'艺术创作'},{no:'03',label:'反思回响'}];
function flowProgress(stage=1,extra=''){
  return `<div class="flow-progress ${extra}" role="list" aria-label="${t('创作流程：情绪签到、艺术创作、反思回响')}">${FLOW_STEPS.map((step,i)=>{
    const n=i+1,state=n<stage?'is-done':n===stage?'is-active':'';
    return `${i?'<span class="flow-line" aria-hidden="true"></span>':''}<span class="flow-step ${state}" role="listitem"${n===stage?' aria-current="step"':''}><span class="flow-dot">${n<stage?'✓':step.no}</span><span class="flow-name">${t(step.label)}</span></span>`;
  }).join('')}</div>`;
}
function renderCheckinItems(){
  const root=$('#checkinScale');if(!root)return;
  root.innerHTML=CHECKIN_ITEMS.map((item,index)=>`<fieldset class="checkin-item" data-checkin-row="${item.key}"><legend><span>${String(index+1).padStart(2,'0')}</span>${item.left} — ${item.right}<small lang="en">${item.leftEn} — ${item.rightEn}</small></legend><div class="checkin-item-scale"><span class="checkin-anchor">${item.left}<small lang="en">${item.leftEn}</small></span><div class="checkin-radios">${[0,1,2,3,4,5].map(value=>`<label class="checkin-radio"><input type="radio" name="checkin-${item.key}" value="${value}" data-checkin-item="${item.key}" aria-label="${t('{n} 分',{n:value})}"><span>${value}</span></label>`).join('')}</div><span class="checkin-anchor is-right">${item.right}<small lang="en">${item.rightEn}</small></span></div><label class="checkin-decline"><input type="radio" name="checkin-${item.key}" value="declined" data-checkin-item="${item.key}"><span>${t('不愿回答')}</span></label></fieldset>`).join('');
}
function updateCheckinProgress(){
  const count=checkinResponses.size,submit=$('#checkinSubmit');
  if($('#checkinProgress'))$('#checkinProgress').textContent=checkinSubmitting?t('正在保存这次创作记录…'):t('已完成 {count} / {total} 项',{count,total:CHECKIN_ITEMS.length});
  if(submit)submit.disabled=checkinSubmitting||count!==CHECKIN_ITEMS.length;
  if($('#posttestLater'))$('#posttestLater').disabled=checkinSubmitting;
  if($('#posttestSkip'))$('#posttestSkip').disabled=checkinSubmitting;
}
function updateSpeechButtons(activeTarget=''){
  $$('[data-action="checkin-speech"]').forEach(button=>{const active=button.dataset.target===activeTarget;button.classList.toggle('is-listening',active);button.setAttribute('aria-pressed',String(active));const label=button.querySelector('span:last-child');if(label)label.textContent=active?t('停止录音'):t('语音输入');});
}
function stopCheckinSpeech(){
  if(!checkinSpeech)return;
  const active=checkinSpeech;checkinSpeech=null;
  try{active.recognition.stop();}catch{}
  updateSpeechButtons();
}
function renderCheckinSupport(){
  const supported=Boolean(window.SpeechRecognition||window.webkitSpeechRecognition);
  $$('[data-action="checkin-speech"]').forEach(button=>button.disabled=!supported);
  const note=$('#checkinSpeechSupport');if(note)note.textContent=supported?t('语音转文字需要麦克风权限，识别后的文字可以直接修改。'):t('当前浏览器不支持语音转文字，可以直接输入文字。');
}
function configureCheckinPhase(phase){
  checkinPhase=phase;const post=phase==='post';
  $('#checkinOverline').textContent=post?'EMOTIONAL POST-TEST':'EMOTIONAL CHECK-IN';
  $('#checkinDescription').textContent=post?t('创作告一段落后，请再根据此刻的真实感受作答。条目、顺序与评分方式均与创作前测一致。'):t('在开始创作前，请根据此刻的真实感受作答。每题 0–5 分，0 更接近左侧描述，5 更接近右侧描述；没有好坏，也可以选择“不愿回答”。');
  $('#posttestAssurance').hidden=!post;
  $('.checkin-notes-heading .overline').textContent=post?'OPTIONAL REFLECTIONS':'A FEW OPTIONAL NOTES';
  $('#checkinNotesTitle').textContent=post?t('留下最后的反思回响。'):t('再留一点创作线索。');
  const questions=post?[t('今天最终创作了什么？'),t('创作过程中有什么感受和体验？'),t('最终作品与最初的创作意图是否一致？为什么？')]:[t('今天想创作什么？'),t('目前有什么创作思路？'),t('你正在什么情境下进行创作？')];
  const placeholders=post?[t('例如：一张记录今天散步的拼贴'),t('可以写下专注、放松、困难、惊喜，或任何真实体验'),t('例如：基本一致，我保留了最初的暖色主题；也可以说说不一致的地方')]:[t('例如：一张关于周末散步的拼贴'),t('颜色、素材、构图，或任何还说不完整的想法'),t('例如：午休时，在安静的房间里，有十分钟空闲')];
  $$('.checkin-question-head label').forEach((label,index)=>label.innerHTML=`${questions[index]}<span>${t('选填')}</span>`);
  ['checkinIntention','checkinIdeas','checkinContext'].forEach((field,index)=>{$('#'+field).placeholder=placeholders[index];});
  $('#checkinCancel').hidden=post;$('#posttestLater').hidden=!post;$('#posttestSkip').hidden=!post;
  $('#checkinSubmit').textContent=post?t('保存后测并继续 →'):t('保存并进入创作 →');
}
function resetCheckinForm(){
  stopCheckinSpeech();checkinSubmitting=false;checkinResponses.clear();
  const form=$('#emotionalCheckinForm');if(form)form.reset();
  $$('.checkin-item').forEach(item=>item.classList.remove('has-error'));
  updateCheckinProgress();renderCheckinSupport();
}
function startMoodCheckin(destination={}){
  const current=location.hash.slice(1);
  pendingCreation={...destination,returnTo:['home','practice','gallery'].includes(current)?current:'home'};
  pendingSession=null;pendingPostAction=null;configureCheckinPhase('pre');resetCheckinForm();
  if($('#modal').open)closeModal();
  navigate('checkin');
}
function toggleCheckinSpeech(targetId){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition){toast(t('当前浏览器不支持语音转文字，请直接输入文字。'));return;}
  if(checkinSpeech?.target.id===targetId){stopCheckinSpeech();return;}
  stopCheckinSpeech();
  const target=document.getElementById(targetId);if(!target)return;
  const recognition=new Recognition(),state={recognition,target,base:target.value.trim(),final:''};
  checkinSpeech=state;recognition.lang='zh-CN';recognition.interimResults=true;recognition.continuous=false;
  recognition.onresult=event=>{
    if(checkinSpeech!==state)return;
    let interim='';
    for(let i=event.resultIndex;i<event.results.length;i++){const text=event.results[i][0].transcript;if(event.results[i].isFinal)state.final+=text;else interim+=text;}
    const addition=state.final+interim;
    target.value=[state.base,addition].filter(Boolean).join(state.base&&addition?' ':'').slice(0,Number(target.maxLength)||1000);
  };
  recognition.onerror=event=>{
    if(checkinSpeech!==state)return;
    const message=event.error==='not-allowed'?t('麦克风权限未开启，可以允许权限后再试，或直接输入文字。'):event.error==='no-speech'?t('没有听清，请再试一次，或直接输入文字。'):t('语音转文字暂时不可用，可以直接输入文字。');
    if($('#checkinSpeechSupport'))$('#checkinSpeechSupport').textContent=message;
  };
  recognition.onend=()=>{if(checkinSpeech!==state)return;checkinSpeech=null;updateSpeechButtons();};
  try{recognition.start();updateSpeechButtons(targetId);if($('#checkinSpeechSupport'))$('#checkinSpeechSupport').textContent=t('正在聆听…识别结果会填入当前问题，也可以点击“停止录音”。');}catch{checkinSpeech=null;updateSpeechButtons();toast(t('语音转文字暂时无法启动，请直接输入文字。'));}
}
function collectCheckinResponses(){
  return CHECKIN_ITEMS.map((item,index)=>{const answer=checkinResponses.get(item.key);return {order:index+1,key:item.key,left:item.left,leftEn:item.leftEn,right:item.right,rightEn:item.rightEn,value:answer.declined?null:answer.value,declined:answer.declined};});
}
async function finishMoodCheckin(){
  if(checkinPhase==='post')return finishPosttest();
  if(checkinSubmitting)return;
  if(!auth.isAuthenticated){auth.remember('home');location.hash='login';return;}
  const missing=CHECKIN_ITEMS.filter(item=>!checkinResponses.has(item.key));
  if(missing.length){
    missing.forEach(item=>$(`[data-checkin-row="${item.key}"]`)?.classList.add('has-error'));
    $(`[data-checkin-row="${missing[0].key}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});
    toast(t('还有 {n} 项未作答，也可以选“不愿回答”。',{n:missing.length}));return;
  }
  checkinSubmitting=true;updateCheckinProgress();stopCheckinSpeech();
  const dest=pendingCreation||{type:'editor',mode:'collage',returnTo:'home'},sessionId=id(),now=Date.now();
  const responses=collectCheckinResponses();
  const notes={intention:$('#checkinIntention').value.trim(),ideas:$('#checkinIdeas').value.trim(),context:$('#checkinContext').value.trim()};
  const session={
    id:sessionId,sessionId,schema:'mellow-emotional-checkin',version:1,createdAt:now,updatedAt:now,status:'pretest-completed',projectId:null,artworkId:null,scaleVersion:SCALE_VERSION,
    scale:SCALE_META,instruction:SCALE_INSTRUCTION,
    responses,notes,
    pretest:{status:'completed',completedAt:now,scale:SCALE_META,instruction:SCALE_INSTRUCTION,responses,scores:computeScores(responses),notes},
    destination:{type:dest.type||'editor',mode:dest.mode||null,guided:Boolean(dest.guided),paper:dest.paper||null,family:dest.family||null}
  };
  try{await putSession(session);}catch{checkinSubmitting=false;updateCheckinProgress();if($('#checkinProgress'))$('#checkinProgress').textContent=t('保存未完成，请再试一次。');toast(t('这次前测暂时无法保存，请检查浏览器存储权限后重试。'));return;}
  pendingSession=session;pendingCreation=null;
  if(dest.type==='paper-library'){await navigate('home');showPaperLibrary(dest.family||'曼陀罗');return;}
  await enterEditor(dest.mode||'collage',null,Boolean(dest.guided),dest.paper||null);
}
async function getOrCreateCurrentSession(){
  if(currentSession&&currentSession.sessionId===currentSessionId)return currentSession;
  if(currentSessionId){const stored=await getSession(currentSessionId);if(stored){currentSession=normalizeSession(stored);return currentSession;}}
  const now=Date.now(),sessionId=currentSessionId||id();currentSessionId=sessionId;
  currentSession={id:sessionId,sessionId,schema:'mellow-emotional-checkin',version:1,createdAt:now,updatedAt:now,status:'in-progress',projectId,artworkId:projectId,scaleVersion:SCALE_VERSION,legacy:true,scale:null,instruction:null,responses:null,notes:null,pretest:null,posttest:null};
  await putSession(currentSession);dirty=true;await saveProject();return currentSession;
}
async function shouldOfferPosttest(){
  if(!canvas||collabRoomId||document.body.classList.contains('collab-mode'))return false;
  try{const session=await getOrCreateCurrentSession();return !['completed','skipped'].includes(session.posttest?.status);}catch{return false;}
}
function resumeEditor(){
  $('#siteHeader').hidden=true;$('#main').hidden=true;$('#editor').hidden=false;document.body.classList.add('editing');$$('.page').forEach(x=>x.hidden=true);requestAnimationFrame(fitCanvas);location.hash='studio';document.dispatchEvent(new CustomEvent('mellow:page',{detail:'studio'}));
}
async function continueAfterPosttest(){
  const action=pendingPostAction||{type:'exit',page:'home'};pendingPostAction=null;
  if(action.type==='export'){resumeEditor();exportDialog();return;}
  await navigate(action.page||'home');
}
async function beginPosttest(action){
  pendingPostAction=action;await saveProject();configureCheckinPhase('post');resetCheckinForm();await navigate('posttest');
}
async function requestExportWithPosttest(){
  if(await shouldOfferPosttest())await beginPosttest({type:'export'});else exportDialog();
}
async function finishPosttest(){
  if(checkinSubmitting)return;
  const missing=CHECKIN_ITEMS.filter(item=>!checkinResponses.has(item.key));
  if(missing.length){missing.forEach(item=>$(`[data-checkin-row="${item.key}"]`)?.classList.add('has-error'));$(`[data-checkin-row="${missing[0].key}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});toast(t('还有 {n} 项未作答，也可以选“不愿回答”。',{n:missing.length}));return;}
  checkinSubmitting=true;updateCheckinProgress();stopCheckinSpeech();
  try{
    const session=await getOrCreateCurrentSession(),now=Date.now();
    const responses=collectCheckinResponses();
    const reflections={finalWork:$('#checkinIntention').value.trim(),experience:$('#checkinIdeas').value.trim(),alignment:$('#checkinContext').value.trim()};
    session.posttest={status:'completed',completedAt:now,scale:SCALE_META,instruction:SCALE_INSTRUCTION,responses,scores:computeScores(responses),reflections};
    session.projectId=projectId;session.artworkId=projectId;session.updatedAt=now;session.status='completed';await putSession(session);currentSession=session;dirty=true;await saveProject();
  }catch{checkinSubmitting=false;updateCheckinProgress();toast(t('后测暂时无法保存。你可以重试，也可以选择稍后填写或跳过。'));return;}
  toast(t('后测与文字反思已保存，并同步到心情日志。'));await continueAfterPosttest();
}
async function deferPosttest(){
  stopCheckinSpeech();
  try{if(currentSession){currentSession.posttestDeferredAt=Date.now();currentSession.updatedAt=Date.now();await putSession(currentSession);}}catch{}
  await continueAfterPosttest();
}
async function skipPosttest(){
  stopCheckinSpeech();
  try{const session=await getOrCreateCurrentSession(),now=Date.now();session.posttest={...(session.posttest||{}),status:'skipped',skippedAt:now};session.updatedAt=now;await putSession(session);currentSession=session;}catch{}
  await continueAfterPosttest();
}
$('#checkinScale').addEventListener('change',event=>{
  const input=event.target.closest('input[data-checkin-item]');if(!input)return;
  const declined=input.value==='declined';
  checkinResponses.set(input.dataset.checkinItem,{value:declined?null:Number(input.value),declined});
  input.closest('.checkin-item')?.classList.remove('has-error');updateCheckinProgress();
});
$('#emotionalCheckinForm').addEventListener('submit',async event=>{event.preventDefault();try{await finishMoodCheckin();}catch{checkinSubmitting=false;updateCheckinProgress();toast(t('创作页暂时未能打开，请再试一次。'));}});
function openExistingChoice(project,source='local'){
  const p=normalizeStoredProject(project);
  if(!p){toast(t('这张作品暂时打不开。'));return;}
  pendingOpen={project:p,source};
  const count=Array.isArray(p.pages)?p.pages.length:1;
  modal(`<div class="existing-modal"><span class="overline">YOUR LITTLE COLLECTION</span><h2>${t('继续这张作品，还是开始新的？')}</h2><p>${t('「{name}」已经在这里，共 {count} 页。两种方式都不会删掉原来的内容。',{name:esc(p.name||t('未命名')),count})}</p><div class="existing-progress">${flowProgress(2,'is-modal')}</div><div class="choice-grid"><button type="button" class="choice-card" data-action="existing-continue"><span class="choice-kicker">${t('01 / 继续上次创作')}</span><strong>${t('接着上次，慢慢画')}</strong><small>${t('打开原来的画布和分页，从上次停下的地方继续。')}</small></button><button type="button" class="choice-card" data-action="existing-new"><span class="choice-kicker">${t('02 / 开启新的创作记录')}</span><strong>${t('从情绪签到开始')}</strong><small>${t('保留这张作品，另开一份新的创作记录。')}</small></button></div><div class="button-row"><button class="secondary" data-action="modal-close">${t('先不打开')}</button></div></div>`);
}
async function continueExisting(){
  const ctx=pendingOpen;pendingOpen=null;pendingSession=null;
  if(!ctx?.project){toast(t('这张作品暂时打不开。'));return;}
  const p=ctx.project;
  closeModal();
  if(ctx.source==='cloud'){
    p.id=id();p.updated=Date.now();
    await putProject(p);
    location.hash='home';
    await enterEditor(p.mode||'collage',p);
    toast(t('已从云端下载并打开。'));
  }else{
    await enterEditor(p.mode||'collage',p);
  }
}
function startNewFromExisting(){
  const ctx=pendingOpen;pendingOpen=null;
  if(!ctx?.project){toast(t('这张作品暂时打不开。'));return;}
  const p=ctx.project;
  startMoodCheckin({type:'editor',mode:p.mode||'collage',paper:validPaper(p.paper)||null});
}

// 挂到 auth 上让 collab.js 里的 canUndoBy 能判断"房主全撤"
auth.isOwnerOfCurrentRoom = () => collabIsOwner;
auth.currentCollabRoom = () => collabRoomId;
try{const pref=JSON.parse(localStorage.getItem('mellow-styles')||'null');if(pref){selectedStyle=Math.max(0,Math.min(styles.length-1,Number(pref.selected)||0));pref.colors?.forEach((cs,i)=>{if(styles[i]&&Array.isArray(cs)&&cs.length===3&&cs.every(c=>/^#[0-9a-f]{6}$/i.test(c)))styles[i].colors=cs;});}}catch{}
function persistStyles(){try{localStorage.setItem('mellow-styles',JSON.stringify({selected:selectedStyle,colors:styles.map(s=>s.colors)}));}catch{}}
const id=()=>crypto.randomUUID();const custom=['id','name','kind','originalSrc','locked','guide'];
if(window.fabric){fabric.FabricObject.customProperties=custom;Object.assign(fabric.FabricObject.ownDefaults,{cornerColor:'#ffffff',cornerStrokeColor:'#6b855c',borderColor:'#6b855c',cornerStyle:'circle',cornerSize:10,transparentCorners:false,padding:5,borderScaleFactor:1.2});}
function modal(html,cls=''){modalEpoch++;$('#modal').className=cls;$('#modalContent').innerHTML=`<div class="modal-inner">${html}</div>`;hydrateIcons($('#modal'));if(!$('#modal').open)$('#modal').showModal();}
function closeModal(){modalEpoch++;$('#modal').close();cutoutState=null;}
$('#modal').addEventListener('cancel',()=>{modalEpoch++;cutoutState=null;pendingOpen=null;pendingCreation=null;pendingSession=null;});
let currentPaper=null;
let gestureDrag=null;
const gestureStudio=createGestureStudio({
  colors,
  getCanvas:()=>canvas,
  getBrushState:()=>({color:brushColor,width:brushSize,opacity:brushOpacity}),
  setBrushColor:color=>{brushColor=color;eraser=false;setDrawingState();},
  setBrushSize:size=>{brushSize=Math.max(1,Math.min(55,Number(size)));setDrawingState();},
  setEraser:enabled=>{eraser=Boolean(enabled);setDrawingState();},
  undo:()=>undoRedo(-1),
  toast,
  renderGesturePanel:()=>{if(activeTool==='gesture')renderPanel();},
  onGestureState:active=>$('#editor')?.classList.toggle('gesture-active',active),
  addImage,
  addShape,
  addAsset:()=>addImage('assets/art/daisy-sprig.png',t('一枝雏菊')),
  openCutout,
  addGestureStroke(points){if(!canvas||points.length<2)return;const d=points.map((p,i)=>`${i?'L':'M'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');const path=metadata(new fabric.Path(d,{fill:null,stroke:brushColor,strokeWidth:brushSize,strokeLineCap:'round',strokeLineJoin:'round',opacity:brushOpacity}),t('手势笔迹'),'stroke');canvas.add(path);canvas.setActiveObject(path);canvas.requestRenderAll();record();},
  eraseAt(client){if(!canvas)return;const target=canvas.findTarget?.({clientX:client.x,clientY:client.y});if(target?.kind==='stroke'){canvas.remove(target);canvas.requestRenderAll();record();}},
  beginGestureDrag(client,point){if(!canvas)return false;const target=canvas.findTarget?.({clientX:client.x,clientY:client.y});if(!target)return false;if(target.locked){toast(t('这一层已锁定。'));return false;}canvas.setActiveObject(target);gestureDrag={target,dx:point.x-(target.left||0),dy:point.y-(target.top||0)};canvas.requestRenderAll();renderLayers();return true;},
  moveGestureDrag(point){if(!gestureDrag)return;gestureDrag.target.set({left:point.x-gestureDrag.dx,top:point.y-gestureDrag.dy});gestureDrag.target.setCoords();canvas.requestRenderAll();},
  endGestureDrag(){if(!gestureDrag)return;gestureDrag=null;renderLayers();record();},
  deleteSelected(){const target=canvas?.getActiveObject();if(!target)return;if(target.locked){toast(t('这一层已锁定。'));return;}canvas.remove(target);canvas.discardActiveObject();canvas.requestRenderAll();record();}
});
function validPaper(p){
  return p && Number.isInteger(p.index) && papers[p.index] && [0,1,2].includes(p.variant) ? {index:p.index,variant:p.variant} : null;
}
function paperSvg(p, variant){
  return p.v[variant].replace('<svg viewBox="0 0 200 150"', '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="25 0 150 150"');
}
function showPaperLibrary(family){
  const tabs=['曼陀罗','缠绕画'].map(f=>`<button data-action="paper-group" data-value="${f}" aria-pressed="${f===family}">${t(f)} · ${t('{n} 款',{n:8})}</button>`).join('');
  const cards=papers.map((p,i)=>p.f===family?`<button data-action="paper-detail" data-value="${i}">${p.v[0]}<strong>${p.n}</strong><small>${p.t}</small></button>`:'').join('');
  modal(`<div class="paper-heading"><h2>${t('一笔一画')}</h2><button data-action="modal-close">${t('关闭')}</button></div><p>${t('挑一款喜欢的纹样，再选画纸。')}</p><div class="paper-tabs">${tabs}</div><div class="paper-grid">${cards}</div>`,'paper-library');
}
function showPaperDetail(index,variant){
  const p=papers[index];
  const variants=p.f==='曼陀罗'?[t('六向舒展'),t('八向簇生'),t('十二向细密')]:[t('大纹留白'),t('中纹铺陈'),t('细纹密织')];
  const options=variants.map((name,i)=>`<button data-action="paper-variant" data-index="${index}" data-value="${i}" aria-pressed="${i===variant}">${name}</button>`).join('');
  modal(`<button data-action="paper-group" data-value="${p.f}">${t('← 返回选款')}</button><h2>${p.n}</h2><div class="paper-preview">${p.v[variant]}</div><p>${p.d}</p><div class="paper-tabs">${options}</div><button class="primary" data-action="paper-start" data-index="${index}" data-value="${variant}">${t('用这张画纸开始')}</button>`,'paper-library');
}
function imageLoaded(src){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('图片读取失败'));im.src=src;});}
async function imageData(src,max=1600){const im=await imageLoaded(src);const ratio=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight));const c=document.createElement('canvas');c.width=Math.round(im.naturalWidth*ratio);c.height=Math.round(im.naturalHeight*ratio);c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/png');}
function metadata(obj,name,kind){obj.set({id:id(),name,kind});return obj;}
async function addImage(src,name=t('照片'),options={}){const data=src.startsWith('data:')?src:await imageData(src);const img=await fabric.FabricImage.fromURL(data);const {width:displayWidth,...placement}=options;const maxWidth=displayWidth||artW*.42;img.scaleToWidth(maxWidth);metadata(img,name,'image');img.set({originalSrc:data,left:options.left??(artW-img.getScaledWidth())/2,top:options.top??(artH-img.getScaledHeight())/2,...placement});canvas.add(img);canvas.setActiveObject(img);canvas.requestRenderAll();if(!loading)record();return img;}
function addText(text=t('写下一点喜欢的话'),options={}){const textbox=metadata(new fabric.Textbox(text,{left:artW*.18,top:artH*.4,width:artW*.64,fontFamily:'serif',fontSize:40,fill:brushColor,lineHeight:1.4,textAlign:'left',...options}),t('文字'),'text');canvas.add(textbox);canvas.setActiveObject(textbox);canvas.requestRenderAll();if(!loading)record();return textbox;}
function addShape(type){let o;const opts={left:artW*.3,top:artH*.3,fill:styles[selectedStyle].colors[0]};if(type==='paper')o=new fabric.Rect({...opts,width:260,height:190,angle:-5});else if(type==='circle')o=new fabric.Circle({...opts,radius:90});else if(type==='tape')o=new fabric.Rect({...opts,width:220,height:44,fill:'#d6b879',opacity:.62,angle:-8});else if(type==='star')o=new fabric.Polygon(Array.from({length:10},(_,i)=>({x:Math.cos(i*Math.PI/5-Math.PI/2)*(i%2?35:75),y:Math.sin(i*Math.PI/5-Math.PI/2)*(i%2?35:75)})),{...opts,fill:'#d4b66d'});else if(type==='heart')o=new fabric.Path('M 50 90 C 10 60 -10 30 10 10 C 30 -8 48 6 50 20 C 60 -5 85 -6 98 12 C 120 40 83 67 50 90',{...opts,fill:'#c69783',scaleX:1.2,scaleY:1.2});else o=new fabric.Rect({...opts,width:180,height:140,rx:10,ry:10});metadata(o,{paper:t('纸片'),circle:t('圆形'),tape:t('胶带'),star:t('星星'),heart:t('爱心')}[type]||t('形状'),'shape');canvas.add(o);canvas.setActiveObject(o);canvas.requestRenderAll();record();}
async function createTemplate(mode){loading=true;canvas.clear();canvas.backgroundColor='#fffdf6';
 if(currentPaper){
  const sheet = papers[currentPaper.index];
  const svg = paperSvg(sheet, currentPaper.variant);
  const source = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const png = await imageData(source, 900);
  await addImage(png, t('{name} · 起稿',{name:sheet.n}), {left:0,top:0,width:artW,opacity:.40,locked:true,guide:true,selectable:false,evented:false});
 }else if(mode==='collage'){
  const p=metadata(new fabric.Rect({left:82,top:102,width:405,height:458,fill:'#ffe4c6',angle:-6}),t('米色纸片'),'shape');canvas.add(p);
  await addImage('assets/art/sunlit-landscape.png',t('一小片阳光'),{left:105,top:120,width:360,angle:-6});
  canvas.add(metadata(new fabric.Rect({left:213,top:80,width:148,height:40,fill:'#ffd277',opacity:.62,angle:-5}),t('纸胶带'),'shape'));
  addText(t('拾起日常里的\n一点光。'),{left:530,top:123,width:280,fontSize:43,fill:'#99445c'});
  addText('little things, lovely days.',{left:540,top:260,width:280,fontSize:18,fontFamily:'Georgia',fontStyle:'italic',fill:'#a24c64'});
  await addImage('assets/art/daisy-sprig.png',t('一枝雏菊'),{left:600,top:338,width:165,angle:9});
  await addImage('assets/art/sleepy-cat.png',t('午睡的小猫'),{left:359,top:430,width:239});
  addText(t('今天，也有小小的美好。'),{left:127,top:555,width:400,fontSize:20,fill:'#a24c64'});
 }else if(mode==='mandala'){
  for(const r of [80,170,270])canvas.add(metadata(new fabric.Circle({left:artW/2-r,top:artH/2-r,radius:r,fill:'transparent',stroke:'#cfd5c0',strokeWidth:1,strokeDashArray:[3,6],selectable:false,evented:false,excludeFromExport:false,locked:true,guide:true}),t('辅助圆'),'guide'));
 }
 canvas.discardActiveObject();loading=false;canvas.requestRenderAll();}
function initCanvas(){if(canvas)return;if(!window.fabric)throw new Error('画布资源未加载，请刷新重试。');canvas=new fabric.Canvas('artCanvas',{width:artW,height:artH,backgroundColor:'#fffdf6',preserveObjectStacking:true,selectionColor:'#849c6925',selectionBorderColor:'#8a9f72',enablePointerEvents:true,stopContextMenu:true,fireRightClick:false,perPixelTargetFind:false});
 canvas.on('object:modified',()=>record());canvas.on('text:changed',()=>scheduleRecord());canvas.on('selection:created',selectionChanged);canvas.on('selection:updated',selectionChanged);canvas.on('selection:cleared',selectionChanged);
 let pointerUpTime=0;canvas.on('mouse:move',()=>{pointerUpTime=performance.now();});
 canvas.on('path:created',async({path})=>{if(loading)return;loading=true;metadata(path,t('自由笔迹'),'stroke');path.opacity=brushOpacity;const points=canvas.freeDrawingBrush?._points||[];
  if(shapeAssist&&performance.now()-pointerUpTime>330&&points.length>2){const first=points[0],last=points.at(-1),xs=points.map(p=>p.x),ys=points.map(p=>p.y);let w=Math.max(...xs)-Math.min(...xs),h=Math.max(...ys)-Math.min(...ys),replacement;const closed=Math.hypot(first.x-last.x,first.y-last.y)<Math.max(w,h)*.25;
   if(closed&&w>15&&h>15){replacement=new fabric.Ellipse({left:Math.min(...xs),top:Math.min(...ys),rx:w/2,ry:h/2,fill:'transparent',stroke:brushColor,strokeWidth:brushSize,opacity:brushOpacity});}else replacement=new fabric.Line([first.x,first.y,last.x,last.y],{stroke:brushColor,strokeWidth:brushSize,strokeLineCap:'round',opacity:brushOpacity});canvas.remove(path);path=metadata(replacement,t('辅助线条'),'stroke');canvas.add(path);
  }else if(!smooth&&points.length>1){const d=points.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' ');canvas.remove(path);path=metadata(new fabric.Path(d,{fill:null,stroke:brushColor,strokeWidth:brushSize,strokeLineCap:'round',strokeLineJoin:'round',opacity:brushOpacity}),t('自由笔迹'),'stroke');canvas.add(path);}
  const copies=[];if(symmetry==='mirror'){const clone=await path.clone();clone.set({id:id(),flipX:!path.flipX,left:artW-path.left-path.getScaledWidth()});copies.push(clone);}else if(symmetry==='radial'){const center=path.getCenterPoint();const count=currentPaper&&currentMode==='mandala'?[6,8,12][currentPaper.variant]:6;for(let i=1;i<count;i++){const clone=await path.clone(),a=i*2*Math.PI/count,dx=center.x-artW/2,dy=center.y-artH/2;clone.set({id:id(),angle:(path.angle||0)+i*360/count});clone.setPositionByOrigin(new fabric.Point(artW/2+dx*Math.cos(a)-dy*Math.sin(a),artH/2+dx*Math.sin(a)+dy*Math.cos(a)),'center','center');copies.push(clone);}}
  if(copies.length){canvas.remove(path);const group=metadata(new fabric.Group([path,...copies]),symmetry==='mirror'?t('镜像笔迹'):t('对称笔迹'),'stroke');canvas.add(group);}loading=false;canvas.requestRenderAll();record();
 });
 canvas.on('mouse:down',({target})=>{if(eraser&&target&&target.kind==='stroke'){canvas.remove(target);canvas.requestRenderAll();record();}});
 canvas.on('mouse:wheel',({e})=>{e.preventDefault();e.stopPropagation();userZoom=Math.max(.35,Math.min(3,userZoom*(e.deltaY>0?.92:1.08)));fitCanvas();});
 setupTouchNavigation();new ResizeObserver(()=>fitCanvas()).observe($('#canvasArea'));
}
function setupTouchNavigation(){const upper=canvas.upperCanvasEl;const touches=new Map();let start=null;function blockFinger(e){return penOnly&&e.pointerType==='touch';}upper.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(touches.size===2){const a=[...touches.values()];start={distance:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y),zoom:userZoom,mid:{x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2},pan:panOffset()};canvas.isDrawingMode=false;canvas.freeDrawingBrush?._reset();canvas.clearContext(canvas.contextTop);e.stopImmediatePropagation();}else if(blockFinger(e))e.stopImmediatePropagation();}},true);upper.addEventListener('pointermove',e=>{if(!touches.has(e.pointerId))return;touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(touches.size===2&&start){e.stopImmediatePropagation();e.preventDefault();const a=[...touches.values()],dist=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);userZoom=Math.max(.35,Math.min(3,start.zoom*dist/start.distance));pan={x:start.pan.x+(a[0].x+a[1].x)/2-start.mid.x,y:start.pan.y+(a[0].y+a[1].y)/2-start.mid.y};fitCanvas();}else if(blockFinger(e)){e.stopImmediatePropagation();}},true);const finish=e=>{if(!touches.has(e.pointerId))return;const wasGesture=Boolean(start);touches.delete(e.pointerId);if(wasGesture){e.stopImmediatePropagation();canvas.clearContext(canvas.contextTop);}if(touches.size===0){start=null;setDrawingState();}if(blockFinger(e))e.stopImmediatePropagation();};upper.addEventListener('pointerup',finish,true);upper.addEventListener('pointercancel',finish,true);}
let pan={x:0,y:0};function panOffset(){return {...pan};}
function fitCanvas(){if(!canvas||$('#editor').hidden)return;const box=$('#canvasArea'),pad=window.innerWidth<=650?32:56;const availableW=Math.max(100,box.clientWidth-pad),availableH=Math.max(100,box.clientHeight-pad);baseScale=Math.min(availableW/artW,availableH/artH);const scale=baseScale*userZoom;canvas.setDimensions({width:Math.round(artW*scale),height:Math.round(artH*scale)});canvas.setZoom(scale);$('#paperFrame').style.transform=`translate(${pan.x}px,${pan.y}px)`;$('#zoomLabel').textContent=Math.round(userZoom*100)+'%';canvas.requestRenderAll();}
function capturePage(){if(!canvas||!pages.length)return;const p=pages[pageIndex];if(!p)return;p.scene=canvas.toObject(custom);p.updated=Date.now();}
function documentData(){capturePage();const scene=pages[pageIndex]?.scene||(canvas?canvas.toObject(custom):null);return {paper:currentPaper,schema:'mellow-studio',version:2,id:projectId,sessionId:currentSessionId||null,name:$('#projectName').value||t('未命名的美好'),width:artW,height:artH,mode:currentMode,scene,pages:pages.map(p=>({id:p.id,scene:p.scene||null,mood:p.mood||null,note:p.note||'',updated:p.updated||Date.now()})),pageIndex,book:bookMeta?{...bookMeta,title:$('#projectName').value||bookMeta.title}:null,updated:Date.now()};}
function snapshot(){return JSON.stringify({scene:canvas.toObject(custom),width:artW,height:artH});}
function record(){if(loading||!canvas)return;const snap=snapshot();if(snap!==history[historyIndex]){history=history.slice(0,historyIndex+1);history.push(snap);if(history.length>35)history.shift();historyIndex=history.length-1;}dirty=true;renderLayers();scheduleSave();updateUndo();}
let recordTimer;function scheduleRecord(){clearTimeout(recordTimer);recordTimer=setTimeout(record,350);}
function updateUndo(){$('[data-action="undo"]').disabled=historyIndex<=0;$('[data-action="redo"]').disabled=historyIndex>=history.length-1;}
async function undoRedo(delta){
  if(loading||historyIndex+delta<0||historyIndex+delta>=history.length)return;
  // 协同房间里：普通成员只能撤自己的，房主可以撤所有人的
  if (collabRoomId && !collabIsOwner) {
    const canUndo = collab.canUndoBy(history, historyIndex + delta, auth.user?.id);
    if (!canUndo) { toast(t('这一步不是你画的，不能撤销。')); return; }
  }
  loading=true;historyIndex+=delta;const data=JSON.parse(history[historyIndex]);artW=data.width;artH=data.height;try{await canvas.loadFromJSON(data.scene);restoreLocks();}finally{loading=false;}fitCanvas();renderLayers();selectionChanged();dirty=true;scheduleSave();updateUndo();}
function restoreLocks(){canvas.getObjects().forEach(o=>{if(o.locked)o.set({selectable:false,evented:false});});}
function scheduleSave(){saveRevision++;dirty=true;$('#saveStatus').textContent=t('正在保存…');clearTimeout(saveTimer);saveTimer=setTimeout(()=>saveProject(),700);}
async function saveProject(){
  if(!canvas||!projectId)return;
  clearTimeout(saveTimer);
  const revision=saveRevision;
  const data=documentData();
  try{data.thumbnail=canvas.toDataURL({format:'png',multiplier:300/canvas.getWidth()});}catch{data.thumbnail='';}
  // 把作品快照同步到当前创作记录（session）：刷新后每条记录仍自带作品名/缩略图/模式/时间；
  // 仅在名称、模式或关联变化时写回，避免每次自动保存都重复写同一条记录。
  if(currentSession){
    const prev=currentSession.artwork||{};
    const changed=!currentSession.artwork||prev.name!==data.name||prev.mode!==data.mode||currentSession.artworkId!==projectId||currentSession.projectId!==projectId;
    currentSession.artworkId=projectId;currentSession.projectId=projectId;
    currentSession.artwork={id:projectId,name:data.name,thumbnail:data.thumbnail,mode:data.mode,createdAt:prev.createdAt||data.updated,updatedAt:data.updated};
    currentSession.updatedAt=Date.now();
    if(changed) putSession(currentSession).catch(()=>{});
  }
  saveChain=saveChain.catch(()=>{}).then(()=>putProject(data));
  try{
    await saveChain;
    if(revision===saveRevision&&data.id===projectId){
      dirty=false;
      $('#saveStatus').textContent=t('已保存到此设备');
      // 登录且配置了 Supabase → 显示"同步到云端"按钮
      if (auth.isAuthenticated && cloud.isCloudConfigured()) {
        let btn = $('#syncCloudBtn');
        if (!btn) {
          btn = document.createElement('button');
          btn.id = 'syncCloudBtn';
          btn.className = 'cloud-sync-btn pending';
          btn.dataset.action = 'sync-to-cloud';
          btn.innerHTML = t('☁ 同步到云端');
          $('#saveStatus').after(btn);
        } else {
          btn.classList.remove('done');
          btn.classList.add('pending');
        }
      }
    }
  }catch{
    $('#saveStatus').textContent=t('保存失败，请导出工程备份');
    toast(t('此设备暂时无法保存，请导出工程备份。'));
  }
}
async function enterEditor(mode='collage',existing=null,guided=false,paper=null){
  if(canvas&&dirty)await saveProject();
  // 云端作品：pages / book 存在 meta 里，先还原成统一结构
  if(existing&&!Array.isArray(existing.pages)&&existing.meta&&Array.isArray(existing.meta.pages)){
    existing={...existing,...existing.meta,pages:existing.meta.pages,book:existing.meta.book,pageIndex:existing.meta.pageIndex||0};
  }
  $('#siteHeader').hidden=true;$('#main').hidden=true;$('#editor').hidden=false;document.body.classList.add('editing');document.body.classList.remove('focus-mode');initCanvas();loading=true;pan={x:0,y:0};userZoom=1;practiceId=guided?mode:null;practiceStep=0;currentMode=mode;currentPaper=validPaper(existing?.paper ?? paper);artW=existing?.width||(currentPaper?800:900);artH=existing?.height||(currentPaper?800:700);projectId=existing?.id||id();const sessionForNew=!existing?pendingSession:null;currentSessionId=existing?.sessionId||sessionForNew?.sessionId||null;currentSession=sessionForNew||null;pendingSession=null;if(sessionForNew){sessionForNew.projectId=projectId;sessionForNew.updatedAt=Date.now();sessionForNew.status='in-progress';sessionForNew.destination={type:'editor',mode,guided:Boolean(guided),paper:currentPaper,family:null};putSession(sessionForNew).catch(()=>{});}$('#projectName').value=existing?.name||(currentPaper?papers[currentPaper.index].n:'')||({collage:t('今天的小美好'),tangle:t('一笔一画，慢慢生长'),mandala:t('此刻的小花'),draw:t('今天的颜色'),waves:t('线条的散步')}[mode]||t('我的创作'));
  // ---- 手账分页 ----
  pages=handbook.normalizePages(existing);
  pageIndex=Math.max(0,Math.min(pages.length-1,Number(existing?.pageIndex)||0));
  bookMeta=handbook.normalizeBook({...existing,name:$('#projectName').value});
  try{const first=pages[pageIndex]?.scene;if(first){await canvas.loadFromJSON(first);restoreLocks();}else if(existing){canvas.clear();canvas.backgroundColor='#fffdf6';}else await createTemplate(mode);}catch(e){toast(t('部分素材未能加载，仍然可以继续创作。'));}finally{loading=false;}
  history=[];historyIndex=-1;symmetry=mode==='mandala'?'radial':'none';eraser=false;brushSize=mode==='tangle'?2.5:4;activeTool=mode==='collage'?'select':'draw';record();renderPanel();setDrawingState();renderPracticeBanner();renderPageStrip();renderMoodChip();const ef=$('#editorFlowProgress');if(ef)ef.innerHTML=flowProgress(2,'is-compact');$('.editor-layout').classList.remove('panel-open','show-layers');requestAnimationFrame(fitCanvas);window.location.hash='studio';document.dispatchEvent(new CustomEvent('mellow:page',{detail:'studio'}));}
// ============================================================================
// 电子手账：分页 / 心情 / 翻书
// ============================================================================
function cloneScene(scene){if(!scene)return null;const copy=JSON.parse(JSON.stringify(scene));const walk=list=>{if(!Array.isArray(list))return;list.forEach(o=>{o.id=id();if(Array.isArray(o.objects))walk(o.objects);});};walk(copy.objects);return copy;}

function renderPageStrip(){
  const strip=$('#pageStrip');if(!strip)return;
  if(!pages.length){strip.innerHTML='';return;}
  strip.innerHTML=pages.map((p,i)=>{
    const m=handbook.moodOf(p.mood?.key);
    return `<button class="page-chip ${i===pageIndex?'active':''}" data-action="goto-page" data-index="${i}" title="${t('第 {n} 页',{n:i+1})}${m?' · '+m.label:''}"><span class="chip-no">${i+1}</span><span class="chip-mood">${m?m.emoji:'·'}</span>${pages.length>1?`<span class="chip-close" data-action="delete-page" data-index="${i}" title="${t('删除这一页')}">×</span>`:''}</button>`;
  }).join('')+`<button class="page-chip add" data-action="add-page" title="${t('新增一页')}">＋</button><button class="page-chip add" data-action="dup-page" title="${t('复制当前页')}">⧉</button>`;
}

function renderMoodChip(){
  const chip=$('#moodChip');if(!chip)return;
  const p=pages[pageIndex];const m=handbook.moodOf(p?.mood?.key);
  chip.innerHTML=m?`<span>${m.emoji}</span><span>${m.label}</span>`:'<span>🫧</span><span>'+t('记心情')+'</span>';
  chip.classList.toggle('has-mood',Boolean(m));
  chip.style.background=m?m.color:'';
  chip.title=m?`${t('本页心情：{mood}',{mood:m.label})}${p?.note?t('（有备注）'):''}`:t('给这一页记一个心情');
}

async function gotoPage(i){
  if(pageBusy)return;
  if(collabRoomId){toast(t('协同房间里暂时不能翻页。'));return;}
  if(!pages.length)return;
  i=Math.max(0,Math.min(pages.length-1,i));
  if(i===pageIndex){renderPageStrip();return;}
  pageBusy=true;capturePage();
  const target=pages[i];loading=true;
  try{if(target.scene){await canvas.loadFromJSON(target.scene);restoreLocks();}else{canvas.clear();canvas.backgroundColor='#fffdf6';}}catch{toast(t('这一页暂时打不开。'));}finally{loading=false;}
  pageIndex=i;history=[];historyIndex=-1;record();renderPageStrip();renderMoodChip();fitCanvas();scheduleSave();pageBusy=false;
}

async function addPage(){
  if(pageBusy)return;
  if(collabRoomId){toast(t('协同房间里暂时不能新增页面。'));return;}
  pageBusy=true;capturePage();
  pages.splice(pageIndex+1,0,{id:id(),scene:null,mood:null,note:'',updated:Date.now()});
  pageIndex+=1;loading=true;try{canvas.clear();canvas.backgroundColor='#fffdf6';}finally{loading=false;}
  history=[];historyIndex=-1;record();renderPageStrip();renderMoodChip();fitCanvas();scheduleSave();pageBusy=false;
  toast(t('新的一页，慢慢写。'));
}

async function duplicatePage(){
  if(pageBusy)return;
  if(collabRoomId){toast(t('协同房间里暂时不能复制页面。'));return;}
  pageBusy=true;capturePage();
  const src=pages[pageIndex];
  const copy={id:id(),scene:cloneScene(src?.scene),mood:src?.mood?{...src.mood}:null,note:src?.note||'',updated:Date.now()};
  pages.splice(pageIndex+1,0,copy);pageIndex+=1;
  loading=true;try{if(copy.scene){await canvas.loadFromJSON(copy.scene);restoreLocks();}}catch{}finally{loading=false;}
  history=[];historyIndex=-1;record();renderPageStrip();renderMoodChip();fitCanvas();scheduleSave();pageBusy=false;
  toast(t('已复制这一页。'));
}

async function deletePage(i){
  if(collabRoomId){toast(t('协同房间里暂时不能删除页面。'));return;}
  if(pages.length<=1){toast(t('至少留一页给自己。'));return;}
  const index=Number.isFinite(i)?i:pageIndex;
  pages.splice(index,1);
  if(pageIndex>=pages.length)pageIndex=pages.length-1;else if(index<pageIndex)pageIndex-=1;
  const target=pages[pageIndex];loading=true;
  try{if(target?.scene){await canvas.loadFromJSON(target.scene);restoreLocks();}else{canvas.clear();canvas.backgroundColor='#fffdf6';}}catch{}finally{loading=false;}
  history=[];historyIndex=-1;record();renderPageStrip();renderMoodChip();fitCanvas();scheduleSave();
  toast(t('这一页已经收起来了。'));
}

let moodDraft='';
function openMoodDialog(){
  const p=pages[pageIndex];if(!p)return;
  moodDraft=p.mood?.key||'';
  modal(`<h2>${t('第 {n} 页，今天是什么心情？',{n:pageIndex+1})}</h2><p>${t('选一个心情，再写一句想留给以后自己的话。')}</p><div class="mood-grid">${handbook.MOODS.map(m=>`<button type="button" class="mood-option ${m.key===moodDraft?'active':''}" data-action="mood-pick" data-value="${m.key}"><span class="mood-emoji">${m.emoji}</span><span class="mood-label">${m.label}</span></button>`).join('')}</div><label for="moodNote" class="sr-only">${t('心情备注')}</label><textarea id="moodNote" class="mood-note" maxlength="200" placeholder="${t('写一句此刻想说的话…')}">${esc(p.note||'')}</textarea><div class="button-row"><button class="secondary" data-action="mood-clear">${t('不记心情')}</button><button class="secondary" data-action="modal-close">${t('取消')}</button><button class="primary" data-action="mood-save">${t('记在这一页')}</button></div>`);
}

function saveMoodToPage(){
  const p=pages[pageIndex];if(!p)return;
  const m=handbook.moodOf(moodDraft);
  p.mood=m?{key:m.key,label:m.label}:null;
  p.note=($('#moodNote')?.value||'').trim();
  p.updated=Date.now();
  renderMoodChip();renderPageStrip();scheduleSave();closeModal();
  toast(m?t('已记下「{mood}」。',{mood:m.label}):t('已记下这一页的备注。'));
}

async function showBookView(project){
  if(canvas&&dirty)await saveProject();
  if(collabSession){try{collabSession.destroy();}catch{}collabSession=null;}
  collabRoomId=null;collabIsOwner=false;document.body.classList.remove('collab-mode');$('#collabBar')?.remove();
  document.body.classList.remove('editing','focus-mode');
  $('#editor').hidden=true;$('#siteHeader').hidden=false;$('#main').hidden=false;
  $$('.page').forEach(x=>x.hidden=x.id!=='book');
  $$('[data-page]').forEach(x=>x.classList.remove('active'));
  window.scrollTo(0,0);
  await handbook.openBookView(project);
}

async function previewBook(){
  if(collabRoomId){toast(t('协同房间里暂时不能翻书。'));return;}
  await saveProject();
  location.hash='book/'+projectId;
}

async function navigate(page){
  if(page==='collab')return; // collab 不走普通 navigate，由 hashchange 单独处理
  if(!['checkin','posttest'].includes(page))stopCheckinSpeech();
  if((page==='journal'||page==='checkin'||page==='posttest')&&!auth.isAuthenticated){location.hash='login';return;}
  if(auth.guard(page))return;
  if(page==='studio')return;
  if((page==='login'||page==='register')&&auth.isAuthenticated)page=auth.takeNext()||'home';
  if(!$('#editor').hidden&&!['checkin','posttest','studio','login','register'].includes(page)&&await shouldOfferPosttest()){await beginPosttest({type:'exit',page});return;}
  if(canvas&&dirty)await saveProject();
  document.body.classList.remove('editing','focus-mode');$('#editor').hidden=true;
  // 协同状态清理
  if (collabSession) { collabSession.destroy(); collabSession = null; }
  collabRoomId = null; collabIsOwner = false;
  $('#collabBar')?.remove();
  $('#siteHeader').hidden=false;$('#main').hidden=false;
  const section=page==='register'?'login':page==='posttest'?'checkin':page;
  $$('.page').forEach(x=>x.hidden=x.id!==section);
  $$('[data-page]').forEach(x=>{x.classList.toggle('active',x.dataset.page===page);if(x.dataset.page===page)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
  document.dispatchEvent(new CustomEvent('mellow:page',{detail:page}));
  if(page==='gallery')await renderGallery();
  if(page==='journal'){const jp=$('#journalFlowProgress');if(jp)jp.innerHTML=flowProgress(3);await renderJournal();}
  if(page==='practice')renderExercises();
  if(page==='checkin'){const cp=$('#checkinFlowProgress');if(cp)cp.innerHTML=flowProgress(1);}
  if(page==='posttest'){const cp=$('#checkinFlowProgress');if(cp)cp.innerHTML=flowProgress(3);}
  window.scrollTo(0,0);
  if(location.hash!=='#'+page)location.hash=page;
}
window.addEventListener('hashchange',async ()=>{
  let p=location.hash.slice(1)||'home';
  // 协同路由：#collab/<roomId>
  if(p.startsWith('collab/')){
    const roomId = p.slice(7);
    if (auth.guard('gallery')) return; // 未登录跳登录
    await openCollabRoom(roomId);
    return;
  }
  // 手账翻书路由：#book/<projectId>
  if(p.startsWith('book/')){
    const pid=p.slice(5);
    const project=await getProject(pid);
    if(!project){toast(t('这本手账没找到，先回到作品页吧。'));location.hash='gallery';return;}
    await showBookView(project);
    return;
  }
  if(p==='main'){document.querySelector('#main').focus();return;}
  if(['home','gallery','practice','journal','checkin','posttest','login','register'].includes(p))navigate(p);
  else if(p==='studio'){
    if(canvas){$('#siteHeader').hidden=true;$('#main').hidden=true;$('#editor').hidden=false;document.body.classList.add('editing');$$('.page').forEach(x=>x.hidden=true);requestAnimationFrame(fitCanvas);}
    else navigate(auth.isAuthenticated?'home':'login');
  }
});

// ============================================================================
// 协同房间入口
// ============================================================================

// 打开协同房间：初始化编辑器 + 加入/启动 CollabSession
async function openCollabRoom(roomId) {
  if (!cloud.isCloudConfigured()) { toast(t('还没有配置 Supabase，协同功能不可用。')); location.hash = 'gallery'; return; }
  if (!auth.isAuthenticated) { auth.remember('gallery'); location.hash = 'login'; return; }

  try {
    // 先确认我和房间的关系（是房主还是成员）
    const room = await cloud.getRoom(auth, roomId);
    if (!room) { toast(t('房间不存在或你没有权限。')); location.hash = 'gallery'; return; }
    if (room.status === 'closed') { toast(t('房主已经关闭了这间房。')); location.hash = 'gallery'; return; }

    const isOwner = room.owner_id === auth.user.id;
    // 如果我不是房主，先尝试加入（RLS 会强校验好友关系）
    if (!isOwner) {
      try { await cloud.joinRoom(auth, roomId); } catch (e) {
        toast(e.message || t('只有房主已通过好友申请才能加入房间。'));
        location.hash = 'gallery'; return;
      }
    }

    // 进入编辑器（用一个临时 mode）
    $('#siteHeader').hidden = true; $('#main').hidden = true; $('#editor').hidden = false;
    document.body.classList.add('editing');
    initCanvas();
    pan = {x:0,y:0}; userZoom = 1;
    collabRoomId = roomId; collabIsOwner = isOwner;
    projectId = id(); // 协同房间不绑定本地作品 ID
    currentMode = 'collage';
    // 协同房间从 snapshot 开始，不清空画布，让 CollabSession.init() 去加载 snapshot + events
    document.body.classList.add('collab-mode');
    $('#projectName').value = room.name || t('慢慢一间房');
    $('#saveStatus').textContent = isOwner ? t('协同中 · 房主') : t('协同中 · 成员');

    // 启动 CollabSession
    collabSession = isOwner
      ? await collab.createRoom({canvas, name: room.name})
      : await collab.joinRoom({canvas, roomId});

    renderCollabBar();
    window.location.hash = 'collab/' + roomId;
    document.dispatchEvent(new CustomEvent('mellow:page', {detail: 'studio'}));
  } catch (e) {
    console.error('openCollabRoom failed', e);
    toast(e.message || t('加入房间失败，请重试。'));
    location.hash = 'gallery';
  }
}

// 在编辑器顶部显示协同顶栏（房主/成员、成员列表、房间级撤销、保存成品）
function renderCollabBar() {
  const existing = document.querySelector('#collabBar');
  if (existing) existing.remove();
  const bar = document.createElement('div');
  bar.id = 'collabBar';
  bar.className = 'collab-bar';
  bar.innerHTML = `
    <span class="collab-badge ${collabIsOwner ? 'owner' : 'member'}">${collabIsOwner ? t('🏠 房主') : t('👥 成员')}</span>
    <span class="collab-room-id" title="${t('房间链接')}">${t('房间：{id}…',{id:collabRoomId?.slice(0,8)})}</span>
    <div class="collab-members" id="collabMembers">${t('… 加载成员')}</div>
    <div class="collab-actions">
      ${collabIsOwner ? `<button class="quiet-button" id="collabRoomUndo" data-action="collab-room-undo" title="${t('撤销所有人的上一步')}">${t('↺ 全房撤销')}</button>` : ''}
      <button class="quiet-button" data-action="collab-save-as-local">${t('保存到我的作品')}</button>
      ${collabIsOwner ? `<button class="secondary" data-action="collab-close">${t('关闭房间')}</button>` : `<button class="secondary" data-action="collab-leave">${t('退出房间')}</button>`}
    </div>
  `;
  document.querySelector('#editor .editor-header').appendChild(bar);
  hydrateIcons(bar);

  // 定期刷新成员列表
  const refresh = async () => {
    try {
      const members = await collab.listRoomMembers(collabRoomId);
      const el = document.querySelector('#collabMembers');
      if (el) el.innerHTML = members.map(m =>
        `<span class="collab-member ${m.role}">${esc(m.username || t('慢慢同学'))}${m.role === 'owner' ? ' · '+t('房主') : ''}${m.role === 'kicked' ? ' · '+t('已踢出') : ''}</span>`
      ).join('');
    } catch {}
  };
  refresh();
  setInterval(refresh, 8000);

  // 房主给房间级撤销按钮绑事件
  if (collabIsOwner) {
    bar.querySelector('[data-action="collab-room-undo"]')?.addEventListener('click', async () => {
      if (historyIndex > 0) {
        await undoRedo(-1);
        toast(t('已撤销最近一步（所有人）。'));
      } else {
        toast(t('已经没有可撤销的了。'));
      }
    });
  }
}

// 在画廊创建新协同房间（先选房间名，然后进入编辑器）
async function createCollabRoomFlow() {
  if (!auth.isAuthenticated) { auth.remember('gallery'); location.hash = 'login'; return; }
  if (!cloud.isCloudConfigured()) { toast(t('还没有配置 Supabase。')); return; }

  modal(`
    <h2>${t('开一间慢慢协同的房间')}</h2>
    <p>${t('只有你已通过好友申请的朋友能通过链接加入。')}</p>
    <label for="collabRoomName" class="control-label">${t('房间名称')}</label>
    <input id="collabRoomName" value="${t('慢慢一间房')}" maxlength="40" class="collab-name-input">
    <div class="button-row">
      <button class="secondary" data-action="modal-close">${t('再想想')}</button>
      <button class="primary" data-action="collab-create-confirm">${t('创建房间 →')}</button>
    </div>
  `,'collab-modal');
  const input = document.querySelector('#collabRoomName');
  if (input) setTimeout(() => input.focus(), 50);
}

async function doCreateCollabRoom() {
  const name = document.querySelector('#collabRoomName')?.value?.trim() || t('慢慢一间房');
  closeModal();
  try {
    const roomId = await cloud.createRoom(auth, {name});
    location.hash = 'collab/' + roomId;
  } catch (e) { toast(e.message || t('房间没创建成功。')); }
}

async function doCloseCollabRoom() {
  modal(`
    <h2>${t('关闭这间房？')}</h2>
    <p>${t('关闭后所有人都会被移出房间，你仍可以在画廊重新看到它的快照，但不能再继续协同。')}</p>
    <div class="button-row">
      <button class="secondary" data-action="modal-close">${t('不关闭')}</button>
      <button class="primary" data-action="collab-close-confirm">${t('确认关闭')}</button>
    </div>
  `,'collab-modal');
}

async function doCloseCollabRoomConfirm() {
  closeModal();
  try {
    await collab.closeRoom(collabRoomId);
    collabSession = null; collabRoomId = null; collabIsOwner = false;
    document.body.classList.remove('collab-mode');
    $('#collabBar')?.remove();
    toast(t('房间已关闭。'));
    location.hash = 'gallery';
  } catch (e) { toast(e.message || t('房间没关掉。')); }
}

async function doLeaveCollabRoom() {
  try {
    await cloud.leaveRoom(auth, collabRoomId);
    collabSession?.destroy(); collabSession = null;
    collabRoomId = null; collabIsOwner = false;
    document.body.classList.remove('collab-mode');
    $('#collabBar')?.remove();
    toast(t('已退出房间。'));
    location.hash = 'gallery';
  } catch (e) { toast(e.message || t('退出没成功。')); }
}

// 把协同画布保存为本地作品副本
async function doCollabSaveAsLocal() {
  if (!canvas) return;
  try {
    const data = documentData();
    data.thumbnail = canvas.toDataURL({format:'png',multiplier:300/canvas.getWidth()});
    // 用一个新的 projectId 存到 IndexedDB
    data.id = id();
    data.updated = Date.now();
    await putProject(data);
    toast(t('已保存到你的本地作品库，可以继续留在协同房间。'));
  } catch { toast(t('保存没成功，请导出工程备份。')); }
}

// 协同房间 → 从朋友列表邀请时，预先创建一个房间然后跳转
async function openCollabWithFriend(friendId) {
  try {
    const roomId = await cloud.createRoom(auth, {name: t('和朋友一起 · {date}',{date:new Date().toLocaleDateString('zh-CN')})});
    location.hash = 'collab/' + roomId;
  } catch (e) { toast(e.message || t('房间没创建成功。')); }
}
function setDrawingState(){if(!canvas)return;canvas.isDrawingMode=activeTool==='draw'&&!eraser;canvas.selection=activeTool==='select';canvas.defaultCursor=eraser?'crosshair':'default';canvas.skipTargetFind=canvas.isDrawingMode;const brush=new fabric.PencilBrush(canvas);brush.color=brushColor;brush.width=brushSize;brush.decimate=smooth?Math.max(.2,brushSize*.15):0;canvas.freeDrawingBrush=brush;if(brushPreset==='soft')brush.shadow=new fabric.Shadow({blur:brushSize*.6,color:brushColor,offsetX:0,offsetY:0});}
function selectTool(tool){if(tool==='layers'){$('.editor-layout').classList.toggle('show-layers');$('.editor-layout').classList.remove('panel-open');return;}if(tool!=='gesture')gestureStudio.stop();activeTool=tool;eraser=false;setDrawingState();renderPanel();$('.editor-layout').classList.remove('show-layers');if(innerWidth<=650)$('.editor-layout').classList.add('panel-open');}
// 灵感小助手：把描述交给 Supabase Edge Function，由它调用生图模型并以 data URL 返回。
async function generateAiArt(){
  if(!canvas||aiState.busy)return;
  let prompt='';
  try{prompt=(localStorage.getItem('mellow-prompt')||'').trim();}catch{}
  if(!prompt)return toast(t('先写下你想要什么，再让小助手画。'));
  if(!auth.client)return toast(t('还没有配置 Supabase，暂时无法生成。'));
  aiState={busy:true,error:'',image:''};
  renderPanel();
  try{
    const {data,error}=await auth.client.functions.invoke('generate-art',{body:{prompt}});
    if(error)throw error;
    if(!data?.image)throw new Error(t('生成服务没有返回图片，请稍后再试。'));
    aiState={busy:false,error:'',image:data.image};
  }catch(e){
    aiState={busy:false,error:await aiErrorMessage(e),image:''};
  }
  if(activeTool==='ai')renderPanel();
}
async function aiErrorMessage(e){
  const status=Number(e?.status||e?.context?.status||0);
  if(status===404)return t('生成服务还没有部署：部署 Supabase 的 generate-art 函数后就能用了。');
  if(status===401||status===403)return t('登录状态已过期，请重新登录后再试。');
  if(status===429){
    let body=null;
    try{body=await e.context.json();}catch{}
    const server=String(body?.error||'');
    if(getLang()!=='en')return server||t('今天的生成额度用完了，明天再来吧。');
    return server.includes('全站')
      ? 'The studio’s daily image limit is used up. Please come back tomorrow.'
      : 'You have reached today’s image limit. Please come back tomorrow.';
  }
  if(status>=500)return t('生成服务暂时开小差了，请稍后再试。');
  if(e?.name==='FunctionsFetchError')return t('连不上生成服务，请检查网络。');
  return e?.message||t('生成没有完成，请稍后再试。');
}
async function addAiToCanvas(){
  if(!aiState.image||!canvas)return;
  await addImage(aiState.image,t('灵感素材'));
  aiState={busy:false,error:'',image:''};
  toast(t('已经放到画布上，可以拖动、缩放，或点抠图去掉白底。'));
  renderPanel();
}
const swatches=(action='brush-color')=>`<div class="swatches">${colors.map(c=>`<button class="swatch ${brushColor===c?'chosen':''}" style="background:${c}" data-action="${action}" data-color="${c}" aria-label="${t('颜色 {color}',{color:c})}"></button>`).join('')}<input type="color" value="${brushColor}" data-input="${action}" aria-label="${t('自定义颜色')}"></div>`;
function renderPanel(){const title={select:t('随心摆一摆'),draw:t('一笔一画'),elements:t('收集一点美好'),photo:t('把照片带进来'),text:t('写给自己的话'),background:t('选一张喜欢的纸'),ai:t('灵感小助手'),gesture:t('手势画室')};$('#panelTitle').textContent=title[activeTool];$$('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===activeTool));if(activeTool==='gesture'){gestureStudio.mount($('#panelContent'));return;}let html='';const obj=canvas?.getActiveObject();
 if(activeTool==='select')html=`<p class="panel-description">${t('轻点选中，拖动摆放。')}<br>${t('握住角上的圆点调整大小，上方圆点可以旋转。')}</p><div class="control-group"><div class="control-label">${t('从一个小东西开始')}</div><button class="panel-button" data-action="photo-upload">${icon('image')} ${t('上传我的照片')}</button><button class="panel-button" data-action="add-text">${icon('type')} ${t('添加一句话')}</button><button class="panel-button" data-action="tool-elements">${icon('shapes')} ${t('挑选拼贴素材')}</button></div><div class="tip-box">${t('双指可以缩放与移动画布。选中图层后，可以在右侧调整它的前后位置。')}</div><div class="keyboard-list"><kbd>⌘ Z</kbd> ${t('撤销')}　<kbd>⌘ ⇧ Z</kbd> ${t('重做')}<br><kbd>Delete</kbd> ${t('删除选中的元素')}</div><button class="panel-button" data-action="blank">${icon('plus')} ${t('从一张空白纸开始')}</button><button class="panel-button" data-action="group">${icon('layers')} ${t('将选中元素编组')}</button><button class="panel-button" data-action="ungroup">${t('拆开选中的组')}</button><div class="welcome-stamp">make yourself at home.</div>`;
 if(activeTool==='draw')html=`<p class="panel-description">${t('不必想好下一笔，跟着手的感觉走。')}</p><div class="brush-presets">${[['pen','针管笔'],['pencil','铅笔'],['soft','柔边笔'],['eraser','整笔擦除']].map(([k,n])=>`<button class="${(eraser?k==='eraser':brushPreset===k)?'active':''}" data-action="brush-preset" data-value="${k}"><span class="brush-line" style="${k==='pencil'?'opacity:.5;border-width:1px':''}"></span>${t(n)}</button>`).join('')}</div><div class="control-group"><div class="control-label">${t('笔触颜色')}</div>${swatches()}</div><div class="control-group"><label class="control-label">${t('笔触大小')} <small id="brushSizeLabel">${brushSize}px</small></label><input type="range" min="1" max="55" step=".5" value="${brushSize}" data-input="brush-size" aria-label="${t('笔触大小')}"></div><div class="control-group"><label class="control-label">${t('不透明度')}</label><input type="range" min=".1" max="1" step=".05" value="${brushOpacity}" data-input="brush-opacity" aria-label="${t('笔触透明度')}"></div><label class="toggle-row">${t('笔迹平滑')}<input type="checkbox" data-input="smooth" ${smooth?'checked':''}></label><label class="toggle-row">${t('停笔成形')}<input type="checkbox" data-input="shape-assist" ${shapeAssist?'checked':''}></label><div class="control-group"><div class="control-label">${t('对称辅助')}</div><div class="segmented">${[['none','关闭'],['mirror','镜像'],['radial',currentPaper&&currentMode==='mandala'?['六向','八向','十二向'][currentPaper.variant]:'六向']].map(([k,n])=>`<button data-action="symmetry" data-value="${k}" class="${symmetry===k?'active':''}">${t(n)}</button>`).join('')}</div></div><label class="toggle-row">${t('仅用手写笔绘画')}<input type="checkbox" data-input="pen-only" ${penOnly?'checked':''}></label><div class="tip-box">${eraser?t('整笔擦除：点击一条笔迹即可移除，误删可以撤销。'):shapeAssist?t('画完停留约半秒，线条会吸附为直线或椭圆。'):t('关闭辅助可以保留自然笔迹。双指缩放和移动画布。')}</div><button class="panel-button" data-action="hide-guides">${t('显示 / 隐藏起稿')}</button>`;
 if(activeTool==='elements')html=`<p class="panel-description">${t('点击一件小东西，把它放到纸上。')}</p><div class="control-group"><div class="control-label">${t('来自慢慢画室')}</div><div class="asset-grid">${[['abstract-brush-gradient-transparent','慢慢标记'],['cat-brush-mascot','画笔小猫'],['sleepy-cat','午睡小猫'],['daisy-sprig','雏菊'],['sunlit-landscape','阳光风景']].map(([k,n])=>`<button class="asset-tile" data-action="asset" data-src="${k}" aria-label="${t('加入{n}',{n:t(n)})}"><img src="assets/art/${k}.png" alt="${t(n)}"></button>`).join('')}<button class="asset-tile" data-action="pattern" data-value="tangle" aria-label="${t('加入缠绕纹样')}"><img src="${patternData()}" alt="${t('缠绕纹样')}"></button></div></div><div class="control-group"><div class="control-label">${t('纸片与小形状')}</div><div class="asset-grid">${[['paper','▱'],['circle','●'],['tape','▬'],['star','✦'],['heart','♥']].map(([k,n])=>`<button class="asset-tile" data-action="shape" data-value="${k}" aria-label="${t('添加{n}',{n:t({paper:'纸片',circle:'圆形',tape:'胶带',star:'星星',heart:'爱心'}[k])})}"><span style="color:${k==='heart'?'#f78da7':'#ffb477'}">${n}</span></button>`).join('')}</div></div><div class="tip-box">${t('所有素材都可以独立移动、缩放、旋转，也可以叠在照片上。')}</div>`;
 if(activeTool==='photo')html=`<p class="panel-description">${t('从相册里，挑一张想留下的瞬间。')}</p><button class="upload-zone" data-action="photo-upload">${icon('upload')}<strong>${t('上传照片')}</strong><small>${t('JPG · PNG · WebP，单张不超过 20 MB')}</small></button><div class="control-group"><div class="control-label">${t('选中照片后')}</div><button class="panel-button primary" data-action="cutout" ${obj?.type==='image'?'':'disabled'}>${icon('scissors')} ${t('一键抠图与修整')}</button><button class="panel-button" data-action="restore-image" ${obj?.originalSrc?'':'disabled'}>${t('恢复导入的原图')}</button><button class="panel-button" data-action="flip">${t('水平翻转')}</button></div><div class="tip-box">${t('抠图在此设备运行，照片不会上传。首次使用需要加载模型；复杂边缘可以手动擦除或恢复。')}</div>`;
 if(activeTool==='text'){const textObj=obj?.kind==='text'?obj:null;if(textObj&&typeof textObj.fill==='string'&&textObj.fill.startsWith('#'))brushColor=textObj.fill;html=`<p class="panel-description">${t('一句话，也可以是一件小小的作品。')}</p><button class="panel-button primary" data-action="add-text">${icon('plus')} ${t('添加文字')}</button><div class="control-group"><label class="control-label" for="textContent">${t('文字内容')}</label><textarea id="textContent" data-input="text-content" ${textObj?'':'disabled'} placeholder="${t('先添加或选择一段文字')}">${esc(textObj?.text||'')}</textarea></div><div class="control-group"><label class="control-label" for="fontFamily">${t('字体')}</label><select id="fontFamily" data-input="font-family"><option value="serif" ${textObj?.fontFamily==='serif'?'selected':''}>${t('温柔宋体')}</option><option value="sans-serif" ${textObj?.fontFamily==='sans-serif'?'selected':''}>${t('清爽黑体')}</option><option value="Georgia" ${textObj?.fontFamily==='Georgia'?'selected':''}>${t('Georgia · 英文书页')}</option><option value="cursive" ${textObj?.fontFamily==='cursive'?'selected':''}>${t('手写风格')}</option></select></div><div class="control-group"><label class="control-label">${t('字号')} <small id="fontSizeLabel">${textObj?.fontSize||40}px</small></label><input type="range" min="12" max="100" value="${textObj?.fontSize||40}" data-input="font-size" aria-label="${t('字号')}"></div><div class="control-group"><div class="control-label">${t('文字颜色')}</div>${swatches('text-color')}</div><div class="segmented"><button data-action="text-bold">${t('粗体')}</button><button data-action="text-italic">${t('斜体')}</button><button data-action="text-align" data-value="left">${t('左')}</button><button data-action="text-align" data-value="center">${t('中')}</button><button data-action="text-align" data-value="right">${t('右')}</button></div><div class="control-group"><label class="control-label">${t('行距')}</label><input type="range" min=".9" max="2.2" step=".1" value="${textObj?.lineHeight||1.4}" data-input="line-height" aria-label="${t('行距')}"></div><div class="control-group"><label class="control-label">${t('字距')}</label><input type="range" min="0" max="350" value="${textObj?.charSpacing||0}" data-input="char-spacing" aria-label="${t('字距')}"></div>`;}
 if(activeTool==='background')html=`<p class="panel-description">${t('给今天的创作，选一个舒服的底色。')}</p><div class="control-group"><div class="control-label">${t('纸张颜色')}</div><div class="swatches">${['#fffdf6','#ffe7ed','#fff0cd','#ffe5ce','#eee8ff','#e5f5f5','#ffffff','#493c40'].map(c=>`<button class="swatch" style="background:${c}" data-action="paper-color" data-color="${c}" aria-label="${t('纸张颜色 {color}',{color:c})}"></button>`).join('')}<input type="color" value="${typeof canvas.backgroundColor==='string'?canvas.backgroundColor:'#fffdf6'}" data-input="paper-color" aria-label="${t('自定义纸张颜色')}"></div></div><div class="control-group"><div class="control-label">${t('画布比例')}</div><select data-input="canvas-ratio"><option value="900,700" ${artW===900&&artH===700?'selected':''}>${t('横版 · 9 : 7')}</option><option value="900,900" ${artW===artH?'selected':''}>${t('方形 · 1 : 1')}</option><option value="700,900" ${artW===700?'selected':''}>${t('竖版 · 7 : 9')}</option><option value="675,1200" ${artW===675?'selected':''}>${t('手机壁纸 · 9 : 16')}</option></select></div><button class="panel-button" data-action="landscape-bg">${icon('image')} ${t('加入阳光风景')}</button><div class="tip-box">${t('改变比例会调整纸张边界，已有素材的位置保持不变；可以撤销。')}</div>`;
 if(activeTool==='ai'){let prompt='';try{prompt=localStorage.getItem('mellow-prompt')||'';}catch{}const aiFeedback=aiState.busy?`<div class="ai-status"><span class="ai-spinner" aria-hidden="true"></span>${t('正在把想法变成画面，大约 10 秒…')}</div>`:aiState.error?`<div class="connection-note"><strong>${t('这次没画成')}</strong>${esc(aiState.error)}</div>`:aiState.image?`<div class="control-group"><div class="control-label">${t('刚画好的素材')}</div><button class="asset-tile ai-result" data-action="ai-add" aria-label="${t('把这张素材放入画布')}"><img src="${aiState.image}" alt="${t('生成的素材')}"></button><small class="ai-hint">${t('点一下就能放进画布；白底可以用「抠图」去掉。')}</small></div>`:`<div class="tip-box">${t('写一句想要的画面，小助手会把它画成一张能直接放进作品的素材。')}</div>`;html=`<p class="panel-description">${t('先收集一个想法，再慢慢把它画出来。')}</p><div class="control-label">${t('我的风格')}</div><div class="styles-grid">${styles.map((s,i)=>`<button class="style-chip ${i===selectedStyle?'active':''}" data-action="style" data-value="${i}"><i style="background:linear-gradient(90deg,${s.colors[0]} 33%,${s.colors[1]} 33%,${s.colors[1]} 67%,${s.colors[2]} 67%)"></i>${t(s.name)}</button>`).join('')}</div><div class="control-group"><label class="control-label" for="aiPrompt">${t('想要一个怎样的素材？')}</label><textarea id="aiPrompt" placeholder="${t('例如：一只抱着茶杯的小猫，柔和水彩风…')}" data-input="ai-prompt">${esc(prompt)}</textarea></div><div class="control-group"><div class="control-label">${t('自定义风格色')}</div><div class="swatches">${styles[selectedStyle].colors.map((c,i)=>`<input type="color" value="${c}" data-input="style-color" data-index="${i}" aria-label="${t('风格颜色 {n}',{n:i+1})}">`).join('')}</div></div><button class="panel-button" data-action="apply-style">${icon('palette')} ${t('使用这组纸张与画笔色')}</button><button class="panel-button primary" data-action="ai-generate" ${aiState.busy?'disabled':''}>${icon('sparkle')} ${aiState.image?t('再画一张'):t('生成素材')}</button>${aiFeedback}<button class="panel-button" data-action="tool-elements">${t('浏览现有插画 →')}</button>`;}
 $('#panelContent').innerHTML=html;hydrateIcons($('#panelContent'));}
function selectionChanged(){renderLayers();renderProperties();if(['text','photo'].includes(activeTool)&&!loading)renderPanel();}
function renderLayers(){if(!canvas)return;const selected=canvas.getActiveObjects(),objs=[...canvas.getObjects()].reverse();$('#layerCount').textContent=objs.length;$('#layerList').innerHTML=objs.length?objs.map(o=>`<div class="layer-row ${selected.includes(o)?'selected':''} ${o.locked?'locked':''}" data-layer-id="${o.id}" draggable="true"><span class="thumb">${o.type==='image'?`<img src="${o.getSrc()}" alt="">`:o.kind==='text'?'文':o.kind==='stroke'?'〰':o.kind==='guide'?'◌':'▱'}</span><span class="layer-name">${esc(o.name||t('元素'))}</span><button class="icon-button" data-action="layer-visible" data-id="${o.id}" aria-label="${o.visible?t('隐藏图层'):t('显示图层')}">${icon(o.visible?'eye':'eyeoff')}</button><button class="icon-button" data-action="layer-lock" data-id="${o.id}" aria-label="${o.locked?t('解锁图层'):t('锁定图层')}">${icon(o.locked?'lock':'unlock')}</button></div>`).join(''):'<p class="panel-description">'+t('一张空白纸，等你留下第一笔。')+'</p>';renderProperties();}
function renderProperties(){if(!canvas)return;const o=canvas.getActiveObject();$('#selectionProperties').innerHTML=o?`<label class="control-label" for="layerName">${t('选中的元素')}</label><input id="layerName" type="text" data-input="layer-name" value="${esc(o.name||t('元素'))}" maxlength="40"><div class="control-group"><label class="control-label">${t('不透明度')}</label><input type="range" min=".05" max="1" step=".05" value="${o.opacity??1}" data-input="object-opacity" aria-label="${t('图层不透明度')}"></div>${o.kind==='shape'?`<label class="control-label">${t('形状颜色')}<input type="color" data-input="object-color" value="${typeof o.fill==='string'&&o.fill.startsWith('#')?o.fill:'#b8c2a3'}" aria-label="${t('形状颜色')}"></label>`:''}<div class="property-actions"><button data-action="duplicate">${t('复制')}</button><button data-action="flip">${t('翻转')}</button>${o.kind==='text'?'<button data-action="tool-text">'+t('编辑文字')+'</button>':''}${o.type==='image'?'<button data-action="cutout">'+t('抠图 / 修整')+'</button>':''}</div>`:'<p class="panel-hint">'+t('选中一个元素，调整它的样子。')+'</p>';}
function selectedRequired(){const o=canvas.getActiveObject();if(!o)toast(t('先选中一个元素吧。'));return o;}
function applyToSelected(fn){const o=selectedRequired();if(!o)return;fn(o);o.setCoords();canvas.requestRenderAll();record();}
function renderPracticeBanner(){const e=exercises.find(e=>e.id===practiceId);$('#practiceBanner').hidden=!e;if(e){$('#practiceCounter').textContent=`${e.tag} · ${practiceStep+1} / ${e.steps.length}`;$('#practicePrompt').textContent=e.steps[practiceStep];$('[data-action="practice-next"]').textContent=practiceStep===e.steps.length-1?t('留在这里 ✓'):t('下一步 →');}requestAnimationFrame(fitCanvas);}
function renderExercises(){$('#practiceGrid').innerHTML=exercises.map(e=>`<article class="practice-card"><div class="practice-art" style="--practice-color:${e.bg}">${e.kind==='image'?'<img src="assets/art/sunlit-landscape.png" alt="'+t('阳光拼贴')+'">':`<canvas width="300" height="230" data-practice-art="${e.kind}" data-color="${e.color}" aria-label="${t('{name}示意',{name:e.tag})}"></canvas>`}</div><div class="practice-details"><span class="overline">${e.tag} · ${e.duration}</span><h2>${e.title}</h2><p>${e.description}</p><div class="button-row"><span>${t('随时暂停，自由继续')}</span><button class="secondary" data-action="exercise" data-value="${e.id}">${t('试试这个练习 ↗')}</button></div></div></article>`).join('');$$('[data-practice-art]').forEach(c=>paintPattern(c,c.dataset.practiceArt,c.dataset.color));}
async function renderGallery(){
  // 注入双标签（只做一次）
  galleryCloud.injectGalleryTabs();
  // 如果当前在云端标签，让 gallery-cloud.js 接管
  if (galleryCloud.getCurrentTab() === 'cloud' && auth.isAuthenticated) {
    await galleryCloud.renderGalleryTab();
    return;
  }
  // 否则按本地逻辑渲染
  await renderLocalGallery();
}

// 心情日志：左右双栏 -- 左栏作品卡片（时间倒序），右栏选中作品的情绪数据 + 情绪趋势折线图
const JOURNAL_MODE_LABELS={collage:'拼贴',mandala:'曼陀罗',tangle:'缠绕画',photo:'照片'};
const JOURNAL_DIM_COLORS={pre:'#a98bd0',post:'#8fb89a'}; // 前测淡紫 / 后测鼠尾草绿，仅区分两次测量，不评价好坏
let journalState=null;
function journalModeLabel(mode){return t(JOURNAL_MODE_LABELS[mode]||mode||'创作');}
// ---- 周筛选：以周一为一周起点（本地时区），key = 周一日期 yyyy-mm-dd ----
function journalWeekStart(ts){const d=new Date(ts);d.setHours(0,0,0,0);const day=d.getDay();const diff=day===0?6:day-1;d.setDate(d.getDate()-diff);return d;}
function journalWeekKey(ts){if(!ts)return '';return journalWeekStart(ts).toISOString().slice(0,10);}
function journalWeekLabel(key){if(!key)return t('全部记录');const mon=new Date(key+'T00:00:00');const sun=new Date(mon);sun.setDate(mon.getDate()+6);const f=d=>t('{m}月{d}日',{m:d.getMonth()+1,d:d.getDate()});return `${f(mon)}–${f(sun)}`;}
function buildJournalArtworks(projects,sessions){
  const out=[];
  projects.forEach(p=>{
    const session=sessions.find(s=>s.projectId===p.id)||(p.sessionId?sessions.find(s=>s.sessionId===p.sessionId):null);
    const ns=session?normalizeSession(session,p):null;
    const pages=Array.isArray(p.pages)&&p.pages.length?p.pages:[{mood:null,note:'',updated:p.updated}];
    const latest=[...pages].sort((a,b)=>(Number(b?.updated)||0)-(Number(a?.updated)||0))[0]||{};
    const mood=handbook.moodOf(latest?.mood?.key)||null;
    const latestNote=String(latest?.note||'').trim();
    const refs=ns?.posttest?.reflections||{},preNotes=ns?.pretest?.notes||{};
    const summary=String(refs.experience||'').trim()||String(refs.finalWork||'').trim()||String(preNotes.intention||'').trim()||latestNote||t('这一刻没有写字，只留下了画面。');
    const times=[Number(p.updated)||0,Number(ns?.updatedAt)||0,Number(latest?.updated)||0,Number(ns?.posttest?.completedAt)||0,Number(ns?.pretest?.completedAt)||0];
    const time=times.length?Math.max(...times):0;
    const hasAssessment=!!(ns?.pretest?.responses?.length||ns?.posttest?.responses?.length);
    out.push({project:p,session:ns,time,mood,summary,latestNote,hasAssessment,modeLabel:journalModeLabel(p.mode),weekKey:journalWeekKey(time)});
  });
  out.sort((a,b)=>(b.time-a.time)||String(a.project.id).localeCompare(String(b.project.id)));
  return out;
}
// 给每件作品分配全局创作序号（按时间正序：第1次、第2次…），筛选后仍保留原序号
function assignJournalSeq(artworks){
  const asc=[...artworks].sort((a,b)=>(a.time-b.time)||String(a.project.id).localeCompare(String(b.project.id)));
  asc.forEach((a,i)=>{a.seq=i+1;});
  return asc;
}
function journalWeekOptions(asc){
  const seen=new Map();
  asc.forEach(a=>{if(a.weekKey&&!seen.has(a.weekKey))seen.set(a.weekKey,a.time);});
  return [...seen.entries()].sort((a,b)=>b[1]-a[1]).map(([k])=>({key:k,label:journalWeekLabel(k)}));
}
function journalFiltered(){
  if(!journalState)return{cards:[],points:[]};
  const {artworks,asc,chartWeek}=journalState;
  if(!chartWeek||chartWeek==='all')return{cards:artworks,points:asc};
  return{cards:artworks.filter(a=>a.weekKey===chartWeek),points:asc.filter(a=>a.weekKey===chartWeek)};
}
function renderJournalCards(){
  const list=$('#journalList');if(!list||!journalState)return;
  const cards=journalFiltered().cards,selectedId=journalState.selectedId;
  if(!cards.length){list.innerHTML='<div class="empty-state"><span>☁️</span><h2>'+t('这段时间还没有作品。')+'</h2><p>'+t('完成一次创作后，它会出现在这里。')+'</p><a class="primary" href="#gallery">'+t('去创作 →')+'</a></div>';return;}
  list.innerHTML=cards.map(a=>{
    const p=a.project,sel=p.id===selectedId,mood=a.mood;
    const sum=a.summary.length>64?a.summary.slice(0,64)+'…':a.summary;
    return `<button class="journal-card ${sel?'is-selected':''}" data-action="journal-select" data-id="${p.id}" style="--mood-bg:${mood?mood.color:'#f7f1ea'};--mood-ink:${mood?mood.ink:'#7b6a5f'}"><span class="journal-card-thumb">${p.thumbnail?`<img src="${p.thumbnail}" alt="">`:icon('image')}</span><span class="journal-card-body"><span class="journal-card-title">${esc(p.name||t('未命名作品'))}</span><span class="journal-card-meta">${a.time?new Date(a.time).toLocaleDateString('zh-CN',{month:'short',day:'numeric'}):''} · ${esc(a.modeLabel)}</span><span class="journal-card-summary">${esc(sum)}</span>${mood?`<span class="journal-card-mood">${mood.emoji} ${esc(mood.label)}</span>`:''}</span></button>`;
  }).join('');
}
function renderJournalDetail(){
  const detail=$('#journalDetail');if(!detail||!journalState)return;
  const a=journalState.artworks.find(x=>x.project.id===journalState.selectedId);
  if(!a){detail.innerHTML='<div class="empty-state jd-empty-state"><p>'+t('选择左侧一件作品，查看它的情绪数据。')+'</p></div>';return;}
  const p=a.project,s=a.session,pre=s?.pretest,post=s?.posttest;
  const date=a.time?new Date(a.time).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'}):'';
  const dimRows=DIMENSIONS.map(d=>{
    const pr=pre?.scores?.[d.key],po=post?.scores?.[d.key];
    const preV=pr?.recorded?pr.value:null,postV=po?.recorded?po.value:null;
    const ch=(preV!=null&&postV!=null)?Math.round((postV-preV)*10)/10:null;
    const cell=v=>v==null?'<span class="muted">'+t('未记录')+'</span>':`<strong>${v}</strong>`;
    const chCell=ch==null?'<span class="muted">'+t('未记录')+'</span>':`<span class="jd-change">${ch>0?'+':''}${ch}</span>`;
    return `<tr><td><span class="jd-dim">${esc(t(d.label))}</span><small>${esc(d.en)}</small></td><td>${cell(preV)}</td><td>${cell(postV)}</td><td>${chCell}</td></tr>`;
  }).join('');
  const noteRow=(label,val)=>{const text=String(val||'').trim();return `<p class="jd-note ${text?'':'muted'}"><strong>${label}</strong>${text?esc(text):t('未记录')}</p>`;};
  const preNotes=pre?.notes||{},refs=post?.reflections||{};
  detail.innerHTML=`<div class="jd-section jd-assessment"><div class="jd-head"><h3>${t('情绪测评结果')}</h3><button class="secondary jd-open" data-action="open-project" data-id="${p.id}">${t('打开这件作品 →')}</button></div><p class="jd-sub">${esc(p.name||t('未命名作品'))} · ${date} · ${esc(a.modeLabel)}</p><div class="jd-table-wrap"><table class="jd-table"><thead><tr><th>${t('维度')}</th><th>${t('前测')}</th><th>${t('后测')}</th><th>${t('变化')}</th></tr></thead><tbody>${dimRows}</tbody></table></div>${!a.hasAssessment?'<p class="jd-empty muted">'+t('这件作品没有情绪测评记录，相关数据标记为“未记录”。')+'</p>':''}</div><div class="jd-section jd-words"><h3>${t('创作前后的话')}</h3><div class="jd-words-grid"><div class="jd-words-col"><h4>${t('创作前')}</h4>${noteRow(t('最初想创作'),preNotes.intention)}${noteRow(t('最初的创作思路'),preNotes.ideas)}${noteRow(t('当时的创作情境'),preNotes.context)}</div><div class="jd-words-col"><h4>${t('创作后')}</h4>${noteRow(t('今天最终创作了什么'),refs.finalWork)}${noteRow(t('创作过程中的感受和体验'),refs.experience)}${noteRow(t('与最初意图是否一致及原因'),refs.alignment)}${a.latestNote?noteRow(t('手账页面笔记'),a.latestNote):''}</div></div></div><div class="jd-section jd-chart"><h3>${t('个人长期情绪变化')}</h3><div id="journalChart"></div></div>`;
  renderJournalChart();
}
// ---- SVG 折线图：横轴=创作次数（第N次，正序），纵轴=0–5 维度得分，缺失为断点不补零 ----
function buildChartSvg(points,dim,highlightId){
  const W=640,H=280,ML=42,MR=18,MT=18,MB=40;
  const plotW=W-ML-MR,plotH=H-MT-MB,n=points.length;
  const yOf=v=>MT+(1-v/5)*plotH;
  const xOf=i=>ML+(i+0.5)*(plotW/Math.max(n,1));
  let grid='';
  for(let v=0;v<=5;v++){const y=yOf(v);grid+=`<line x1="${ML}" y1="${y}" x2="${W-MR}" y2="${y}" class="jd-grid"/>`;grid+=`<text x="${ML-8}" y="${y+3}" text-anchor="end" class="jd-axis">${v}</text>`;}
  let xlabels='';
  const skip=n>10?2:1;
  points.forEach((pt,i)=>{if(i%skip===0){xlabels+=`<text x="${xOf(i)}" y="${H-MB+18}" text-anchor="middle" class="jd-axis">${t('第{n}次',{n:pt.seq})}</text>`;}});
  let hline='';
  const hi=points.findIndex(p=>p.project.id===highlightId);
  if(hi>=0){const x=xOf(hi);hline=`<line x1="${x}" y1="${MT}" x2="${x}" y2="${MT+plotH}" class="jd-hi-line"/>`;}
  const mkPath=key=>{
    const coords=[];
    points.forEach((pt,i)=>{const sc=pt.session?.[key]?.scores?.[dim.key];const val=sc?.recorded?sc.value:null;if(val!=null)coords.push([xOf(i),yOf(val),i]);});
    let d='';
    for(let k=0;k<coords.length;k++){
      const [x,y]=coords[k];
      const contiguous=k>0&&coords[k][2]-coords[k-1][2]===1;
      d+=(contiguous?'L':'M')+x.toFixed(1)+','+y.toFixed(1);
    }
    return d;
  };
  let dots='';
  points.forEach((pt,i)=>{
    const pre=pt.session?.pretest?.scores?.[dim.key],post=pt.session?.posttest?.scores?.[dim.key];
    const hl=pt.project.id===highlightId;
    if(pre?.recorded)dots+=`<circle cx="${xOf(i)}" cy="${yOf(pre.value)}" r="${hl?6:4}" class="jd-dot jd-dot-pre ${hl?'is-hi':''}" data-point="${pt.project.id}"/>`;
    if(post?.recorded)dots+=`<circle cx="${xOf(i)}" cy="${yOf(post.value)}" r="${hl?6:4}" class="jd-dot jd-dot-post ${hl?'is-hi':''}" data-point="${pt.project.id}"/>`;
  });
  return `<svg class="jd-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('{dim}情绪趋势图',{dim:t(dim.label)})}">${grid}${xlabels}${hline}<path d="${mkPath('pretest')}" class="jd-line jd-line-pre" fill="none"/><path d="${mkPath('posttest')}" class="jd-line jd-line-post" fill="none"/>${dots}</svg>`;
}
function showChartTip(target){
  const id=target.getAttribute('data-point');
  const a=journalState?.artworks?.find(x=>x.project.id===id);
  const tip=$('#journalChartTip'),wrap=$('#journalChart');
  if(!a||!tip||!wrap)return;
  const dim=DIMENSIONS.find(d=>d.key===journalState.chartDim)||DIMENSIONS[1];
  const pre=a.session?.pretest?.scores?.[dim.key],post=a.session?.posttest?.scores?.[dim.key];
  const preV=pre?.recorded?pre.value:null,postV=post?.recorded?post.value:null;
  const ch=(preV!=null&&postV!=null)?Math.round((postV-preV)*10)/10:null;
  const date=a.time?new Date(a.time).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'}):'';
  tip.innerHTML=`<strong>${esc(a.project.name||t('未命名作品'))}</strong><span>${date} · ${esc(a.modeLabel)} · ${t('第{n}次创作',{n:a.seq})}</span><span>${esc(t(dim.label))} ${t('前测：')}${preV==null?t('未记录'):preV}　${t('后测：')}${postV==null?t('未记录'):postV}</span><span>${t('变化：')}${ch==null?t('未记录'):(ch>0?'+':'')+ch}</span>`;
  tip.hidden=false;
  const stage=wrap.querySelector('.jd-chart-stage')||wrap;
  const r=target.getBoundingClientRect(),sr=stage.getBoundingClientRect();
  let left=r.left-sr.left+r.width/2;
  left=Math.max(72,Math.min(left,sr.width-72));
  tip.style.left=left+'px';
  tip.style.top=(r.top-sr.top-8)+'px';
}
function renderJournalChart(){
  const wrap=$('#journalChart');if(!wrap||!journalState)return;
  const dim=DIMENSIONS.find(d=>d.key===journalState.chartDim)||DIMENSIONS[1];
  const points=journalFiltered().points;
  const opts=[{key:'all',label:t('全部记录')},...journalWeekOptions(journalState.asc)];
  const curWeek=journalState.chartWeek||'all';
  const dimsHtml=DIMENSIONS.map(d=>`<button type="button" class="jd-dim-btn ${d.key===dim.key?'is-active':''}" data-action="journal-dim" data-value="${d.key}">${esc(t(d.label))}<small>${esc(d.en)}</small></button>`).join('');
  const weekHtml=`<label class="jd-week-label">${t('筛选')}<select id="journalWeekFilter" class="jd-week-select">${opts.map(o=>`<option value="${o.key}"${o.key===curWeek?' selected':''}>${esc(o.label)}</option>`).join('')}</select></label>`;
  const legendHtml=`<div class="jd-chart-legend"><span><i class="jd-leg jd-leg-pre"></i>${t('前测')}</span><span><i class="jd-leg jd-leg-post"></i>${t('后测')}</span><span class="jd-chart-note">${t('缺失测评以断点呈现，不补零')}</span></div>`;
  const chartHtml=points.length?buildChartSvg(points,dim,journalState.selectedId):`<div class="jd-chart-empty">${t('这段时间还没有创作记录。')}</div>`;
  wrap.innerHTML=`<div class="jd-chart-controls"><div class="jd-chart-dims">${dimsHtml}</div>${weekHtml}</div><div class="jd-chart-stage">${chartHtml}<div id="journalChartTip" class="jd-chart-tip" hidden></div></div>${legendHtml}`;
  const svg=wrap.querySelector('.jd-chart-svg');
  if(svg){svg.querySelectorAll('.jd-dot').forEach(c=>{c.addEventListener('mouseenter',()=>showChartTip(c));c.addEventListener('mouseleave',()=>{const t=$('#journalChartTip');if(t)t.hidden=true;});c.addEventListener('click',e=>{e.stopPropagation();const id=c.getAttribute('data-point');if(id)selectJournalArtwork(id);});});}
  const sel=$('#journalWeekFilter');if(sel)sel.onchange=e=>setJournalWeek(e.target.value);
}
function setJournalDim(key){if(!journalState||!DIMENSIONS.some(d=>d.key===key))return;journalState.chartDim=key;renderJournalChart();}
function setJournalWeek(key){if(!journalState)return;journalState.chartWeek=key;const cards=journalFiltered().cards;if(!cards.some(a=>a.project.id===journalState.selectedId))journalState.selectedId=cards[0]?.project.id||null;renderJournalCards();renderJournalDetail();}
function selectJournalArtwork(id){
  if(!journalState||!journalState.artworks.some(a=>a.project.id===id))return;
  journalState.selectedId=id;
  renderJournalCards();
  renderJournalDetail();
}
async function renderJournal(){
  const list=$('#journalList');
  if(!list)return;
  list.setAttribute('aria-busy','true');
  list.innerHTML='<div class="gallery-skeleton" aria-hidden="true"></div>';
  try{
    const [projects,sessions]=await Promise.all([allProjects(),allSessions()]);
    const artworks=buildJournalArtworks(projects,sessions);
    const asc=assignJournalSeq(artworks);
    const prev=journalState||{};
    const valid=prev.selectedId&&artworks.some(a=>a.project.id===prev.selectedId);
    journalState={projects,sessions,artworks,asc,selectedId:valid?prev.selectedId:(artworks[0]?.project.id||null),chartDim:prev.chartDim&&DIMENSIONS.some(d=>d.key===prev.chartDim)?prev.chartDim:'calmness',chartWeek:prev.chartWeek||'all'};
    // 默认筛选若已无对应作品，回退到全部
    if(journalState.chartWeek!=='all'&&!asc.some(a=>a.weekKey===journalState.chartWeek))journalState.chartWeek='all';
    renderJournalCards();
    renderJournalDetail();
  }catch{
    list.innerHTML='<div class="empty-state">'+t('暂时读不到心情记录。你仍然可以继续创作。')+'</div>';
    const d=$('#journalDetail');if(d)d.innerHTML='<div class="empty-state jd-empty-state"><p>'+t('暂时读不到数据。')+'</p></div>';
  }finally{
    list.removeAttribute('aria-busy');
  }
}

// 暴露给 gallery-cloud.js 的本地渲染函数
window.__mellow_renderLocal = async () => { await renderLocalGallery(); };

async function renderLocalGallery(){
$('#galleryGrid').setAttribute('aria-busy','true');
$('#galleryGrid').innerHTML='<div class="gallery-skeleton" aria-hidden="true"></div><div class="gallery-skeleton" aria-hidden="true"></div><span class="sr-only" role="status">'+t('正在读取此设备的作品')+'</span>';
try{const projects=await allProjects();$('#galleryGrid').innerHTML=projects.length?projects.map(p=>{const mood=handbook.moodOf(p.pages?.[0]?.mood?.key);const count=Array.isArray(p.pages)?p.pages.length:1;return `<article class="gallery-card"><button class="gallery-cover" data-action="open-project" data-id="${p.id}" aria-label="${t('继续编辑 {name}',{name:esc(p.name)})}">${p.thumbnail?`<img src="${p.thumbnail}" alt="${esc(p.name)}">`:icon('image')}</button><div class="gallery-info"><div><h3>${esc(p.name)}</h3><div class="card-meta">${mood?`<span class="card-mood" style="background:${mood.color};color:${mood.ink}">${mood.emoji} ${esc(mood.label)}</span>`:''}<small>${new Date(p.updated).toLocaleDateString('zh-CN')} · ${t('{n} 页',{n:count})}</small></div>${String(p.pages?.[0]?.note||'').trim()?`<p class="card-note">${esc(String(p.pages[0].note).trim().slice(0,42))}</p>`:''}</div><div class="button-row"><button class="book-open-btn" data-action="open-book" data-id="${p.id}" title="${t('翻书预览')}">${t('📖 翻书')}</button><button class="icon-button danger" data-action="delete-project" data-id="${p.id}" aria-label="${t('删除作品 {name}',{name:esc(p.name)})}">${icon('trash')}</button></div></div></article>`;}).join(''):`<div class="empty-state"><span>✳</span><h2>${t('第一张美好，还在等你。')}</h2><p>${t('随便放进一张照片，或画一条线。这样就开始了。')}</p><button class="primary" data-action="new" data-mode="collage">${t('开始我的创作 →')}</button></div>`;}catch{$('#galleryGrid').innerHTML='<div class="empty-state">'+t('此浏览器暂时不能使用本地作品库。你仍然可以创作并导出工程备份。')+'</div>';}finally{$('#galleryGrid').removeAttribute('aria-busy');}}
function safeDownload(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
let exportFormat='png';function exportDialog(){exportFormat='png';modal(`<h2>${t('把这份美好，留下来。')}</h2><p>${t('图片方便分享，工程文件可以再次打开编辑。')}</p><div class="export-options">${[['png','PNG','清晰图片'],['jpeg','JPG','轻便分享'],['project','工程','可继续编辑']].map(([k,n,s])=>`<button class="export-option ${k==='png'?'active':''}" data-action="export-format" data-value="${k}"><strong>${t(n)}</strong><span>${t(s)}</span></button>`).join('')}</div><div id="exportImageSettings"><label for="exportSize">${t('导出尺寸')}</label><select id="exportSize"><option value="1600">${t('长边 1600 像素')}</option><option value="2400">${t('长边 2400 像素')}</option><option value="900">${t('长边 900 像素')}</option></select><label class="toggle-row">${t('透明背景（PNG）')}<input type="checkbox" id="exportTransparent"></label></div><div class="button-row"><button class="secondary" data-action="modal-close">${t('再画一会儿')}</button><button class="primary" data-action="export-confirm">${icon('download')} ${t('保存到设备')}</button></div>`);}
async function performExport(){try{await saveProject();const name=($('#projectName').value||t('慢慢画室')).replace(/[<>:"/\\|?*]/g,'_');if(exportFormat==='project'){safeDownload(new Blob([JSON.stringify(documentData())],{type:'application/json'}),name+'.mellow');}else{const bg=canvas.backgroundColor,vt=canvas.viewportTransform.slice(),cw=canvas.width,ch=canvas.height;canvas.discardActiveObject();const target=Number($('#exportSize').value),mult=target/Math.max(artW,artH);try{canvas.setDimensions({width:artW,height:artH});canvas.setViewportTransform([1,0,0,1,0,0]);if(exportFormat==='png'&&$('#exportTransparent').checked)canvas.backgroundColor='transparent';canvas.renderAll();const url=canvas.toDataURL({filter:o=>!currentPaper||!o.guide,format:exportFormat,quality:.94,multiplier:mult});safeDownload(await(await fetch(url)).blob(),name+(exportFormat==='jpeg'?'.jpg':'.png'));}finally{canvas.backgroundColor=bg;canvas.setDimensions({width:cw,height:ch});canvas.setViewportTransform(vt);fitCanvas();}}closeModal();toast(t('已开始下载。你的作品也保存在此设备。'));}catch(e){toast(t('导出未完成，请尝试较小的尺寸或工程文件。'));}}
function normalizeStoredProject(p){if(!p)return p;if(!Array.isArray(p.pages)&&p.meta&&Array.isArray(p.meta.pages))return {...p,pages:p.meta.pages,book:p.meta.book||p.book,pageIndex:p.meta.pageIndex||0,width:p.width||(p.meta.width)||900,height:p.height||(p.meta.height)||700,mode:p.mode||p.meta.mode||'collage'};return p;}
async function importProject(file){if(!file)return;if(file.size>35*1024*1024)return toast(t('工程文件较大，请使用 35 MB 以内的文件。'));try{const d=JSON.parse(await file.text());if(d.schema!=='mellow-studio'||![1,2].includes(d.version)||!Array.isArray(d.scene?.objects)||!Number.isFinite(d.width)||!Number.isFinite(d.height)||d.width<100||d.width>2400||d.height<100||d.height>2400)throw Error();let count=0;const allowed=['Rect','Circle','Ellipse','Path','Line','Polygon','Textbox','Text','IText','Image','Group','Triangle'];function validate(items){for(const o of items){if(++count>3000||!allowed.some(t=>t.toLowerCase()===String(o.type).toLowerCase()))throw Error();if(o.src&&!/^data:image\/(png|jpeg|webp);base64,/.test(o.src))throw Error();if(o.originalSrc&&!/^data:image\/(png|jpeg|webp);base64,/.test(o.originalSrc))throw Error();if(o.objects)validate(o.objects);}}validate(d.scene.objects);d.id=id();await enterEditor(d.mode||'collage',d);toast(t('工程已打开，可以继续编辑。'));}catch{toast(t('无法打开这个工程。请选择慢慢画室导出的 .mellow 文件。'));}}
async function uploadPhotos(files){if(!files.length)return;for(const file of [...files].slice(0,8)){if(file.size>20*1024*1024){toast(t('单张照片请控制在 20 MB 以内。'));continue;}if(!['image/jpeg','image/png','image/webp'].includes(file.type)){toast(t('这张照片格式暂不支持，请转为 JPG、PNG 或 WebP。'));continue;}try{const url=URL.createObjectURL(file);let data;try{data=await imageData(url);}finally{URL.revokeObjectURL(url);}await addImage(data,file.name.replace(/\.[^.]+$/,''));}catch{toast(t('这张照片未能读取，请换一张试试。'));}}selectTool('photo');}
async function openCutout(){const obj=canvas.getActiveObject();if(obj?.type!=='image')return toast(t('先选中一张照片，再使用抠图。'));const epoch=modalEpoch+1;modal(`<h2>${t('留下喜欢的部分。')}</h2><p>${t('自动识别前景，也可以手动擦除或恢复。照片始终留在此设备。')}</p><div class="cutout-stage"><canvas id="cutoutCanvas"></canvas></div><div class="cutout-status" id="cutoutStatus">${t('点击自动抠图，或直接开始手动修整。')}</div><div class="cutout-tools"><button class="secondary" data-action="cutout-run">${icon('scissors')} ${t('自动抠图')}</button><div class="segmented"><button class="active" data-action="cutout-brush" data-value="erase">${t('擦除')}</button><button data-action="cutout-brush" data-value="restore">${t('恢复')}</button></div><input type="range" min="8" max="120" value="35" id="repairSize" aria-label="${t('修整笔刷大小')}"></div><small>${t('轻量前景模型 · 复杂边缘可修整 · 原图可恢复')}</small><div class="button-row"><button class="secondary" data-action="modal-close">${t('取消')}</button><button class="primary" data-action="cutout-apply">${t('应用到画布')}</button></div>`,'cutout-modal');const original=await imageLoaded(obj.originalSrc||obj.getSrc()),current=await imageLoaded(obj.getSrc());if(epoch!==modalEpoch)return;const c=$('#cutoutCanvas');c.width=current.naturalWidth;c.height=current.naturalHeight;c.getContext('2d').drawImage(current,0,0);cutoutState={obj,original,c,mode:'erase',epoch,busy:false};let down=false;const draw=e=>{if(!down||cutoutState?.busy)return;const r=c.getBoundingClientRect(),x=(e.clientX-r.left)*c.width/r.width,y=(e.clientY-r.top)*c.height/r.height,size=Number($('#repairSize').value)*c.width/r.width/2,ctx=c.getContext('2d');ctx.save();ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);ctx.clip();if(cutoutState.mode==='erase')ctx.clearRect(0,0,c.width,c.height);else ctx.drawImage(original,0,0,c.width,c.height);ctx.restore();};c.addEventListener('pointerdown',e=>{down=true;c.setPointerCapture(e.pointerId);draw(e);});c.addEventListener('pointermove',draw);c.addEventListener('pointerup',()=>down=false);c.addEventListener('pointercancel',()=>down=false);}
async function runCutout(){const s=cutoutState;if(!s||s.busy)return;s.busy=true;$('[data-action="cutout-run"]').disabled=true;$('[data-action="cutout-apply"]').disabled=true;$('#cutoutStatus').innerHTML='<div class="progress-track"></div>'+t('正在准备模型…');try{const out=await removeBackground(s.original,msg=>{if(s.epoch===modalEpoch)$('#cutoutStatus').innerHTML=`<div class="progress-track"></div>${esc(msg)}`;});if(s.epoch!==modalEpoch)return;const c=s.c;c.getContext('2d').clearRect(0,0,c.width,c.height);c.getContext('2d').drawImage(out,0,0,c.width,c.height);$('#cutoutStatus').textContent=t('抠图完成。检查边缘，也可以继续擦除或恢复。');}catch(e){if(s.epoch===modalEpoch)$('#cutoutStatus').textContent=e.message;}finally{if(s.epoch===modalEpoch){s.busy=false;$('[data-action="cutout-run"]').disabled=false;$('[data-action="cutout-apply"]').disabled=false;}}}
async function applyCutout(){const s=cutoutState;if(!s||s.busy||!canvas.getObjects().includes(s.obj))return;const data=s.c.toDataURL();await s.obj.setSrc(data);s.obj.setCoords();canvas.requestRenderAll();record();closeModal();toast(t('已应用。随时可以撤销，或恢复导入的原图。'));}
const tracks=[{id:'rain',name:'窗边细雨',sub:'合成雨声',glyph:'☂',color:'#e2e9e0'},{id:'ocean',name:'远处的海',sub:'合成海浪',glyph:'≈',color:'#dfe9e8'},{id:'mellow',name:'午后慢调',sub:'原创柔和旋律',glyph:'♫',color:'#eee7d4'}];const audios=new Map();let soundTimer;
function renderSounds(){$('#soundTracks').innerHTML=tracks.map(track=>`<div class="sound-track ${audios.get(track.id)&&!audios.get(track.id).paused?'playing':''}" data-track-row="${track.id}"><span class="track-cover" style="background:${track.color}">${track.glyph}</span><div><strong>${t(track.name)}</strong><input type="range" min="0" max="1" step=".05" value="${audios.get(track.id)?.volume??.45}" data-input="volume" data-track="${track.id}" aria-label="${t('{name}音量',{name:t(track.name)})}"></div><button class="play-track" data-action="track-play" data-value="${track.id}" aria-label="${t('播放或暂停 {name}',{name:t(track.name)})}">${audios.get(track.id)&&!audios.get(track.id).paused?'Ⅱ':'▷'}</button></div>`).join('');}
async function toggleTrack(name){let a=audios.get(name);if(!a){a=new Audio(`assets/audio/${name}.wav`);a.loop=true;a.volume=Number($(`[data-track="${name}"]`)?.value??.45);audios.set(name,a);a.addEventListener('error',()=>toast(t('声音暂时未能加载，请稍后重试。')));}if(a.paused){try{await a.play();}catch{toast(t('轻点播放按钮，再试一次。'));}}else a.pause();updateSoundState();}
function updateSoundState(){renderSounds();const playing=tracks.filter(track=>audios.get(track.id)&&!audios.get(track.id).paused);$('#soundFabTitle').textContent=playing.length?playing.map(track=>t(track.name)).join(' + '):t('给此刻，一点声音');$('#soundFabSub').textContent=playing.length?t('正在轻轻播放 · 点击调整'):t('雨声 · 海浪 · 柔和旋律');}
function initDesk(){const desk=$('#collageDesk');let saved={};try{saved=JSON.parse(localStorage.getItem('mellow-desk')||'{}');}catch{}$$('[data-desk]').forEach(el=>{const val=saved[el.dataset.desk]||{x:0,y:0};el.dataset.dx=val.x;el.dataset.dy=val.y;el.style.translate=`${val.x}px ${val.y}px`;let start;el.addEventListener('pointerdown',e=>{if(e.button!==0)return;start={x:e.clientX,y:e.clientY,dx:Number(el.dataset.dx),dy:Number(el.dataset.dy)};el.setPointerCapture(e.pointerId);el.style.zIndex=5;});el.addEventListener('pointermove',e=>{if(!start)return;const bound=desk.getBoundingClientRect();const dx=Math.max(-bound.width*.4,Math.min(bound.width*.4,start.dx+e.clientX-start.x)),dy=Math.max(-bound.height*.3,Math.min(bound.height*.3,start.dy+e.clientY-start.y));el.dataset.dx=dx;el.dataset.dy=dy;el.style.translate=`${dx}px ${dy}px`;});const finish=()=>{if(!start)return;start=null;saved[el.dataset.desk]={x:Number(el.dataset.dx),y:Number(el.dataset.dy)};try{localStorage.setItem('mellow-desk',JSON.stringify(saved));}catch{}};el.addEventListener('pointerup',finish);el.addEventListener('pointercancel',finish);el.addEventListener('keydown',e=>{const d={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[e.key];if(d){e.preventDefault();el.dataset.dx=Number(el.dataset.dx)+d[0];el.dataset.dy=Number(el.dataset.dy)+d[1];el.style.translate=`${el.dataset.dx}px ${el.dataset.dy}px`;}});});}
let dragLayer;$('#layerList').addEventListener('dragstart',e=>{dragLayer=e.target.closest('[data-layer-id]')?.dataset.layerId;});$('#layerList').addEventListener('dragover',e=>e.preventDefault());$('#layerList').addEventListener('drop',e=>{e.preventDefault();const targetId=e.target.closest('[data-layer-id]')?.dataset.layerId;if(!targetId||targetId===dragLayer)return;const objects=canvas.getObjects(),from=objects.find(o=>o.id===dragLayer),to=objects.find(o=>o.id===targetId);if(from&&to){canvas.moveObjectTo(from,objects.indexOf(to));record();canvas.requestRenderAll();}});
$('#layerList').addEventListener('click',e=>{if(e.target.closest('button'))return;const row=e.target.closest('[data-layer-id]');if(!row)return;const o=canvas.getObjects().find(o=>o.id===row.dataset.layerId);if(o?.locked)return toast(t('图层已锁定，点击锁图标可以解锁。'));if(o){canvas.setActiveObject(o);canvas.requestRenderAll();renderLayers();}});
document.addEventListener('input',e=>{const el=e.target,k=el.dataset.input;if(!k)return;const o=canvas?.getActiveObject();if(k==='brush-size'){brushSize=Number(el.value);$('#brushSizeLabel').textContent=brushSize+'px';setDrawingState();}if(k==='brush-opacity'){brushOpacity=Number(el.value);setDrawingState();}if(k==='brush-color'){brushColor=el.value;setDrawingState();}if(k==='text-content'&&o?.kind==='text'){o.set('text',el.value);canvas.requestRenderAll();scheduleRecord();}if(k==='font-size'&&o?.kind==='text'){o.set('fontSize',Number(el.value));$('#fontSizeLabel').textContent=el.value+'px';canvas.requestRenderAll();}if(k==='line-height'&&o?.kind==='text'){o.set('lineHeight',Number(el.value));canvas.requestRenderAll();}if(k==='char-spacing'&&o?.kind==='text'){o.set('charSpacing',Number(el.value));canvas.requestRenderAll();}if(k==='text-color'&&o?.kind==='text'){o.set('fill',el.value);canvas.requestRenderAll();}if(k==='object-opacity'&&o){o.set('opacity',Number(el.value));canvas.requestRenderAll();}if(k==='object-color'&&o){o.set('fill',el.value);canvas.requestRenderAll();}if(k==='layer-name'&&o)o.set('name',el.value);if(k==='paper-color'){canvas.backgroundColor=el.value;canvas.requestRenderAll();}if(k==='ai-prompt'){try{localStorage.setItem('mellow-prompt',el.value);}catch{}}if(k==='style-color'){styles[selectedStyle].colors[Number(el.dataset.index)]=el.value;persistStyles();}if(k==='volume'){const a=audios.get(el.dataset.track);if(a)a.volume=Number(el.value);}});
document.addEventListener('change',e=>{const el=e.target,k=el.dataset.input;if(!k)return;const o=canvas?.getActiveObject();if(k==='smooth')smooth=el.checked;if(k==='shape-assist')shapeAssist=el.checked;if(k==='pen-only')penOnly=el.checked;if(['smooth','shape-assist','pen-only'].includes(k))setDrawingState();if(k==='font-family'&&o?.kind==='text'){o.set('fontFamily',el.value);canvas.requestRenderAll();}if(k==='canvas-ratio'){[artW,artH]=el.value.split(',').map(Number);pan={x:0,y:0};userZoom=1;fitCanvas();}if(['text-content','font-family','font-size','line-height','char-spacing','text-color','object-opacity','object-color','layer-name','paper-color','canvas-ratio'].includes(k))record();});
$('#projectName').addEventListener('input',scheduleSave);$('#photoInput').addEventListener('change',e=>{uploadPhotos(e.target.files);e.target.value='';});$('#projectInput').addEventListener('change',e=>{importProject(e.target.files[0]);e.target.value='';});$('#soundTimer').addEventListener('change',e=>{clearTimeout(soundTimer);const min=Number(e.target.value);if(min)soundTimer=setTimeout(()=>{audios.forEach(a=>a.pause());updateSoundState();toast(t('声音已轻轻停下。'));$('#soundTimer').value='0';},min*60000);});
document.addEventListener('click',async e=>{const tool=e.target.closest('[data-tool]');if(tool){selectTool(tool.dataset.tool);return;}const button=e.target.closest('[data-action]');if(!button||button.disabled)return;const a=button.dataset.action,v=button.dataset.value;if(['new','exercise','paper-start','paper-library','mood-checkin','open-project','existing-continue','existing-new','import-project'].includes(a)&&!auth.isAuthenticated){auth.remember('gallery');toast(t('登录后，作品才会留在画室。'));location.hash='login';return;}try{
 if(a==='paper-library'){startMoodCheckin({type:'paper-library',family:v||'曼陀罗'});return;}
 if(a==='paper-group'){showPaperLibrary(v);return;}
 if(a==='paper-detail'){showPaperDetail(Number(v),0);return;}
 if(a==='paper-variant'){showPaperDetail(Number(button.dataset.index),Number(v));return;}
 if(a==='paper-start'){const paper=validPaper({index:Number(button.dataset.index),variant:Number(v)});if(!paper)return;const mode=papers[paper.index].f==='曼陀罗'?'mandala':'tangle';closeModal();if(pendingSession){await enterEditor(mode,null,false,paper);}else{startMoodCheckin({type:'editor',mode,paper});}return;}
 if(a==='new'){startMoodCheckin({type:'editor',mode:button.dataset.mode||'collage'});return;}if(a==='mood-checkin'){startMoodCheckin({type:'editor',mode:button.dataset.mode||'collage'});return;}if(a==='checkin-speech'){toggleCheckinSpeech(button.dataset.target);return;}if(a==='checkin-cancel'){stopCheckinSpeech();const target=pendingCreation?.returnTo||'home';pendingCreation=null;pendingSession=null;await navigate(target);return;}if(a==='posttest-later'){await deferPosttest();return;}if(a==='posttest-skip'){await skipPosttest();return;}if(a==='existing-continue'){await continueExisting();return;}if(a==='existing-new'){startNewFromExisting();return;}if(['home','practice','gallery'].includes(a)){await navigate(a);return;}if(a==='exercise'){startMoodCheckin({type:'editor',mode:v,guided:true});return;}if(a==='open-project'){const p=await getProject(button.dataset.id);if(p)openExistingChoice(p);return;}if(a==='delete-project'){modal(`<h2>${t('移走这张作品？')}</h2><p>${t('这会删除此设备上的作品。想保留可编辑版本，可以先打开它并导出工程文件。')}</p><div class="button-row"><button class="secondary" data-action="modal-close">${t('留下它')}</button><button class="primary" data-action="delete-project-confirm" data-id="${button.dataset.id}">${t('删除作品')}</button></div>`);return;}if(a==='delete-project-confirm'){await removeProject(button.dataset.id);closeModal();await renderGallery();return;}if(a==='import-project'){$('#projectInput').click();return;}if(a==='modal-close'){closeModal();pendingOpen=null;pendingCreation=null;pendingSession=null;return;}if(a==='about'){modal('<h2>'+t('这里，是你的慢慢画室。')+'</h2><p>'+t('把照片、颜色与一些小小的喜欢放在一起。不需要绘画基础，也不需要每次都完成。')+'</p><p>'+t('作品默认保存在此浏览器。导出工程文件可以备份；清理浏览器数据可能移除本地作品。插画、合成音景与旋律为本项目制作。')+'</p><p>'+t('慢慢画室是一件创作与日常放松工具。你可以随时跳过引导，只做自己喜欢的事。')+'</p><div class="button-row"><button class="primary" data-action="modal-close">'+t('慢慢开始')+'</button></div>');return;}if(a==='desk-reset'){$$('[data-desk]').forEach(el=>{el.style.translate='0px 0px';el.dataset.dx=el.dataset.dy=0;el.style.zIndex='';});localStorage.removeItem('mellow-desk');return;}
 if(a==='sound'){$('#soundPanel').hidden=!$('#soundPanel').hidden;renderSounds();return;}if(a==='sound-close'){$('#soundPanel').hidden=true;return;}if(a==='track-play'){await toggleTrack(v);return;}if(a==='sound-stop'){audios.forEach(x=>x.pause());updateSoundState();return;}
 if(a==='close-panel'){$('.editor-layout').classList.remove('panel-open');return;}if(a==='layers'){selectTool('layers');return;}if(a==='focus'){document.body.classList.toggle('focus-mode');$('.editor-layout').classList.remove('panel-open','show-layers');requestAnimationFrame(fitCanvas);return;}if(a==='undo')return await undoRedo(-1);if(a==='redo')return await undoRedo(1);if(a==='zoom-in'){userZoom=Math.min(3,userZoom*1.2);fitCanvas();return;}if(a==='zoom-out'){userZoom=Math.max(.35,userZoom/1.2);fitCanvas();return;}if(a==='fit'){pan={x:0,y:0};userZoom=1;fitCanvas();return;}
 if(a==='photo-upload'){$('#photoInput').click();return;}if(a==='add-text'){addText();selectTool('text');return;}if(a.startsWith('tool-')){selectTool(a.slice(5));return;}if(a==='asset'){await addImage(`assets/art/${button.dataset.src}.png`,{ 'abstract-brush-gradient-transparent':t('慢慢标记'),'cat-brush-mascot':t('画笔小猫'),'sleepy-cat':t('午睡小猫'),'daisy-sprig':t('雏菊'),'sunlit-landscape':t('阳光风景')}[button.dataset.src]);return;}if(a==='pattern'){await addImage(patternData(v),t('缠绕纹样'),{width:260});return;}if(a==='shape'){addShape(v);return;}if(a==='landscape-bg'){const o=await addImage('assets/art/sunlit-landscape.png',t('风景背景'),{left:0,top:0,width:artW});canvas.sendObjectToBack(o);record();return;}if(a==='blank'){modal('<h2>'+t('换一张空白纸？')+'</h2><p>'+t('当前内容会清空，也可以用撤销恢复。')+'</p><div class="button-row"><button class="secondary" data-action="modal-close">'+t('继续这张')+'</button><button class="primary" data-action="blank-confirm">'+t('从空白开始')+'</button></div>');return;}if(a==='blank-confirm'){canvas.clear();canvas.backgroundColor='#fffdf6';record();closeModal();return;}
 if(a==='brush-color'){brushColor=button.dataset.color;setDrawingState();renderPanel();return;}if(a==='brush-preset'){eraser=v==='eraser';if(!eraser){brushPreset=v;brushSize=v==='pencil'?2:v==='soft'?18:4;brushOpacity=v==='pencil'?.65:1;}setDrawingState();renderPanel();return;}if(a==='symmetry'){symmetry=v;renderPanel();return;}if(a==='hide-guides'){canvas.getObjects().filter(o=>o.guide).forEach(o=>o.set('visible',!o.visible));canvas.requestRenderAll();record();return;}
 if(a==='paper-color'){canvas.backgroundColor=button.dataset.color;canvas.requestRenderAll();record();return;}if(a==='style'){selectedStyle=Number(v);persistStyles();renderPanel();return;}if(a==='apply-style'){brushColor=styles[selectedStyle].colors[1];canvas.backgroundColor=styles[selectedStyle].bg;setDrawingState();canvas.requestRenderAll();record();toast(t('已应用纸张底色与画笔色，现有素材保持原样。'));return;}if(a==='ai-generate'){await generateAiArt();return;}if(a==='ai-add'){await addAiToCanvas();return;}
 if(a==='delete'){const objs=canvas.getActiveObjects();if(!objs.length)return toast(t('先选中要移走的元素。'));canvas.discardActiveObject();canvas.remove(...objs);record();return;}if(a==='duplicate'){const o=selectedRequired();if(!o)return;const clone=await o.clone();clone.set({id:id(),left:o.left+22,top:o.top+22,name:t('{name} 副本',{name:o.name||t('元素')})});canvas.add(clone);canvas.setActiveObject(clone);record();return;}if(a==='flip'){applyToSelected(o=>o.set('flipX',!o.flipX));return;}if(['layer-up','layer-down','front','back'].includes(a)){applyToSelected(o=>canvas[{'layer-up':'bringObjectForward','layer-down':'sendObjectBackwards',front:'bringObjectToFront',back:'sendObjectToBack'}[a]](o));return;}if(a==='layer-visible'||a==='layer-lock'){const o=canvas.getObjects().find(x=>x.id===button.dataset.id);if(!o)return;if(a==='layer-visible')o.set('visible',!o.visible);else{o.set({locked:!o.locked,selectable:!!o.locked,evented:!!o.locked});canvas.discardActiveObject();}canvas.requestRenderAll();record();return;}
 if(a==='group'){const objs=canvas.getActiveObjects();if(objs.length<2)return toast(t('按住 Shift 多选至少两个元素，再编组。'));canvas.discardActiveObject();canvas.remove(...objs);const g=metadata(new fabric.Group(objs),t('一组美好'),'group');canvas.add(g);canvas.setActiveObject(g);record();return;}if(a==='ungroup'){const o=selectedRequired();if(o?.type!=='group')return toast(t('先选中一个组合。'));const children=o.removeAll();canvas.remove(o);canvas.add(...children);record();return;}
 if(a==='text-color'){brushColor=button.dataset.color;applyToSelected(o=>{if(o.kind==='text')o.set('fill',brushColor);});renderPanel();return;}if(a==='text-bold'){applyToSelected(o=>{if(o.kind==='text')o.set('fontWeight',o.fontWeight==='bold'?'normal':'bold');});return;}if(a==='text-italic'){applyToSelected(o=>{if(o.kind==='text')o.set('fontStyle',o.fontStyle==='italic'?'normal':'italic');});return;}if(a==='text-align'){applyToSelected(o=>{if(o.kind==='text')o.set('textAlign',v);});return;}
 if(a==='cutout'){await openCutout();return;}if(a==='cutout-run'){await runCutout();return;}if(a==='cutout-brush'){if(cutoutState)cutoutState.mode=v;$$('[data-action="cutout-brush"]').forEach(x=>x.classList.toggle('active',x.dataset.value===v));return;}if(a==='cutout-apply'){await applyCutout();return;}if(a==='restore-image'){const o=selectedRequired();if(o?.originalSrc){await o.setSrc(o.originalSrc);o.setCoords();canvas.requestRenderAll();record();}return;}
 if(a==='practice-next'){const p=exercises.find(x=>x.id===practiceId);if(!p)return;if(practiceStep===p.steps.length-1){practiceId=null;toast(t('已经很好了。可以保存，也可以继续自由创作。'));}else practiceStep++;renderPracticeBanner();return;}if(a==='practice-close'){practiceId=null;renderPracticeBanner();return;}
 if(a==='export'){await requestExportWithPosttest();return;}if(a==='export-format'){exportFormat=v;$$('.export-option').forEach(x=>x.classList.toggle('active',x.dataset.value===v));$('#exportImageSettings').hidden=v==='project';$('#exportTransparent').disabled=v!=='png';return;}if(a==='export-confirm'){await performExport();return;}
 // -------- 电子手账：分页 / 心情 / 翻书 --------
 if(a==='open-book'){location.hash='book/'+button.dataset.id;return;}
 if(a==='book-preview'){await previewBook();return;}
 if(a==='goto-page'){await gotoPage(Number(button.dataset.index));return;}
 if(a==='add-page'){await addPage();return;}
 if(a==='dup-page'){await duplicatePage();return;}
 if(a==='delete-page'){e.stopPropagation();await deletePage(Number(button.dataset.index));return;}
 if(a==='open-mood'){openMoodDialog();return;}
 if(a==='mood-pick'){moodDraft=v;$$('.mood-option').forEach(x=>x.classList.toggle('active',x.dataset.value===v));return;}
 if(a==='mood-clear'){moodDraft='';$$('.mood-option').forEach(x=>x.classList.remove('active'));return;}
 if(a==='mood-save'){saveMoodToPage();return;}
 // -------- 协同房间 action --------
 if(a==='create-collab'){await createCollabRoomFlow();return;}
 if(a==='collab-create-confirm'){await doCreateCollabRoom();return;}
 if(a==='collab-close'){await doCloseCollabRoom();return;}
 if(a==='collab-close-confirm'){await doCloseCollabRoomConfirm();return;}
 if(a==='collab-leave'){await doLeaveCollabRoom();return;}
 if(a==='collab-save-as-local'){await doCollabSaveAsLocal();return;}
 // -------- 云端画廊 action --------
 if(a==='open-cloud-project'){
   try {
     const p = normalizeStoredProject(await cloud.fetchCloudProject(auth, button.dataset.id));
     if (!p) return toast(t('云端作品没找到。'));
     openExistingChoice(p,'cloud');
   } catch (e) { toast(e.message || t('打不开这张云端作品。')); }
   return;
 }
 if(a==='download-cloud'){
   try {
     const p = normalizeStoredProject(await cloud.fetchCloudProject(auth, button.dataset.id));
     if (!p) return toast(t('云端作品没找到。'));
     p.id = id(); p.updated = Date.now();
     await putProject(p);
     toast(t('已下载到本地作品库。'));
     await renderGallery();
   } catch (e) { toast(e.message || t('下载失败。')); }
   return;
 }
 if(a==='delete-cloud-project'){
   modal(`<h2>${t('删除这张云端作品？')}</h2><p>${t('本地副本（如果有的话）不会被删除。')}</p><div class="button-row"><button class="secondary" data-action="modal-close">${t('留下它')}</button><button class="primary" data-action="delete-cloud-confirm" data-id="${esc(button.dataset.id)}">${t('删除云端')}</button></div>`);
   return;
 }
 if(a==='delete-cloud-confirm'){
   try { await cloud.deleteCloudProject(auth, button.dataset.id); toast(t('云端作品已删除。')); closeModal(); await renderGallery(); }
   catch (e) { toast(e.message || t('删除失败。')); }
   return;
 }
 // -------- 保存后同步到云端 --------
 if(a==='sync-to-cloud'){
   try {
     const data = documentData();
     data.thumbnail = canvas.toDataURL({format:'png',multiplier:300/canvas.getWidth()});
     await cloud.upsertProject(auth, data);
     toast(t('已同步到云端作品库。'));
     $('#syncCloudBtn').classList.remove('pending'); $('#syncCloudBtn').classList.add('done');
   } catch (e) { toast(e.message || t('同步失败。')); }
   return;
 }
 if(a==='journal-select'){selectJournalArtwork(button.dataset.id);return;}
 if(a==='journal-dim'){setJournalDim(v);return;}
 }catch(e){console.error('Mellow action failed:',a,e);toast(t('这一步没有完成，已有作品还在。请再试一次。'));}});
document.addEventListener('keydown',e=>{if($('#editor').hidden||$('#modal').open||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)||canvas?.getActiveObject()?.isEditing)return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undoRedo(e.shiftKey?1:-1);}if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();$('[data-action="delete"]').click();}if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveProject().then(()=>toast(t('作品已保存在此设备。')));}});
$('#canvasArea').addEventListener('dragover',e=>e.preventDefault());$('#canvasArea').addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer.files.length)uploadPhotos(e.dataTransfer.files);});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&dirty)saveProject();if(document.hidden)gestureStudio.stop();});
document.addEventListener('click',e=>{if(e.target.closest('[data-gesture-dock-close]'))gestureStudio.stop();});
window.addEventListener('beforeunload',e=>{if(dirty){saveProject();e.preventDefault();e.returnValue='';}});
document.addEventListener('mellow:auth-required',()=>toast(t('登录后，才能继续。')));
// 统一 toast 事件（cloud.js / friends.js / collab.js 都通过 dispatchEvent 发 toast）
document.addEventListener('mellow:toast', e => toast(e.detail || ''));
// 协同房间被房主关闭
document.addEventListener('mellow:collab-closed', async () => {
  collabSession = null; collabRoomId = null; collabIsOwner = false;
  document.body.classList.remove('collab-mode');
  $('#collabBar')?.remove();
  toast(t('房主已关闭房间。'));
  location.hash = 'gallery';
});
// 从好友面板点击"开一间协同" → 先创建房间，跳转后让 hashchange 接管
document.addEventListener('mellow:collab-invite', async (e) => {
  const friendId = e.detail?.friendId;
  if (!friendId) return;
  await openCollabWithFriend(friendId);
});
// 登录/登出时刷新好友按钮 + 画廊标签 + 协同入口按钮显示状态
document.addEventListener('mellow:auth', async e => {
  const loggedIn = Boolean(e.detail?.user);
  const friendsBtn = $('#openFriendsBtn');
  const createCollabBtn = $('[data-action="create-collab"]');
  if (friendsBtn) friendsBtn.hidden = !loggedIn;
  if (createCollabBtn) createCollabBtn.hidden = !loggedIn;
  galleryCloud.onAuthChanged();
  // 登出时清理协同状态
  if (!loggedIn) {
    if (collabSession) { collabSession.destroy(); collabSession = null; }
    collabRoomId = null; collabIsOwner = false;
    document.body.classList.remove('collab-mode');
    $('#collabBar')?.remove();
  }
  // 如果 auth 是登出事件且当前在 editor，退出到 home
  if (!loggedIn && !$('#editor').hidden) {
    if (dirty) await saveProject();
    await navigate('home');
  }
  // 如果 auth 是登出事件且当前在 gallery，刷新
  if (!loggedIn && !$('#gallery').hidden) {
    await renderGallery();
  }
});
// 顶栏好友按钮
document.addEventListener('click', e => {
  const btn = e.target.closest('#openFriendsBtn');
  if (!btn) return;
  import('./friends.js').then(m => m.openFriendPanel());
});
// 登录后自动 upsert 一份默认 profile（username 来自 displayName）
document.addEventListener('mellow:auth', async e => {
  const user = e.detail?.user;
  if (user && cloud.isCloudConfigured()) {
    try { await cloud.upsertProfile(auth); } catch {}
  }
});

hydrateIcons();paintPattern($('#heroPattern'),'tangle','#96516b');initDesk();renderSounds();renderCheckinItems();resetCheckinForm();const homeFlow=$('#homeFlowProgress');if(homeFlow)homeFlow.innerHTML=flowProgress(1);
// 登录后显示好友按钮
if (auth.isAuthenticated) {
  const f = $('#openFriendsBtn'); if (f) f.hidden = false;
  const c = $('[data-action="create-collab"]'); if (c) c.hidden = false;
}
const initialPage=location.hash.slice(1);auth.restore().finally(()=>navigate(['home','practice','gallery','checkin','login','register'].includes(initialPage)?initialPage:'home'));
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
// 切换语言后，重绘当前已渲染的动态界面（静态文案由 i18n.js 统一替换）
document.addEventListener('mellow:langchange', () => {
  const editorOpen = Boolean(canvas && $('#editor') && !$('#editor').hidden);
  if (editorOpen) {
    if (activeTool !== 'gesture') renderPanel();
    renderLayers();
    if ($('#practiceBanner')) renderPracticeBanner();
  }
  if ($('#pageStrip')) renderPageStrip();
  if ($('#moodChip')) renderMoodChip();
  if ($('#soundTracks')) { renderSounds(); updateSoundState(); }
  if ($('#galleryGrid')) renderGallery().catch(()=>{});
  if ($('#journalDetail')) renderJournal().catch(()=>{});
  if ($('#practiceGrid')) renderExercises();
});
