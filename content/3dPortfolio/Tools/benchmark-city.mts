// Real Chromium/CDP cold-navigation benchmark. Requires Node 22+ and Chromium/Edge.
// Usage: node --experimental-strip-types content/3dPortfolio/Tools/benchmark-city.mts [url] [browser] [profile...]
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute} from 'node:path';
import {existsSync} from 'node:fs';

const url=process.argv[2]??'http://localhost:3000/content/3dPortfolio/';
const edge=process.argv[3]??'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const profileNames=process.argv.slice(4);
const profiles=[
    {name:'unthrottled',latency:0,downloadThroughput:-1,uploadThroughput:-1,connectionType:'ethernet'},
    {name:'fast4g',latency:60,downloadThroughput:9_000_000/8,uploadThroughput:1_500_000/8,connectionType:'cellular4g'},
    {name:'3g',latency:150,downloadThroughput:1_600_000/8,uploadThroughput:750_000/8,connectionType:'cellular3g'},
];
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
type Json=Record<string,any>;
type Message=Json & {id?:number;method?:string;params?:Json;sessionId?:string;result?:Json;error?:Json};
class Cdp {
    socket:WebSocket;
    private id=0;
    private calls=new Map<number,{resolve:(result:Json)=>void;reject:(error:Error)=>void}>();
    private observer=new Set<(message:Message)=>void>();
    constructor(socket:WebSocket){
        this.socket=socket;
        socket.addEventListener('message',event=>{
            const message=JSON.parse(String(event.data)) as Message;
            if(message.id!==undefined){const call=this.calls.get(message.id);if(!call)return;this.calls.delete(message.id);if(message.error)call.reject(Error(JSON.stringify(message.error)));else call.resolve(message.result??{});}
            else for(const fn of this.observer)fn(message);
        });
        socket.addEventListener('close',()=>{for(const call of this.calls.values())call.reject(Error('CDP closed'));this.calls.clear();});
    }
    async send(method:string,params:Json={},sessionId?:string):Promise<Json>{
        const id=++this.id;
        const promise=new Promise<Json>((resolve,reject)=>this.calls.set(id,{resolve,reject}));
        this.socket.send(JSON.stringify({id,method,params,sessionId}));return promise;
    }
    onEvent(fn:(message:Message)=>void):()=>void{this.observer.add(fn);return()=>this.observer.delete(fn);}
}
// Observe existing project roots without changing their render state, load sequencing or materials.
const observer=`(() => {
  const state = window.__cityBenchmark = { projects:{}, firstFrame:null, error:null, instrumentError:null, connection:{effectiveType:navigator.connection?.effectiveType,downlink:navigator.connection?.downlink,rtt:navigator.connection?.rtt,saveData:navigator.connection?.saveData} };
  let T, group, patched=false;
  const getStartup = () => { const element=document.getElementById('city-loading');
    if(element?.dataset.state==='ready' && state.firstFrame===null)state.firstFrame=performance.now();
    if(element?.dataset.state==='error')state.error='startup-error'; };
  new MutationObserver(getStartup).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-state']});
  function attach() {
    if(patched||!document.querySelector('script[type="importmap"]'))return;
    patched=true;
    import('three').then(mod=>{
      T=mod;const original=mod.Object3D.prototype.add;
      mod.Object3D.prototype.add=function(...children){const result=original.apply(this,children);if(this.name==='projectsGroup')group=this;return result;};
    }).catch(error=>state.instrumentError=String(error));
  }
  const tracked=new Map();
  function sample(){
    getStartup();attach();if(!group||!T)return;
    const now=performance.now();
    for(const root of group.children){
      let item=tracked.get(root);
      if(!item){let id;root.traverse(node=>{if(/^building\\.avenue\\.\\d+$/.test(node.userData?.web_id||''))id=node.userData.web_id;});if(!id)continue;
        const shell=root.children[0];if(!shell)continue;
        const offset=shell.position.y, scale=root.scale.y;
        const top=new T.Box3().setFromObject(root).max.y;
        if(!Number.isFinite(top))continue;
        item={id,root,shell,scale,top:top-offset*scale,start:now,firstAbove:null,settled:null};
        tracked.set(root,item);state.projects[id]={mount:now,firstAbove:null,settled:null};
      }
      const data=state.projects[item.id];
      // The shell parent remains stationary; only its child offset rises.
      const offset=item.shell.position.y;
      if(item.firstAbove===null && item.top+offset*item.scale > 1) item.firstAbove=data.firstAbove=now;
      // Eager cafe's model has its own local GLTF transforms and no lift rise.
      if(item.settled===null && (item.id==='building.avenue.08'||Math.abs(offset)<0.001))item.settled=data.settled=now;
    }
  }
  setInterval(sample,100);
})();`;

