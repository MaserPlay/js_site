import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
const require = createRequire(import.meta.url);
const { startTestBrowser, stopTestBrowser } = require('./city-browser-runner.cjs');
const ejs = require('ejs');
const root = process.cwd();
const template = await fs.readFile('content/3dPortfolio/index.ejs', 'utf8');
const css = await fs.readFile('content/3dPortfolio/Public/city.css', 'utf8');
const translations = JSON.parse(await fs.readFile('locales/ru.json', 'utf8'));
const markup = template.match(/<aside id="city-camera-guide"[\s\S]*?<\/aside>\s*<div id="city-touch-controls"[\s\S]*?<\/div>/)[0];
const guide = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(x => x[1].includes('const bindGuide ='))[0];
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script></head><body><canvas id="canvas"></canvas><div id="city-loading" data-state="ready"></div><details id="city-settings"></details>${ejs.render(markup,{__:key=>translations[key]??key})}${guide}<script type="module">
import { PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { installCityTouchControls } from '/controls.mjs';
const canvas=document.getElementById('canvas');
const camera=new PerspectiveCamera(75,innerWidth/innerHeight);
camera.position.set(8,6,10);
const orbit=new OrbitControls(camera,canvas);
orbit.update();
installCityTouchControls(orbit,{canInteractOverview:true},document,()=>{});
window.snapshot=()=>{const b=document.querySelector('[data-touch-mode]'),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {mode:b.dataset.touchMode, label:b.innerText, center:{x,y},hit:document.elementFromPoint(x,y)?.closest('button')===b,position:camera.position.toArray(),target:orbit.target.toArray(),guide:document.getElementById('city-camera-guide').dataset.collapsed};};
</script></body></html>`;
const server=createServer(async(req,res)=>{
  try {
    if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
    let file;
    if(req.url==='/controls.mjs')file=path.join(root,'node_modules/.city-tests/content/3dPortfolio/Public/city-touch-controls.mjs');
    else if(req.url.startsWith('/three/')) {
      file=path.resolve(root,'node_modules/three',req.url.slice('/three/'.length));
      if(!file.startsWith(path.resolve(root,'node_modules/three')+path.sep))throw Error('invalid path');
    }
    if(!file){res.statusCode=404;return res.end();}
    res.setHeader('Content-Type','text/javascript');res.end(await fs.readFile(file));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'city-browser-profile-touch-'));
let child,ws;
try {
  child=startTestBrowser('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[`--user-data-dir=${profile}`,'--remote-debugging-port=0','--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--disable-extensions','--no-default-browser-check','about:blank'],{stdio:['ignore','pipe','pipe'],timeoutMs:90000});
  let endpoint;
  for(let i=0;i<75&&!endpoint;i++){try{const port=+(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];endpoint=(await(await fetch('http://127.0.0.1:'+port+'/json/version')).json()).webSocketDebuggerUrl;}catch{await delay(150);}}
  assert(endpoint,'browser failed to launch');
  ws=new WebSocket(endpoint);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0;const pending=new Map();ws.onmessage=e=>{const x=JSON.parse(e.data);const p=pending.get(x.id);if(p){pending.delete(x.id);x.error?p.reject(Error(JSON.stringify(x.error))):p.resolve(x.result);}};
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params,sessionId}));});
  const target=(await send('Target.createTarget',{url:'about:blank'})).targetId;
  const sid=(await send('Target.attachToTarget',{targetId:target,flatten:true})).sessionId;
  const s=(m,p={})=>send(m,p,sid);
  await s('Page.enable');await s('Runtime.enable');
  await s('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  const evalValue=async expression=>(await s('Runtime.evaluate',{expression,returnByValue:true})).result.value;
  for(const [width,height] of [[390,844],[844,390],[320,640]]){
    await s('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await s('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
    let a;for(let i=0;i<60&&!a;i++){a=await evalValue('window.snapshot?.()');if(!a)await delay(100);}
    assert(a,'fixture did not start');assert(a.hit);assert.equal(a.mode,'rotate');
    const touch=async(type,pts)=>s('Input.dispatchTouchEvent',{type,touchPoints:pts});
    const tap=async p=>{await touch('touchStart',[p]);await touch('touchEnd',[]);await delay(100);};
    const drag=async()=>{const x=width/2,y=height/2;await touch('touchStart',[{x,y}]);await touch('touchMove',[{x:x+40,y:y+15}]);await touch('touchEnd',[]);await delay(100);};
    await drag();let b=await evalValue('window.snapshot()');assert.notDeepEqual(b.position,a.position);assert.deepEqual(b.target,a.target);
    await tap(b.center);let c=await evalValue('window.snapshot()');assert(c.hit);assert.equal(c.mode,'pan');assert.notEqual(c.label,b.label);
    await drag();let d=await evalValue('window.snapshot()');assert.notDeepEqual(d.target,c.target);
    await tap(d.center);let e=await evalValue('window.snapshot()');assert.equal(e.mode,'rotate');assert.equal(e.label,a.label);
    const guideCenter=await evalValue('(()=>{const r=document.getElementById("city-camera-guide-toggle").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    await tap(guideCenter);const expanded=await evalValue('window.snapshot()');assert.notEqual(expanded.guide,e.guide);
    console.log(width+'x'+height+': first tap after orbit, pan drag, reverse tap, guide toggling PASS');
  }
  await send('Target.closeTarget',{targetId:target});
} finally {
  ws?.close();if(child)await stopTestBrowser(child);server.close();
  const resolved=path.resolve(profile);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));assert(path.basename(resolved).startsWith('city-browser-profile-touch-'));
  await fs.rm(resolved,{recursive:true,force:true});
}
