// Real local Chromium A/B rendering profiler. Run from repo root after npm run build.
// Usage: node content/3dPortfolio/Tools/profile-city-render.mjs [base|palette|mobile|mobile-base|mobile-economy|mobile-economy-no-small|mobile-economy-no-compact|mobile-economy-morph|mobile-economy-current]...
// Uses the existing Windows isolated-browser owner, loopback-only HTTP server,
// an isolated profile and no access to the user's normal browser.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
const require=createRequire(import.meta.url);
const {startTestBrowser,stopTestBrowser}=require('./city-browser-runner.cjs');
const out=path.resolve('node_modules/.city-render-profile-'+Date.now());await fs.mkdir(out,{recursive:true});
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'city-browser-profile-'));
const serverCode="const http=require('node:http'),listen=http.Server.prototype.listen;http.Server.prototype.listen=function(p,...args){if(p!==3000)return listen.call(this,p,...args);this.once('listening',()=>console.log('CITY_TEST_PORT:'+this.address().port));return listen.call(this,0,'127.0.0.1',...args)};require('./index.js')";
const server=spawn(process.execPath,['-e',serverCode],{cwd:path.resolve('build'),windowsHide:true,stdio:'pipe'});
let serverLogs='';server.stdout.on('data',d=>serverLogs+=d);server.stderr.on('data',d=>serverLogs+=d);
let child,ws;
const callTimeout=10000;
const cpuRate=Math.max(1,Math.min(12,Number(process.env.CITY_CPU_RATE??4)||4));
try{
  let port;
  for(let i=0;i<60&&!port;i++){port=serverLogs.match(/CITY_TEST_PORT:(\d+)/)?.[1];if(!port)await delay(150);}
  if(!port)throw Error('No isolated local server port '+serverLogs.slice(-1500));
  const url='http://127.0.0.1:'+port+'/content/3dPortfolio/';
  const desktopUA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const mobileUA='Mozilla/5.0 (Linux; Android 11; Pixel 4a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  for(let i=0;i<40;i++){try{const r=await fetch(url,{headers:{'User-Agent':desktopUA}});if(r.ok){console.log('server ready');break;}else console.log('http status',r.status);}catch{}if(i===39)throw Error('Server not ready '+serverLogs.slice(-1500));await delay(250);}
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  child=startTestBrowser(edge,[`--user-data-dir=${profile}`,'--remote-debugging-port=0','--headless=new','--enable-gpu','--use-angle=d3d11','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--disable-sync','--disable-component-update','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--window-size=1280,720','about:blank'],{stdio:['ignore','pipe','pipe'],timeoutMs:180000});
  let browserLogs='';child.stderr.on('data',d=>browserLogs+=d);
  let endpoint;
  for(let i=0;i<50;i++){try{const port=+(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];endpoint=(await(await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl;if(endpoint)break;}catch{}if(i===49)throw Error('browser unavailable '+browserLogs);await delay(150);}
  ws=new WebSocket(endpoint);await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
  let id=0;const callbacks=new Map(),events=new Set();ws.onmessage=e=>{const x=JSON.parse(e.data);if(x.id){const cb=callbacks.get(x.id);if(cb){callbacks.delete(x.id);clearTimeout(cb.timeout);x.error?cb.reject(Error(JSON.stringify(x.error))):cb.resolve(x.result??{});}}else for(const cb of events)cb(x)};
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const n=++id,timeout=setTimeout(()=>{callbacks.delete(n);reject(Error('CDP timeout '+method));},callTimeout);callbacks.set(n,{resolve,reject,timeout});ws.send(JSON.stringify({id:n,method,params,sessionId}));});
  const gpu=await send('SystemInfo.getInfo');console.log('GPU',JSON.stringify({devices:gpu.gpu?.devices,featureStatus:gpu.gpu?.featureStatus,auxAttributes:gpu.gpu?.auxAttributes?.glRenderer}));
  const threeVersion=JSON.parse(await fs.readFile('package.json','utf8')).devDependencies.three;
  const source=`(()=>{
    const state=window.__night={ready:null,scene:null,frames:[],gpuSamples:[],phase:'stationary',rendered:0,error:null};
    const originalRAF=window.requestAnimationFrame.bind(window);let last,previousStats,frameBegin;
    window.requestAnimationFrame=fn=>originalRAF(t=>{
      const begin=performance.now(),before=state.rendered;frameBegin=begin;
      try{fn(t)}finally{
        if(state.ready!==null&&state.rendered!==before&&previousStats){
          const dt=performance.now()-begin;
          if(last!==undefined&&t>last)state.frames.push({...previousStats,time:t,interval:t-last,cpu:dt,phase:state.phase});
          if(state.frames.length>3000)state.frames.shift();
          last=t;
        }
      }
    });
    const ready=()=>{const loading=document.getElementById('city-loading');if(loading?.dataset.state==='ready'&&state.ready===null)state.ready=performance.now();if(loading?.dataset.state==='error')state.error='startup-error';};
    let patched=false;
    const patch=()=>{ready();if(patched||!document.querySelector('script[type=importmap]'))return;patched=true;import('/vendor/three-${threeVersion}/build/three.module.js').then(T=>{const old=T.Object3D.prototype.add;T.Object3D.prototype.add=function(...args){if(this.isScene&&!state.scene){state.scene=this;const original=this.onAfterRender,priorBefore=this.onBeforeRender;let gl,ext,activeQuery,queries=[],frameNo=0,renderBegin;
      this.onBeforeRender=function(renderer){priorBefore.apply(this,arguments);renderBegin=performance.now();if(!gl){gl=renderer.getContext();ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');state.gpuTimer=!!ext;}if(state.ready!==null&&ext&&!activeQuery&&queries.length<4&&frameNo%10===0){activeQuery=gl.createQuery();if(activeQuery)gl.beginQuery(ext.TIME_ELAPSED_EXT,activeQuery);}};
      this.onAfterRender=function(renderer,scene,camera){original.apply(this,arguments);previousStats={calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,width:renderer.domElement.width,height:renderer.domElement.height,preMs:Math.max(0,renderBegin-frameBegin),renderMs:performance.now()-renderBegin};state.cameraPosition=camera.position.toArray();state.rendered++;frameNo++;
       if(activeQuery){gl.endQuery(ext.TIME_ELAPSED_EXT);queries.push(activeQuery);activeQuery=null;}
       if(ext)for(let i=queries.length-1;i>=0;i--){const q=queries[i];if(gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)){if(!gl.getParameter(ext.GPU_DISJOINT_EXT)){state.gpuSamples.push({ms:gl.getQueryParameter(q,gl.QUERY_RESULT)/1000000,time:performance.now(),phase:state.phase});if(state.gpuSamples.length>100)state.gpuSamples.shift();}gl.deleteQuery(q);queries.splice(i,1);}}
      };}return old.apply(this,args);};}).catch(e=>{state.instrumentError=String(e)});};
    const quality=()=>{if(state.ready!==null&&!state.qualityLoad){state.qualityLoad=true;import('/content/3dPortfolio/Public/city-quality.min.mjs').then(m=>state.qualityGetter=m.currentCityGraphics).catch(()=>{});}};setInterval(quality,250);
    new MutationObserver(patch).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-state']});setInterval(patch,50);
    window.__nightSnapshot=()=>({now:performance.now(),ready:state.ready,error:state.error,instrumentError:state.instrumentError,n:state.frames.length,gpuTimer:state.gpuTimer,gpuSamples:state.gpuSamples,frames:state.frames.slice(-600),camera:state.cameraPosition,quality:state.qualityGetter?.(state.scene),mode:document.querySelector('#city-public-quality')?.value,chunk:state.scene?.userData.cityChunkProfile?.(),foliage:state.scene?.userData.cityFoliageProfile?.(),batch:state.scene?.userData.cityBatchProfile?.(),zeroMorph:state.scene?.userData.cityZeroMorphProfile?.(),canvas:[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height]),palette:performance.getEntriesByType('resource').filter(r=>r.name.includes('.palette-v2.glb')).map(r=>({name:r.name.split('/').pop().split('?')[0],bytes:r.transferSize})),shells:performance.getEntriesByType('resource').filter(r=>/\\.shell(?:\\.compact-v[12])?\\.glb(?:\\?|$)/.test(r.name)).map(r=>({name:r.name.split('/').pop().split('?')[0],bytes:r.transferSize,encoded:r.encodedBodySize,decoded:r.decodedBodySize,duration:r.duration})),projects:state.scene?.getObjectByName('projectsGroup')?.children.length,projectOffsets:state.scene?.getObjectByName('projectsGroup')?.children.map(o=>o.children[0]?.position.y??null)});
  })();`;
  const names=process.argv.slice(2);const cases=names.length?names:['base','palette','mobile'];
  for(const name of cases){
    if(!['base','palette','mobile','mobile-base','mobile-economy','mobile-economy-no-small','mobile-economy-no-compact','mobile-economy-morph','mobile-economy-current'].includes(name))throw Error('Unknown profile '+name);
    const mobile=name.startsWith('mobile'),optimized=name==='palette'||name==='mobile'||name.startsWith('mobile-economy');
    const context=(await send('Target.createBrowserContext',{disposeOnDetach:true})).browserContextId;
    const target=(await send('Target.createTarget',{url:'about:blank',browserContextId:context,width:1000,height:700})).targetId;
    const sid=(await send('Target.attachToTarget',{targetId:target,flatten:true})).sessionId;
    const s=(method,params={})=>send(method,params,sid);const errors=[],warnings=[],failed=[];
    const on=x=>{if(x.sessionId!==sid)return;const p=x.params??{};if(x.method==='Runtime.exceptionThrown')errors.push(p.exceptionDetails?.exception?.description??p.exceptionDetails?.text);if(x.method==='Runtime.consoleAPICalled'&&(p.type==='error'||p.type==='warning'))(p.type==='error'?errors:warnings).push(p.args?.map(a=>a.value??a.description).join(' '));if(x.method==='Network.responseReceived'&&p.response.status>=400)failed.push([p.response.status,p.response.url]);};events.add(on);
    try{
      await s('Page.enable');await s('Runtime.enable');await s('Network.enable');
      await s('Emulation.setDeviceMetricsOverride',mobile?{width:390,height:844,deviceScaleFactor:2,mobile:true}:{width:1000,height:700,deviceScaleFactor:1,mobile:false});
      if(mobile){await s('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await s('Emulation.setCPUThrottlingRate',{rate:cpuRate});}
      await s('Emulation.setUserAgentOverride',{userAgent:mobile?mobileUA:desktopUA});
      await s('Page.addScriptToEvaluateOnNewDocument',{source});
      if(name.startsWith('mobile-economy'))await s('Page.addScriptToEvaluateOnNewDocument',{source:"try{localStorage.setItem('city-visitor-quality','economy')}catch{}"});
      await s('Page.navigate',{url:url+'?city-perf-profile=1&noad=1&city-palette-chunks='+(optimized?'1':'0')+'&city-foliage-lod='+(optimized?'1':'0')+'&city-static-group-prune='+(optimized?'1':'0')+'&city-low-actor-visuals='+(optimized?'1':'0')+(name==='mobile-base'?'&stock-light-loop=1':'')+(name.endsWith('-no-small')?'&city-small-batches=0':'')+(name.endsWith('-no-compact')?'&project-compact-shells=0':'')+(name.endsWith('-morph')?'&project-compact-morph=1&project-zero-morph=1':name.endsWith('-current')?'':'&project-compact-morph=0&project-zero-morph=0')});
      let snap, firstShot=false,liftShot=false;const start=Date.now();
      for(let i=0;i<(mobile?95:52);i++){
        await delay(400);const r=await s('Runtime.evaluate',{expression:'window.__nightSnapshot?.()',returnByValue:true}).catch(()=>({}));snap=r.result?.value;
        if(snap?.error)break;
        if(snap?.ready!=null&&!firstShot){firstShot=true;const screenshot=await s('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'-first.png'),Buffer.from(screenshot.data,'base64'));console.log(name,'FIRST',snap.ready);}
        if(firstShot&&!liftShot&&snap.projectOffsets?.some(v=>typeof v==='number'&&v<-0.1&&v>-25)){
          const screenshot=await s('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'-lift.png'),Buffer.from(screenshot.data,'base64'));liftShot=true;
        }
        const offsets=snap?.projectOffsets??[],settled=offsets.length===8&&offsets.every(v=>v!==null&&Math.abs(v)<.01);
        if(snap?.ready!=null&&snap.n>=105&&snap.chunk?.loading?.length===0&&Date.now()-start>=(mobile?22000:11000)&&(!mobile||settled))break;
      }
      const screenshot=await s('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'-settled.png'),Buffer.from(screenshot.data,'base64'));
      const stationary=snap;
      let movement;
      if(mobile&&snap?.ready!=null){
        const baseCamera=snap.camera;
        await s('Runtime.evaluate',{expression:"window.__night.phase='drag';"});
        const touch=(type,x,y)=>s('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
        await touch('touchStart',170,620);
        for(let i=1;i<=9;i++){await touch('touchMove',170+i*13,620+i*2);await delay(45);}
        await touch('touchEnd',0,0);await delay(1250);
        movement=(await s('Runtime.evaluate',{expression:'window.__nightSnapshot?.()',returnByValue:true})).result?.value;
        await fs.writeFile(path.join(out,name+'-drag.png'),Buffer.from((await s('Page.captureScreenshot',{format:'png'})).data,'base64'));
        movement={from:baseCamera,to:movement?.camera,frames:movement?.frames?.filter(f=>f.phase==='drag')??[],quality:movement?.quality};
      }
      snap=stationary;
      const stats=(key)=>{const a=(snap?.frames??[]).slice(-150).map(x=>x[key]).filter(Number.isFinite).sort((a,b)=>a-b);return a.length?{median:a[Math.floor(a.length/2)],p90:a[Math.floor(a.length*.9)],min:a[0],max:a.at(-1)}:null;};
      const gpuTimes=(snap?.gpuSamples??[]).filter(x=>x.phase==='stationary'&&x.time>=snap.now-8000).map(x=>x.ms).sort((a,b)=>a-b);const gpuMs=gpuTimes.length?{median:gpuTimes[Math.floor(gpuTimes.length/2)],p90:gpuTimes[Math.floor(gpuTimes.length*.9)],n:gpuTimes.length}:null;
      const summary={name,cpuRate:mobile?cpuRate:1,mode:snap?.mode,quality:snap?.quality,gpuMs,gpuTimer:snap?.gpuTimer,ready:snap?.ready,frames:snap?.n,steadyFps:(()=>{const a=(snap?.frames??[]).slice(-150).map(x=>x.interval).filter(v=>v>0);return a.length*1000/a.reduce((n,v)=>n+v,0)})(),cpu:stats('cpu'),pre:stats('preMs'),render:stats('renderMs'),interval:stats('interval'),calls:stats('calls'),triangles:stats('triangles'),chunk:snap?.chunk,foliage:snap?.foliage,batch:snap?.batch,zeroMorph:snap?.zeroMorph,palette:snap?.palette,shells:snap?.shells,canvas:snap?.canvas,projects:snap?.projects,projectOffsets:snap?.projectOffsets,movement:movement?{from:movement.from,to:movement.to,frames:movement.frames.length,intervalP90:movement.frames.length?[...movement.frames].sort((a,b)=>a.interval-b.interval)[Math.floor(movement.frames.length*.9)].interval:null}:null,errors:errors.slice(0,10),warnings:warnings.slice(0,12),failed:failed.filter(x=>x[1].startsWith('http://127.0.0.1:'+port+'/')).slice(0,10)};
      await fs.writeFile(path.join(out,name+'.json'),JSON.stringify({summary,snap,movement,errors,warnings,failed},null,2));console.log('RESULT',JSON.stringify(summary));
    }finally{events.delete(on);await send('Target.disposeBrowserContext',{browserContextId:context}).catch(()=>{});}
  }
  console.log('OUTPUT',out);await send('Browser.close').catch(()=>{});
}finally{
  if(ws)ws.close();
  if(child){
    try{
      await stopTestBrowser(child);
      const root=await fs.realpath(os.tmpdir()),real=await fs.realpath(profile);
      if(path.dirname(real)===root&&/^city-browser-profile-[a-zA-Z0-9-]+$/.test(path.basename(real)))await fs.rm(real,{recursive:true,force:true});
    }catch(e){console.log('Browser/profile verification',e.message)}
  }
  server.kill();
  await fs.writeFile(path.join(out,'server.log'),serverLogs);
}