import {t} from './i18n.js';
let worker,pending=new Map(),nextId=0;
export async function removeBackground(source,onProgress=()=>{}){
 onProgress(t('正在准备本地抠图模型…'));
 if(!worker){worker=new Worker(new URL('./cutout-worker.js',import.meta.url));worker.onmessage=({data})=>{const p=pending.get(data.id);if(!p)return;if(data.progress){p.progress(data.progress);return;}pending.delete(data.id);if(data.error)p.reject(new Error(data.error));else p.resolve(data);};worker.onerror=()=>{for(const p of pending.values())p.reject(new Error(t('本地模型未能启动，请稍后重试或手动修整。')));pending.clear();worker.terminate();worker=null;};}
 const c=document.createElement('canvas');c.width=c.height=320;const ctx=c.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,320,320);ctx.drawImage(source,0,0,320,320);const pixels=ctx.getImageData(0,0,320,320).data;
 const id=++nextId;const result=await new Promise((resolve,reject)=>{pending.set(id,{resolve,reject,progress:onProgress});worker.postMessage({id,pixels},[pixels.buffer]);});
 const alpha=result.alpha,mask=ctx.createImageData(320,320);for(let i=0;i<alpha.length;i++){mask.data[i*4]=mask.data[i*4+1]=mask.data[i*4+2]=255;mask.data[i*4+3]=alpha[i];}ctx.putImageData(mask,0,0);
 const out=document.createElement('canvas');out.width=source.naturalWidth||source.width;out.height=source.naturalHeight||source.height;const o=out.getContext('2d');o.drawImage(source,0,0,out.width,out.height);o.globalCompositeOperation='destination-in';o.imageSmoothingQuality='high';o.drawImage(c,0,0,out.width,out.height);return out;
}
