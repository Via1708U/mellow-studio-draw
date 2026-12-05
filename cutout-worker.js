importScripts('./assets/ort/ort.min.js');
let sessionPromise;
self.onmessage=async({data:{id,pixels}})=>{try{
 ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=new URL('./assets/ort/',self.location).href;
 if(!sessionPromise){self.postMessage({id,progress:'首次使用正在加载模型，请稍等；照片留在此设备。'});sessionPromise=ort.InferenceSession.create(new URL('./assets/models/u2netp.onnx',self.location).href,{executionProviders:['wasm']}).catch(e=>{sessionPromise=null;throw e;});}
 const session=await sessionPromise;self.postMessage({id,progress:'正在识别前景，完成后可以手动修整…'});
 const n=320,size=n*n;let max=1e-6;for(let i=0;i<pixels.length;i+=4)max=Math.max(max,pixels[i],pixels[i+1],pixels[i+2]);const mean=[.485,.456,.406],std=[.229,.224,.225],input=new Float32Array(size*3);for(let k=0;k<3;k++)for(let i=0;i<size;i++)input[k*size+i]=(pixels[i*4+k]/max-mean[k])/std[k];
 const result=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,3,n,n])});const values=result[session.outputNames[0]].data;let min=Infinity,high=-Infinity;for(let i=0;i<size;i++){min=Math.min(min,values[i]);high=Math.max(high,values[i]);}if(!Number.isFinite(min)||high-min<1e-6)throw new Error('没有识别到清晰的前景，请使用手动修整。');
 const alpha=new Uint8ClampedArray(size);for(let i=0;i<size;i++)alpha[i]=Math.round((values[i]-min)/(high-min)*255);self.postMessage({id,alpha},[alpha.buffer]);
 }catch(e){self.postMessage({id,error:'自动抠图暂时未完成。'+(e.message?.includes('清晰')?e.message:'可以重试，或使用擦除与恢复手动修整。')});}};
