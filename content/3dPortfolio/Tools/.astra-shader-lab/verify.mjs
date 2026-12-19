import { startTestBrowser,stopTestBrowser } from '../city-browser-runner.cjs';
import {resolve} from 'node:path';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {once} from 'node:events';
import WebSocket from 'ws';
process.env.LAB_PORT='0';
const {server}=await import('./server.mjs');
if(!server.listening)await once(server,'listening');
const dir=mkdtempSync(resolve(tmpdir(),'city-browser-profile-'));
const edge=startTestBrowser('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-background-mode','--disable-extensions','--disable-sync','--remote-debugging-port=0','about:blank'],{windowsHide:true,stdio:'inherit'});
console.log(dir,edge.pid);
let socket,id=0,session;
const calls=new Map();
function call(method,params={},sessionId=session){
 return new Promise((ok,fail)=>{
   calls.set(++id,r=>r.error?fail(Error(JSON.stringify(r.error))):ok(r.result));
   socket.send(JSON.stringify({id,method,params,sessionId}));
 });
}
async function evaluate(expression){
 const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
 if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'eval');
 return r.result.value
}
async function wait(expression){
 for(let i=0;i<220;i++){if(await evaluate(expression))return;await delay(200)}
 throw Error(await evaluate('document.body.innerText'))
}
const file='water/shaders/river-water.frag.c',src=readFileSync(file,'utf8');
let changed=false;
try{
 let port,path;
 for(let i=0;i<100&&!path;i++){try{[port,path]=readFileSync(dir+'/DevToolsActivePort','utf8').trim().split(/\r?\n/)}catch{await delay(120)}}
 socket=new WebSocket('ws://127.0.0.1:'+port+path);
 socket.on('message',data=>{const r=JSON.parse(data);if(r.id){calls.get(r.id)?.(r);calls.delete(r.id)}else if(r.method==='Runtime.exceptionThrown')console.log(r.params.exceptionDetails.exception?.description)});
 await once(socket,'open');
 const page=(await call('Target.getTargets')).targetInfos.find(t=>t.type==='page');
 session=(await call('Target.attachToTarget',{targetId:page.targetId,flatten:true})).sessionId;
 await call('Runtime.enable');
 await call('Emulation.setDeviceMetricsOverride',{width:960,height:600,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
 await delay(1500);await wait('window.lab?.info.version>0');
 if(process.argv.includes('--full')){
 const result=await evaluate('lab.measure()'); console.log(result);
 writeFileSync('proof/city.json',JSON.stringify(result,null,2));
 }else{
 mkdirSync('proof',{recursive:true});
 async function shot(name){
 await delay(320);
 const r=await call('Page.captureScreenshot',{format:'png'});
 writeFileSync('proof/'+name+'.png',Buffer.from(r.data,'base64'));
 }
 const info=()=>evaluate('lab.info');
 const initial=await info(); console.log(initial);
 for(const [i,n] of ['bridge','river','lawn','park'].entries())for(const m of [0,1]){
 await evaluate('document.querySelectorAll("button")['+i+'].click();document.querySelectorAll("button")['+(4+m)+'].click()');
 await shot(n+(m?'-after':'-before'));
 }
 await evaluate('document.querySelectorAll("button")[0].click()');
 if(process.argv.includes('--edit')){
 changed=true;
 writeFileSync(file,src.replace('vec4(water, full)','vec4(water * vec3(0.26, 1.74, 0.58), full)'));
 await wait('lab.info.version>1');await shot('edit');console.log(await info());
 writeFileSync(file,src+'\nINVALID_SHADER\n');
 await wait('document.querySelector("pre").className==="bad"');await shot('error');console.log(await info());
 writeFileSync(file,src);changed=false;
 await wait('lab.info.version>2');await shot('restored');
 for(const [path,needle,replacement] of [
 ['water/river-wave-motion.mts','0.178, 0.055','0.128, 0.055'],
 ['grass/city-grass.mts','1.14+.47','1.71+.47']]){
   const before=readFileSync(path,'utf8'),after=before.replace(needle,replacement),version=(await info()).version;
   if(before===after)throw Error('Test marker missing');
   try{
     writeFileSync(path,after);await wait('lab.info.version>'+version);
     if((await info()).id!==initial.id)throw Error('geometry changed');
   }finally{if(readFileSync(path,'utf8')===after)writeFileSync(path,before)}
   await wait('lab.info.version>'+(version+1));
 }
 if((await info()).id!==initial.id)throw Error('geometry changed');
 }
 }
 console.log(await evaluate('lab.info'),await evaluate('document.body.innerText'));
}finally{
 if(changed)writeFileSync(file,src);
 if(socket?.readyState===1)socket.send(JSON.stringify({id:++id,method:'Browser.close'}));
 for(let i=0;i<8&&edge.exitCode===null;i++)await delay(100);
 await stopTestBrowser(edge);
 socket?.terminate();server.closeAllConnections();server.close();
 console.log('Profile closure verified');
 try{rmSync(dir,{recursive:true,maxRetries:3})}catch{}
}
