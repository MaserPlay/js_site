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
 mkdirSync('proof',{recursive:true});
 await evaluate("document.querySelector('nav').hidden=true;document.querySelector('nav').style.display='none';document.querySelector('pre').style.display='none'");
 for(const i of [1,0])for(const t of [12,14,16])for(const m of [0,1]){
 const info=await evaluate(`{const b=document.querySelectorAll('button'),slider=document.querySelector('input');b[${i}].click();b[${4+m}].click();slider.value=${t};slider.oninput();lab.info}`);
 if(info.time!==t||info.view!==i||info.mode!==m||info.error)throw Error(JSON.stringify(info));
 await delay(240);
 const r=await call('Page.captureScreenshot',{format:'png'});
 writeFileSync('proof/'+(i?'top':'bridge')+'-'+t+'-'+(m?'new':'old')+'.png',Buffer.from(r.data,'base64'));
 }
 const stats=await evaluate('('+parity.toString()+')()');console.log(stats);
 writeFileSync('proof/validation.json',JSON.stringify(stats,null,2));
}finally{

 if(socket?.readyState===1)socket.send(JSON.stringify({id:++id,method:'Browser.close'}));
 for(let i=0;i<8&&edge.exitCode===null;i++)await delay(100);
 await stopTestBrowser(edge);
 socket?.terminate();server.closeAllConnections();server.close();
 console.log('Profile closure verified');
 try{rmSync(dir,{recursive:true,maxRetries:3})}catch{}
}
async function parity(){
 const T=await import('/three.module.js');
 const {riverLiftGLSL,riverVertexLift}=await import('/water/river-wave-motion.mjs');
 const gl=document.createElement('canvas').getContext('webgl2');
 const prog=gl.createProgram();
 function attach(type,src){
 const sh=gl.createShader(type);gl.shaderSource(sh,'#version 300 es\nprecision highp float;\n'+src);gl.compileShader(sh);
 if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
 gl.attachShader(prog,sh);
 }
 attach(gl.VERTEX_SHADER,'uniform float riverTime; uniform vec3 cameraPosition; layout(location=0) in vec3 pt;layout(location=1) in float riverBankCoordinate;out float h;'+riverLiftGLSL+'\nvoid main(){h=riverLift(pt);gl_Position=vec4(pt,1.); }');
 attach(gl.FRAGMENT_SHADER,'out vec4 c;void main(){c=vec4(1.);}');
 gl.transformFeedbackVaryings(prog,['h'],gl.INTERLEAVED_ATTRIBS);gl.linkProgram(prog);
 if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
 gl.useProgram(prog);
 const pts=[],eye=new T.Vector3(-72,34,17);
 for(let z=-145;z<=60;z++)for(let i=-8;i<=8;i++)pts.push(-72+i*1.72,0,z,i/8);
 const input=new Float32Array(pts),out=new Float32Array(pts.length/4);
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,input,gl.STATIC_DRAW);
 for(let i=0;i<2;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i?1:3,gl.FLOAT,false,16,i*12)}
 const result=gl.createBuffer();gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,result);
 gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,out.byteLength,gl.STREAM_READ);
 gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,result);
 gl.uniform3fv(gl.getUniformLocation(prog,'cameraPosition'),eye.toArray());
 gl.enable(gl.RASTERIZER_DISCARD);let maxError=0,bankMax=0;const energy={};
 for(const t of [0,12,14,16,85,180]){
 gl.uniform1f(gl.getUniformLocation(prog,'riverTime'),t);
 gl.beginTransformFeedback(gl.POINTS);gl.drawArrays(gl.POINTS,0,out.length);gl.endTransformFeedback();
 gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,out);
 for(let i=0;i<out.length;i++){
 const pt=new T.Vector3().fromArray(input,i*4),b=input[i*4+3];
 maxError=Math.max(maxError,Math.abs(out[i]-riverVertexLift(pt,b,eye,t)));
 if(Math.abs(b)===1)bankMax=Math.max(bankMax,Math.abs(out[i]));
 if(Math.abs(b)<=.62&&pt.z>=7&&pt.z<34){
 const id=Math.floor((pt.x+81)/4.5)+'/'+Math.floor((pt.z-7)/4.5);
 (energy[id]??=[]).push(out[i]**2);
 }
 }
 }
 const rms=Object.values(energy).map(a=>Math.sqrt(a.reduce((a,b)=>a+b)/a.length));
 const stats={samples:out.length*6,maxError,bankMax,quiet:Math.min(...rms),active:Math.max(...rms),error:gl.getError()};
 if(!(maxError<.00005)||bankMax||stats.error)throw Error(JSON.stringify(stats));
 return stats;
}
