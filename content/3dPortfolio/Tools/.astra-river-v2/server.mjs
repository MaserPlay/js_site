import http from 'node:http';
import {readFileSync as read,writeFileSync,statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
import {sample} from './sample.mjs';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const city='../../Public/',three='../../../../node_modules/three/',model=process.argv.includes('--full')?read(city+'exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/city.glb'):sample();
const paths={water:['water/shaders/river-water.frag.c','water/river-wave-motion.mts','water/river-wave-geometry.mts','water/city-river-water.mts'],grass:['grass/city-grass.mts']};
let last='',rev=0,source='',error='';
function refresh(){
 try{
 const key=Object.values(paths).flat().map(f=>statSync(f).mtimeMs).join('/');
 if(last!==key){
 last=key;
 const input=read(paths.water[0],'utf8');
 if(input!==source){
 const r=spawnSync(process.env.SHADER_PRECOMPILER||process.cwd()+'/ShaderPrecompiler.exe',
 ['-stdin','-stdout','-ol','GLES','-st','FRAGMENT','-ct','GLSLANG'],{input,encoding:'utf8',timeout:10000,windowsHide:true});
 if(r.error)throw r.error;
 const out=r.stdout.replaceAll('\r\n','\n'),prefix='#version 300 es\nprecision mediump float;';
 if(r.status||r.stderr.trim()||!out.startsWith(prefix)||/ERROR|WARNING|FATAL/.test(out)||!['in vec3 vRiverWorld;','in vec3 vRiverEye;','uniform float riverTime;','uniform vec2 riverAcrossX;','out vec4 riverColor;'].every(d=>out.includes(d))||!out.includes('void main()'))throw Error((r.stderr+out).slice(0,1500));
 writeFileSync('water/shaders/river-water.generated.mts','// Generated from river-water.frag.c by ShaderPrecompiler v0.2. Do not edit.\nexport const riverWaterFragment = '+JSON.stringify(out.slice(prefix.length).trim())+';\n');
 source=input;
 }
 rev++;
 error='';
 }
 }catch(e){error=String(e)}
 return JSON.stringify({rev,error,keys:Object.values(paths).flat().map(f=>{try{return statSync(f).mtimeMs}catch{return 0}})});
}
const fixed={'/utils/SkeletonUtils.js':three+'examples/jsm/utils/SkeletonUtils.js','/':'index.html','/preview.mjs':'preview.mjs','/three.module.js':three+'build/three.module.js','/three.core.js':three+'build/three.core.js','/loaders/GLTFLoader.js':three+'examples/jsm/loaders/GLTFLoader.js','/utils/BufferGeometryUtils.js':three+'examples/jsm/utils/BufferGeometryUtils.js'};
export const server=http.createServer((req,res)=>{
 if(req.headers.host!=='127.0.0.1:'+server.address().port||req.method!=='GET')return res.writeHead(403).end();
 const url=new URL(req.url,'http://127.0.0.1'),p=url.pathname;
 const send=(data,type='text/javascript')=>{res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(data)};
 try{
 if(p==='/state')return send(refresh(),'application/json');
 if(p==='/sample.glb')return send(model,'model/gltf-binary');
 if(Object.hasOwn(fixed,p))return send(read(fixed[p]),p==='/'?'text/html':'text/javascript');
 const m=p.match(/^\/(base|water|grass)\/((?:shaders\/)?(?:city-grass|lighting|city-quality|city-shadows|city-fog|city-river-water|river-wave-motion|river-wave-geometry|river-boat-route|river-boat-style|river-boat-surface|river-water.generated))\.mjs$/);
 if(!m)return res.writeHead(404).end();
 const f=m[2]+'.mts',local=m[1]+'/'+f;
 const file=m[1]==='base'&&(paths.water.includes('water/'+f)||f==='shaders/river-water.generated.mts')?'rollback/'+f:paths.water.includes(local)||paths.grass.includes(local)||local==='water/shaders/river-water.generated.mts'?local:city+f;
 const result=ts.transpileModule(read(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},reportDiagnostics:true});
 if(result.diagnostics.length)throw Error(result.diagnostics[0].messageText);
 return send(result.outputText.replace(/(from ["'][^"']+\.mjs)(["'])/g,'$1'+url.search+'$2'));
 }catch(e){send('throw Error('+JSON.stringify(String(e))+')')}
});
server.listen(Number(process.env.LAB_PORT||41740),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port,model.length,refresh()));