type Resource={url:string;status?:number;type?:string;start:number;end?:number;bytes?:number;failure?:string;cached?:boolean};
const output=join(tmpdir(),'city-benchmark-'+Date.now());
await import('node:fs/promises').then(fs=>fs.mkdir(output,{recursive:true}));
const profileDir=await mkdtemp(join(tmpdir(),'city-bench-edge-'));
if(!existsSync(edge))throw Error('Browser executable missing: '+edge);
// Unique user-data directory; never use or modify the user's browsing profile.
const browser=spawn(edge,['--remote-debugging-port=0',`--user-data-dir=${profileDir}`,'--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--disable-sync','--disable-component-update','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--window-size=1280,720','about:blank'],{windowsHide:true,stdio:'ignore'});
let cdp:Cdp|undefined;
const results:Json[]=[];
try{
    let endpoint:string|undefined;
    for(let i=0;i<50&&!endpoint;i++){
        try{
            const port=Number((await readFile(join(profileDir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]);
            if(port>0)endpoint=(await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() as Json).webSocketDebuggerUrl;
        }catch{await sleep(200);}
    }
    if(!endpoint)throw Error('Browser debugging endpoint unavailable');
    const socket=new WebSocket(endpoint);await new Promise<void>((resolve,reject)=>{socket.addEventListener('open',()=>resolve(),{once:true});socket.addEventListener('error',()=>reject(Error('CDP WebSocket failed')),{once:true});});
    cdp=new Cdp(socket);
    for(const profile of profiles.filter(p=>!profileNames.length||profileNames.includes(p.name))){
        const context=(await cdp.send('Target.createBrowserContext',{disposeOnDetach:true})).browserContextId;
        const target=(await cdp.send('Target.createTarget',{url:'about:blank',browserContextId:context,width:1280,height:720})).targetId;
        const session=(await cdp.send('Target.attachToTarget',{targetId:target,flatten:true})).sessionId;
        const resources=new Map<string,Resource>(), exceptions:string[]=[], consoleErrors:string[]=[];
        let startTime:number|undefined;
        const detach=cdp.onEvent(m=>{
            if(m.sessionId!==session)return;
            const p=m.params??{};
            if(m.method==='Network.requestWillBeSent'){
                if(startTime===undefined&&p.type==='Document'&&p.request.url.startsWith(url))startTime=p.timestamp;
                resources.set(p.requestId,{url:p.request.url,type:p.type,start:p.timestamp});
            }else if(m.method==='Network.responseReceived'){
                const r=resources.get(p.requestId);if(r){r.status=p.response.status;r.cached=!!(p.response.fromDiskCache||p.response.fromServiceWorker);}
            }else if(m.method==='Network.loadingFinished'){
                const r=resources.get(p.requestId);if(r){r.end=p.timestamp;r.bytes=p.encodedDataLength;}
            }else if(m.method==='Network.requestServedFromCache'){
                const r=resources.get(p.requestId);if(r)r.cached=true;
            }else if(m.method==='Network.loadingFailed'){
                const r=resources.get(p.requestId);if(r){r.end=p.timestamp;r.failure=p.errorText;}
            }else if(m.method==='Runtime.exceptionThrown')exceptions.push(p.exceptionDetails?.exception?.description??p.exceptionDetails?.text??'exception');
            else if(m.method==='Runtime.consoleAPICalled'&&p.type==='error')consoleErrors.push(p.args?.map((a:Json)=>a.value??a.description).join(' ')??'console error');
        });
        const send=(method:string,params:Json={})=>cdp!.send(method,params,session);
        try{
            await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
            await send('Network.setCacheDisabled',{cacheDisabled:false}); // fresh isolated context still permits same-document preload reuse
            await send('Network.emulateNetworkConditions',{offline:false,latency:profile.latency,downloadThroughput:profile.downloadThroughput,uploadThroughput:profile.uploadThroughput,connectionType:profile.connectionType});
            await send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
            await send('Page.addScriptToEvaluateOnNewDocument',{source:observer});
            console.log('START',profile.name,new Date().toISOString());
            await send('Page.navigate',{url});
            let state:Json={};let firstShot=false;
            const timeout=Date.now()+(profile.name==='3g'?240_000:profile.name==='fast4g'?120_000:90_000);
            while(Date.now()<timeout){
                await sleep(500);
                const response=await send('Runtime.evaluate',{expression:'window.__cityBenchmark',returnByValue:true}).catch(()=>({}));
                state=response.result?.value??{};
                if(state.firstFrame!==null&&state.firstFrame!==undefined&&!firstShot){
                    firstShot=true;console.log('FIRST_FRAME',profile.name,Math.round(state.firstFrame));
                    if(profile.name==='unthrottled'){
                        const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'first-frame.png'),Buffer.from(shot.data,'base64'));
                    }
                }
                if(state.error)break;
                if(Object.keys(state.projects??{}).length>=8&&Object.values(state.projects as Record<string,Json>).every(p=>p.settled!==null))break;
            }
            const doneAt=(await send('Runtime.evaluate',{expression:'performance.now()',returnByValue:true})).result?.value??null;
            const entries=[...resources.values()];
            const sumAt=(millis:number|null,localOnly=false)=>entries.filter(r=>r.end!==undefined&&r.bytes!==undefined&&(millis===null||startTime===undefined||r.end<=startTime+millis/1000)&&(!localOnly||r.url.startsWith(new URL(url).origin))).reduce((n,r)=>n+(r.bytes??0),0);
            const all=Object.values(state.projects??{}) as Json[];
            const settled=all.length===8&&all.every(p=>p.settled!==null)?Math.max(...all.map(p=>p.settled)):null;
            if(profile.name==='unthrottled'&&settled!==null){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'all-projects.png'),Buffer.from(shot.data,'base64'));}
            const metrics={profile,state,doneAt,allProjectsSettled: settled,
                completedResponseBytes:{atFirstFrame:state.firstFrame!=null?sumAt(state.firstFrame):null,atAllProjects:settled===null?null:sumAt(settled),total:sumAt(null),local:sumAt(null,true)},
                resources:entries,exceptions,consoleErrors};
            results.push(metrics);await writeFile(join(output,profile.name+'.json'),JSON.stringify(metrics,null,2));
            console.log('RESULT',JSON.stringify({profile:profile.name,firstFrame:state.firstFrame,projects:state.projects,allProjectsSettled:settled,bytes:metrics.completedResponseBytes,errors:state.error??state.instrumentError,exceptions:exceptions.slice(0,4),failed:entries.filter(r=>r.failure||r.status>=400).map(r=>({url:r.url,failure:r.failure,status:r.status})).slice(0,8)}));
        }finally{detach();await cdp.send('Target.disposeBrowserContext',{browserContextId:context}).catch(()=>{});}
    }
    await writeFile(join(output,'results.json'),JSON.stringify(results,null,2));console.log('OUTPUT',output);
}finally{
    if(cdp){await cdp.send('Browser.close').catch(()=>{});cdp.socket.close();}
    else browser.kill();
    await sleep(800);
    // Delete only the unique temporary profile we created, not another browser's data.
    try{
        const root=await realpath(tmpdir()), actual=await realpath(profileDir), rel=relative(root,actual);
        if(rel.startsWith('city-bench-edge-')&&!rel.includes('..')&&!isAbsolute(rel))await rm(actual,{recursive:true,force:true});
    }catch{}
}
