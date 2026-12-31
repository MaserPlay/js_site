// Isolated raw HTTP comparison. Usage: node content/3dPortfolio/Tools/profile-city-brotli.mjs OLD_BUILD NEW_BUILD
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
const [before,after]=process.argv.slice(2);
if(!before||!after)throw Error('Provide two existing generated build directories');
const relative='exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/chunks-v3/city-core.lawn.glb';
const serverCode="const http=require('node:http'),listen=http.Server.prototype.listen;http.Server.prototype.listen=function(p,...args){if(p!==3000)return listen.call(this,p,...args);this.once('listening',()=>console.log('CITY_TEST_PORT:'+this.address().port));return listen.call(this,0,'127.0.0.1',...args)};require('./index.js')";
const rawGet=(port,url,headers={},method='GET')=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port,path:url,headers,method},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));});
  req.on('error',reject);req.setTimeout(15000,()=>req.destroy(Error('HTTP timeout')));req.end();
});
async function run(dir){
  const root=path.resolve(dir),versions=JSON.parse(await fs.readFile(path.join(root,'content/3dPortfolio/Server/asset-versions.json'),'utf8')),sha=versions[relative];
  assert(/^[a-f0-9]{64}$/.test(sha));
  const server=spawn(process.execPath,['-e',serverCode],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});let logs='';server.stdout.on('data',d=>logs+=d);server.stderr.on('data',d=>logs+=d);
  try{
    let port;for(let i=0;i<80;i++){const m=logs.match(/CITY_TEST_PORT:(\d+)/);if(m){port=Number(m[1]);break;}if(server.exitCode!==null)throw Error(logs);await delay(100);}
    assert(port,'isolated loopback server available');
    const url='/content/3dPortfolio/Public/'+relative+'?v='+sha,headers={'Accept-Encoding':'gzip, deflate, br, zstd'};
    const r=await rawGet(port,url,headers);assert.equal(r.status,200);assert.equal(r.headers['content-encoding'],'br');
    const decoded=zlib.brotliDecompressSync(r.body);assert.equal(createHash('sha256').update(decoded).digest('hex'),sha);assert.match(r.headers.vary,/Accept-Encoding/i);
    return {root,sha,wireBytes:r.body.length,decodedBytes:decoded.length,encoding:r.headers['content-encoding'],length:r.headers['content-length'],type:r.headers['content-type'],etag:r.headers.etag,vary:r.headers.vary,cache:r.headers['cache-control']};
  }finally{server.kill();await new Promise(resolve=>{if(server.exitCode!==null)resolve();else{server.once('exit',resolve);setTimeout(resolve,1500).unref();}});}
}
const old=await run(before),next=await run(after);assert.equal(old.sha,next.sha);assert.equal(old.etag,next.etag);assert.equal(Number(next.length),next.wireBytes);assert(next.wireBytes<old.wireBytes);console.log(JSON.stringify({old,next,saved:old.wireBytes-next.wireBytes,percent:100*(old.wireBytes-next.wireBytes)/old.wireBytes},null,2));
