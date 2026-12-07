import {t} from './i18n.js';
export function paintPattern(canvas,kind='tangle',color='#96516b'){
 const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height; c.clearRect(0,0,w,h);c.strokeStyle=color;c.lineWidth=1.35;c.lineCap='round';c.lineJoin='round';
 if(kind==='mandala'){
  c.translate(w/2,h/2);for(let ring=0;ring<3;ring++){let r=22+ring*23;for(let i=0;i<12;i++){c.save();c.rotate(i*Math.PI/6);c.beginPath();c.moveTo(0,r-13);c.bezierCurveTo(-18,r,-17,r+37,0,r+43);c.bezierCurveTo(17,r+37,18,r,0,r-13);c.stroke();c.restore();}}c.beginPath();c.arc(0,0,9,0,Math.PI*2);c.stroke();c.setTransform(1,0,0,1,0,0);return;
 }
 if(kind==='waves'){
  for(let y=15;y<h;y+=12){c.beginPath();c.moveTo(8,y);for(let x=8;x<w-8;x+=2)c.lineTo(x,y+Math.sin(x/23+y/45)*13);c.stroke()}return;
 }
 const cell=36;for(let y=-12;y<h+cell;y+=cell){for(let x=-12;x<w+cell;x+=cell){c.save();c.translate(x,y);if((Math.round(x/cell)+Math.round(y/cell))%2===0)c.rotate(Math.PI/2);for(let j=1;j<=5;j++){c.beginPath();c.arc(0,0,j*7,0,Math.PI/2);c.stroke();}c.restore();}}
}
export function patternData(kind='tangle',color='#96516b',size=360){const c=document.createElement('canvas');c.width=c.height=size;paintPattern(c,kind,color);return c.toDataURL();}
export const exercises=[
 {id:'tangle',get title(){return t('一笔一画，慢慢生长')},get tag(){return t('缠绕纹样')},get duration(){return t('约 5 分钟')},get description(){return t('把复杂留给重复，把此刻留给自己。')},kind:'tangle',color:'#96516b',bg:'#ffe8ee',get steps(){return ['选一支笔，先在纸上画一条分区线。','在一个小角落里，重复画几条弧线。','让线条靠近一点，或留一点呼吸的空白。','换一种小图案，填进另一块区域。','停下来看看。给它一个名字，或者就留在这里。'].map(s=>t(s))}},
 {id:'mandala',get title(){return t('在圆里，找到自己的节奏')},get tag(){return t('对称曼陀罗')},get duration(){return t('约 8 分钟')},get description(){return t('简单的一笔，也会绽放成一朵花。')},kind:'mandala',color:'#b66f32',bg:'#fff0cd',get steps(){return ['从中心附近开始，画一片小花瓣。','径向对称已经打开，试着再画一笔。','换一种颜色，让图案慢慢向外生长。','可以留白，也可以添几个小小的圆点。','这就是此刻的你画出的花。保存下来吧。'].map(s=>t(s))}},
 {id:'collage',get title(){return t('收集今天的小确幸')},get tag(){return t('主题拼贴')},get duration(){return t('约 10 分钟')},get description(){return t('一张照片、一片叶子、一件想留下的小事。')},kind:'image',bg:'#ffe5ce',get steps(){return ['放进一张你喜欢的照片，或从素材里挑一个小东西。','把它放在让你舒服的位置。','加一块纸片，试着调整前后层次。','写下一句话，只给自己看。','如果愿意，在边缘画几笔。然后把这份美好留下。'].map(s=>t(s))}},
 {id:'waves',get title(){return t('让一条线，轻轻散步')},get tag(){return t('自由线条')},get duration(){return t('约 3 分钟')},get description(){return t('不用想下一笔，只跟着手的节奏走。')},kind:'waves',color:'#c7657d',bg:'#ffedf0',get steps(){return ['选一个现在喜欢的颜色。','从纸的一边开始，画一条不着急的线。','沿着它再画一条，留一点距离。','如果想换方向，就换个方向。','画到这里就很好。也可以继续散步。'].map(s=>t(s))}}
];
