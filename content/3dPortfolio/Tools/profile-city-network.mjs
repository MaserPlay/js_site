// Real local Chromium network-priority A/B profiler. Run from repo root after npm run build.
// Usage: node content/3dPortfolio/Tools/profile-city-network.mjs [baseline|priority|gallery|switch|warm|warm-switch|early|late|progress|hud-ab|day]...
// CITY_NET_MBPS overrides the default 5 Mbps; CITY_SOFTWARE=1 leaves the GPU free.
// Uses the existing Windows isolated-browser owner, loopback-only HTTP server,
// an isolated profile and no access to the user's normal browser.
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
const require=createRequire(import.meta.url);
const {startTestBrowser,stopTestBrowser}=require('./city-browser-runner.cjs');
const out=path.resolve('node_modules/.city-network-profile-'+Date.now());await fs.mkdir(out,{recursive:true});
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'city-browser-profile-'));
const serverCode="const http=require('node:http'),listen=http.Server.prototype.listen;http.Server.prototype.listen=function(p,...args){if(p!==3000)return listen.call(this,p,...args);this.once('listening',()=>console.log('CITY_TEST_PORT:'+this.address().port));return listen.call(this,0,'127.0.0.1',...args)};require('./index.js')";
const server=spawn(process.execPath,['-e',serverCode],{cwd:path.resolve(process.env.CITY_PROFILE_BUILD??'build'),windowsHide:true,stdio:'pipe'});
let serverLogs='';server.stdout.on('data',d=>serverLogs+=d);server.stderr.on('data',d=>serverLogs+=d);
let child,ws;
const callTimeout=10000;
const down=Math.max(1,Number(process.env.CITY_NET_MBPS??5)||5)*125000;
try{
  let port;
  for(let i=0;i<60&&!port;i++){port=serverLogs.match(/CITY_TEST_PORT:(\d+)/)?.[1];if(!port)await delay(150);}
  if(!port)throw Error('No isolated local server port '+serverLogs.slice(-1500));
  const url='http://127.0.0.1:'+port+'/content/3dPortfolio/';
  const desktopUA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const mobileUA='Mozilla/5.0 (Linux; Android 11; Pixel 4a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  for(let i=0;i<40;i++){try{const r=await fetch(url,{headers:{'User-Agent':desktopUA}});if(r.ok){console.log('server ready');break;}else console.log('http status',r.status);}catch{}if(i===39)throw Error('Server not ready '+serverLogs.slice(-1500));await delay(250);}
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  child=startTestBrowser(edge,[`--user-data-dir=${profile}`,'--remote-debugging-port=0','--headless=new',...(process.env.CITY_SOFTWARE==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--enable-gpu','--use-angle=d3d11']),'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--disable-sync','--disable-component-update','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--window-size=1280,720','about:blank'],{stdio:['ignore','pipe','pipe'],timeoutMs:180000});
  let browserLogs='';child.stderr.on('data',d=>browserLogs+=d);
  let endpoint;
  for(let i=0;i<50;i++){try{const port=+(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];endpoint=(await(await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl;if(endpoint)break;}catch{}if(i===49)throw Error('browser unavailable '+browserLogs);await delay(150);}
  ws=new WebSocket(endpoint);await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
  let id=0;const callbacks=new Map(),events=new Set();ws.onmessage=e=>{const x=JSON.parse(e.data);if(x.id){const cb=callbacks.get(x.id);if(cb){callbacks.delete(x.id);clearTimeout(cb.timeout);x.error?cb.reject(Error(JSON.stringify(x.error))):cb.resolve(x.result??{});}}else for(const cb of events)cb(x)};
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const n=++id,timeout=setTimeout(()=>{callbacks.delete(n);reject(Error('CDP timeout '+method));},callTimeout);callbacks.set(n,{resolve,reject,timeout});ws.send(JSON.stringify({id:n,method,params,sessionId}));});
  const gpu=await send('SystemInfo.getInfo');console.log('GPU',JSON.stringify({devices:gpu.gpu?.devices,featureStatus:gpu.gpu?.featureStatus,auxAttributes:gpu.gpu?.auxAttributes?.glRenderer}));

  const version=JSON.parse(await fs.readFile('package.json','utf8')).devDependencies.three;
  const source=`(()=>{
    const state=window.__priorityProbe={scene:null,ready:null,entryStart:null,entryEnd:null,inside:null};
    let patched=false;const hudCounts={startup:0,gallery:0,entry:0},watched=new Set();
    const patch=()=>{const loading=document.getElementById('city-loading'),entry=document.getElementById('city-entry-status');
      for(const [key,e] of [['startup',loading],['gallery',document.getElementById('city-gallery-status')],['entry',entry]])if(e&&!watched.has(e)){watched.add(e);new MutationObserver(records=>{hudCounts[key]+=records.length;}).observe(e,{subtree:true,attributes:true,childList:true,characterData:true});}
      if(loading?.dataset.state==='ready'&&state.ready===null)state.ready=performance.now();
      if(entry&&!entry.hidden&&state.entryStart===null)state.entryStart=performance.now();
      if(entry?.hidden&&state.entryStart!==null&&state.entryEnd===null)state.entryEnd=performance.now();
      if(state.scene?.userData.cityTransferProfile?.().inside&&state.inside===null)state.inside=performance.now();
      if(patched||!document.querySelector('script[type=importmap]'))return;
      patched=true;import('/vendor/three-${version}/build/three.module.js').then(T=>{
        const old=T.Object3D.prototype.add;T.Object3D.prototype.add=function(...args){if(this.isScene&&!state.scene)state.scene=this;return old.apply(this,args);};
      }).catch(error=>{state.error=String(error)});
    };
    new MutationObserver(patch).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-state','hidden']});
    setInterval(patch,50);
    window.__prioritySnapshot=()=>({now:performance.now(),ready:state.ready,entryStart:state.entryStart,entryEnd:state.entryEnd,inside:state.inside,profile:state.scene?.userData.cityTransferProfile?.(),daylight:state.scene?.userData.cityDaylightProfile?.(),background:state.scene?.background?.getHexString?.(),fogColor:state.scene?.fog?.color?.getHexString?.(),effectiveTheme:document.documentElement.dataset.bsTheme,hudCounts:{...hudCounts},error:state.error,loading:document.getElementById('city-loading')?.dataset.state,url:location.href,
            progress:(()=>{const read=id=>{const e=document.getElementById(id),p=e?.querySelector('progress');return e?{hidden:e.hidden,state:e.dataset.state,phase:e.dataset.phase,determinate:p?.hasAttribute('value'),value:p?.value,max:p?.max,copy:e.querySelector('[data-loading-copy],[data-entry-phase],.city-transfer-label')?.textContent,count:e.querySelector('[data-city-load-count],[data-gallery-count],[data-entry-bytes]')?.textContent}:null;};return {startup:read('city-loading'),gallery:read('city-gallery-status'),entry:read('city-entry-status')};})(),
      resources:performance.getEntriesByType('resource').map(r=>({url:r.name,start:r.startTime,end:r.responseEnd,bytes:r.encodedBodySize,transfer:r.transferSize}))});
  })();`;
  // AppAi is a real split shell plus an interior and detailed decoration.
  // Every case has separate browser context, cache and local storage.
  const cases=process.argv.slice(2).length?process.argv.slice(2):['baseline','priority'];
  for(const name of cases){
    const context=(await send('Target.createBrowserContext',{disposeOnDetach:true})).browserContextId;
    const target=(await send('Target.createTarget',{url:'about:blank',browserContextId:context,width:780,height:844})).targetId;
    const sid=(await send('Target.attachToTarget',{targetId:target,flatten:true})).sessionId;
    const s=(method,params={})=>send(method,params,sid),requests=new Map(),errors=[],warnings=[];
    let navTime;
    const on=x=>{
      if(x.sessionId!==sid)return;
      const p=x.params??{};
      if(x.method==='Network.requestWillBeSent'){
        navTime??=p.timestamp;
        requests.set(p.requestId,{url:p.request.url,start:(p.timestamp-navTime)*1000,type:p.type});
      }else if(x.method==='Network.responseReceived'){
        const r=requests.get(p.requestId);if(r)r.status=p.response.status;
      }else if(x.method==='Network.loadingFinished'||x.method==='Network.loadingFailed'){
        const r=requests.get(p.requestId);if(r){r.end=(p.timestamp-navTime)*1000;r.encoded=p.encodedDataLength;r.failed=p.errorText;r.cancelled=p.canceled;}
      }
      else if(x.method==='Runtime.exceptionThrown')errors.push(p.exceptionDetails?.exception?.description??p.exceptionDetails?.text);
      else if(x.method==='Runtime.consoleAPICalled'&&(p.type==='error'||p.type==='warning'))(p.type==='error'?errors:warnings).push(p.args?.map(a=>a.value??a.description).join(' '));
    };
    events.add(on);
    try{
      await s('Page.enable');await s('Runtime.enable');await s('Network.enable');await s('Performance.enable');
      await s('Network.setCacheDisabled',{cacheDisabled:false});
      await s('Network.emulateNetworkConditions',{offline:false,latency:110,downloadThroughput:down,uploadThroughput:down/3,connectionType:'cellular3g'});
      await s('Emulation.setDeviceMetricsOverride',name==='day'?{width:1100,height:700,deviceScaleFactor:1,mobile:false}:{width:390,height:844,deviceScaleFactor:1,mobile:true});
      if(name!=='day')await s('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
      if(name!=='day')await s('Emulation.setUserAgentOverride',{userAgent:mobileUA,...(['progress','hud-ab'].includes(name)?{acceptLanguage:'ru-RU,ru'}:{})});
      if(['progress','hud-ab','day'].includes(name))await s('Network.setCookie',{name:'lang',value:'ru',url});
      if(name==='hud-ab')await s('Network.setCookie',{name:'theme',value:'dark',url});
      if(name==='day')await s('Network.setCookie',{name:'theme',value:'light',url});
      await s('Page.addScriptToEvaluateOnNewDocument',{source});
      await s('Page.addScriptToEvaluateOnNewDocument',{source:"try{localStorage.setItem('city-visitor-quality','economy')}catch{}"});
      const dayCase=name==='day',hudAB=name==='hud-ab',progressCase=name==='progress',warming=name==='warm',warmSwitch=name==='warm-switch',early=name==='early',late=name==='late',gallery=dayCase||hudAB||progressCase||name==='gallery'||warming||warmSwitch||early||late,switching=name==='switch';
      await s('Page.navigate',{url:url+'?city-perf-profile=1&noad=1'+(gallery?'':'&project=appai')+(name==='baseline'?'&city-network-priority=0':'')+(early||warming||warmSwitch?'&startup-core-preload=1':late?'&startup-core-preload=0':'')+(hudAB?'&city-interior-prefetch=0':'')});
      let snap,first=false,loading=false,switched=false,warmSlug,warmSwitchStage=0,firstSwitchAt,finalSlug,warmInFlight,warmRequestsAtOpen,insideHistory=[];
      const navigateRoom=slug=>s('Runtime.evaluate',{expression:`{const u=new URL(location.href);u.searchParams.set('project',${JSON.stringify(slug)});history.pushState(null,'',u);dispatchEvent(new PopStateEvent('popstate'));}`});
      const slugForFile=url=>{const stem=new URL(url).pathname.split('/').at(-1).split('.')[0].toLowerCase();return ({telegrambot:'chtgptforpers',gamesm2023:'flasksite',finalcontact:'cafe'})[stem]??stem;};
      const idForSlug={appai:'building.avenue.01',quickvox:'building.avenue.06',chtgptforpers:'building.avenue.07'};
      const deadline=Date.now()+110000;
      const progressPhotos={},hudMilestones={};let hudEntered=false;
      const hudMeasure=async(key,snap)=>{const {metrics}=await s("Performance.getMetrics");hudMilestones[key]={time:snap.now,ready:snap.ready,counts:snap.hudCounts,metrics:Object.fromEntries(metrics.map(x=>[x.name,x.value]))};};
      const captureProgress=async(key,snap)=>{progressPhotos[key]=snap.progress;await fs.writeFile(path.join(out,`${key}.png`),Buffer.from((await s("Page.captureScreenshot",{format:"png"})).data,"base64"));};
      while(Date.now()<deadline){
        await delay(progressCase?160:warmSwitch&&snap?.profile?.galleryReady?100:400);
        snap=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true}).catch(()=>({}))).result?.value;
        if(snap?.loading==='error')break;
        if(snap?.ready!==null&&snap?.ready!==undefined&&!first){first=true;console.log(name,'CITY READY',snap.ready);if(hudAB)await hudMeasure('city',snap);}
        if(snap?.entryStart!==null&&snap?.entryStart!==undefined&&!loading){loading=true;console.log(name,'ENTRY START',snap.entryStart);}
        if(switching&&!switched&&snap?.entryStart!=null&&[...requests.values()].some(r=>/AppAi\.shell.*\.glb/.test(r.url)&&!r.end)){
          switched=true;await s('Runtime.evaluate',{expression:"{const u=new URL(location.href);u.searchParams.set('project','quickvox');history.pushState(null,'',u);dispatchEvent(new PopStateEvent('popstate'));}"});
        }
        if(warming&&!warmSlug&&snap?.profile?.warmedRooms?.length){
          const firstRoom=[...requests.values()].find(r=>/\.interior\.glb/.test(r.url)&&r.end&&!r.failed);
          if(firstRoom){warmSlug=slugForFile(firstRoom.url);warmRequestsAtOpen=[...requests.values()].filter(r=>/\.(?:interior|detail)\.glb/.test(r.url)&&slugForFile(r.url)===warmSlug).length;
            await s('Runtime.evaluate',{expression:`{const u=new URL(location.href);u.searchParams.set('project',${JSON.stringify(warmSlug)});history.pushState(null,'',u);dispatchEvent(new PopStateEvent('popstate'));}`});}
        }
        if(hudAB&&snap?.profile?.galleryReady&&!hudEntered){hudEntered=true;await hudMeasure('gallery',snap);await navigateRoom('appai');}
        if(hudAB&&snap?.profile?.inside&&hudEntered&&!hudMilestones.room)await hudMeasure('room',snap);
        if(progressCase){
          const h=snap?.progress;
          if(!progressPhotos.startup&&h?.startup?.state==='loading'&&h.startup.determinate&&h.startup.value>0&&h.startup.value<h.startup.max)await captureProgress('startup',snap);
          if(!progressPhotos.gallery&&h?.gallery&&!h.gallery.hidden&&h.gallery.determinate&&h.gallery.value<h.gallery.max&&h.gallery.value>0){await captureProgress('gallery',snap);await navigateRoom('appai');}
          if(!progressPhotos.interior&&h?.entry&&!h.entry.hidden&&h.entry.state==='download')await captureProgress('interior',snap);
        }
        if(warmSwitch){
          if(snap?.profile?.inside&&insideHistory.at(-1)!==snap.profile.selected)insideHistory.push(snap.profile.selected);
          if(!warmSwitchStage&&snap?.profile?.interior){
            const active=[...requests.values()].find(r=>/\.(?:interior|detail)\.glb/.test(r.url)&&!r.end);
            if(active){warmInFlight=active.url;const stem=slugForFile(active.url);
              const alternatives=['appai','quickvox','chtgptforpers'].filter(x=>x!==stem);finalSlug=alternatives[1];
              firstSwitchAt=Date.now();warmSwitchStage=1;await navigateRoom(alternatives[0]);}
          }else if(warmSwitchStage===1&&Date.now()-firstSwitchAt>=200){warmSwitchStage=2;await navigateRoom(finalSlug);}
        }
        if(hudAB?hudEntered&&snap?.profile?.inside:progressCase?snap?.profile?.inside:warmSwitch?(warmSwitchStage===2&&snap?.profile?.inside&&snap?.profile?.selected===idForSlug[finalSlug]):warming?snap?.profile?.inside:gallery?snap?.profile?.galleryReady===true:snap?.inside!=null)break;
      }
      const room=snap;
      let dayPhotos;
      if(dayCase){
        assert.equal(room?.daylight?.daylight,1,'light theme applied before gallery was ready');
        assert.equal(room?.effectiveTheme,'light');
        const sample=async(key)=>{const value=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true})).result?.value;await fs.writeFile(path.join(out,key+'.png'),Buffer.from((await s('Page.captureScreenshot',{format:'png'})).data,'base64'));return value;};
        const waitDay=async(target)=>{const limit=Date.now()+6000;let value;while(Date.now()<limit){await delay(100);value=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true})).result?.value;if(value?.daylight?.daylight===target)break;}assert.equal(value?.daylight?.daylight,target);return value;};
        const day=await sample('day');await s('Runtime.evaluate',{expression:"setTheme('dark')"});await waitDay(0);const night=await sample('night');
        await s('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});await s('Runtime.evaluate',{expression:"setTheme('auto')"});const autoLight=await waitDay(1);
        await s('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});const autoDark=await waitDay(0);
        dayPhotos={day,night,autoLight,autoDark};assert.equal(night.ready,day.ready,'same city, no full reload');assert.equal(autoDark.ready,day.ready,'system change did not reload');
        assert.notEqual(day.background,night.background);assert.equal(day.fogColor,day.background);assert.equal(night.fogColor,night.background);
      }
      console.log(name,'ROOM',room?.inside,room?.profile);
      await fs.writeFile(path.join(out,name+'-room.png'),Buffer.from((await s('Page.captureScreenshot',{format:'png'})).data,'base64'));
      let resume,repeat;
      if(warming&&room?.profile?.inside&&warmSlug){
        const roomRequests=()=>[...requests.values()].filter(r=>/\.(?:interior|detail)\.glb/.test(r.url)&&slugForFile(r.url)===warmSlug).map(r=>({...r}));
        const before=roomRequests();
        await s('Runtime.evaluate',{expression:"{const u=new URL(location.href);u.searchParams.delete('project');history.pushState(null,'',u);dispatchEvent(new PopStateEvent('popstate'));}"});
        const until=Date.now()+12000;let outside;
        while(Date.now()<until){await delay(250);outside=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true})).result?.value;if(outside?.profile&&!outside.profile.inside&&!outside.profile.selected)break;}
        if(outside?.profile&&!outside.profile.inside&&!outside.profile.selected){
          await navigateRoom(warmSlug);const limit=Date.now()+12000;let reopened;
          while(Date.now()<limit){await delay(250);reopened=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true})).result?.value;if(reopened?.profile?.inside)break;}
          repeat={before,after:roomRequests(),inside:reopened?.profile?.inside,selected:reopened?.profile?.selected};
        }
      }
      if(gallery){await delay(1600);resume=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true})).result?.value;}
      else if(room?.inside!=null){
        await s('Runtime.evaluate',{expression:"{const u=new URL(location.href);u.searchParams.delete('project');history.pushState(null,'',u);dispatchEvent(new PopStateEvent('popstate'));}"});
        await delay(4500);
        resume=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true})).result?.value;
      }
      let repeatStartup;
      if(early&&room?.ready!=null){
        const coldReady=room.ready,prior=new Set(requests.keys());await s('Page.reload',{ignoreCache:false});
        await delay(1500);const limit=Date.now()+45000;let next;
        while(Date.now()<limit){await delay(350);next=(await s('Runtime.evaluate',{expression:'window.__prioritySnapshot?.()',returnByValue:true}).catch(()=>({}))).result?.value;if(next?.ready!=null)break;}
        repeatStartup={coldReady,warmReady:next?.ready,requests:[...requests.entries()].filter(([id])=>!prior.has(id)).map(([,r])=>r)};
      }
      const all=[...requests.values()].filter(r=>r.url.startsWith('http://127.0.0.1:'+port+'/'));
      const classify=r=>{
        const path=new URL(r.url).pathname;
        if(!gallery&&/AppAi.*(?:shell|interior|detail|preview)(?:\.compact-v[12])?\.glb/i.test(path))return 'selected';
        if(/project-interiors-v1\/.*\.(?:shell|preview|sign)(?:\.compact-v[12])?\.glb/i.test(path))return 'other-project';
        if(/city-chunk-\d+.*\.glb/i.test(path))return 'chunk';
        if(/north-gardens|arrival-v1|vehicles\.glb|actor-motion|(?:city\.actors|pedestrian-|scooter-)|paving-v1|city-billboards|city-foliage-lod/.test(path))return 'background';
        if(/city-core|walkable\.glb/.test(path))return 'core';
        return 'other';
      };
      const during=all.filter(r=>r.start>=(room?.entryStart??Infinity)&&r.start<(room?.entryEnd??room?.inside??Infinity)).map(r=>({...r,kind:classify(r)}));
      const disruptive=during.filter(r=>['chunk','background','other-project'].includes(r.kind));
      const overlap=all.filter(r=>r.start<(room?.entryEnd??room?.inside??Infinity)&&(r.end??Infinity)>=(room?.entryStart??Infinity)&&['chunk','background','other-project'].includes(classify(r))).map(r=>({...r,kind:classify(r)}));
      const selected=all.filter(r=>classify(r)==='selected');
      const shells=all.filter(r=>/\.shell(?:\.compact-v[12])?\.glb(?:\?|$)/.test(r.url));
      const summary={name,switched,warmSlug,warmSwitchStage,finalSlug,warmInFlight,warmRequestsAtOpen,insideHistory,repeat,repeatStartup,progressPhotos,hudMilestones,dayPhotos:dayPhotos&&Object.fromEntries(Object.entries(dayPhotos).map(([k,v])=>[k,{ready:v.ready,background:v.background,fogColor:v.fogColor,daylight:v.daylight,effectiveTheme:v.effectiveTheme}])),shells,throttleMbps:down/125000,ready:room?.ready,entryStart:room?.entryStart,entryEnd:room?.entryEnd,inside:room?.inside,profile:room?.profile,resumeProfile:resume?.profile,selected,disruptive,overlap,errors,warnings,localFailures:all.filter(r=>r.failed&&!r.cancelled||r.status>=400)};
      console.log('RESULT',JSON.stringify({...summary,selected:summary.selected.length,disruptive:summary.disruptive.length,overlap:summary.overlap.length,shells:summary.shells.map(r=>({name:r.url.split('/').at(-1).split('?')[0],start:r.start,end:r.end,cancelled:r.cancelled}))}));
      await fs.writeFile(path.join(out,name+'.json'),JSON.stringify({summary,room,resume,requests:all.map(r=>({...r,kind:classify(r)}))},null,2));
      if(hudAB){assert(hudMilestones.city,'first city milestone');assert(hudMilestones.gallery,'facades settled');assert(hudMilestones.room,'actual selected room entered');assert.equal(errors.length,0,'no JS errors');assert.equal(summary.localFailures.length,0,'no local HTTP failures');}
      if(progressCase){assert(progressPhotos.startup,'actual startup count captured');assert(progressPhotos.gallery,'actual facade count captured');assert(progressPhotos.interior,'actual selected entry loading captured');assert.equal(room?.profile?.inside,true,'selected interior actually entered');assert.equal(room?.progress?.gallery?.hidden,true,'gallery HUD hidden after entry');assert.equal(room?.progress?.entry?.hidden,true,'entry HUD hidden after success');}
      if(warming){
        assert.equal(room?.profile?.inside,true,'warmed room really opened');
        assert.equal(repeat?.inside,true,'same room really reopened');
        assert.equal(repeat?.selected,room.profile.selected,'repeat room identity');
        assert(repeat.before.length>0,'warmed room GLB requests observed');
        assert.equal(repeat.before.length,warmRequestsAtOpen,'no duplicate GLB request on first foreground opening');
        assert.equal(repeat.after.length,repeat.before.length,'no duplicate GLB request on reopen');
      }
      if(warmSwitch){
        assert(warmInFlight,'observed speculative room network transfer');
        assert.equal(warmSwitchStage,2,'both navigation changes were executed');
        assert.equal(room?.profile?.inside,true,'final room actually open');
        assert.equal(room?.profile?.selected,idForSlug[finalSlug],'last selected room won');
        assert.deepEqual(insideHistory,[idForSlug[finalSlug]],'no obsolete room ever opened');
        assert(all.some(r=>r.url===warmInFlight&&r.cancelled),'unrelated in-flight warm cancelled');
      }
      if(gallery){assert.equal(errors.length,0,'no JS errors');assert.equal(summary.localFailures.length,0,'no local HTTP failures');}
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