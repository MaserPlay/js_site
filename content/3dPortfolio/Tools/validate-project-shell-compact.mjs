/** Independent raw accessor and real GLTFLoader audit for compact shell alternatives. */
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {MeshoptDecoder} from 'meshoptimizer';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder as ThreeDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
const stable=o=>Array.isArray(o)?o.map(stable):o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canon=o=>JSON.stringify(stable(o));
const ncomp={SCALAR:1,VEC2:2,VEC3:3,VEC4:4},csize={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
await MeshoptDecoder.ready;
function read(file){
 const data=readFileSync(file),n=data.readUInt32LE(12),doc=JSON.parse(data.toString('utf8',20,20+n)),bin=data.subarray(28+n),cache=new Map();
 function view(i){
  if(cache.has(i))return cache.get(i);
  const v=doc.bufferViews[i],e=v.extensions?.EXT_meshopt_compression;let bytes;
  if(e){const decoded=new Uint8Array(e.count*e.byteStride);MeshoptDecoder.decodeGltfBuffer(decoded,e.count,e.byteStride,bin.subarray(e.byteOffset??0,(e.byteOffset??0)+e.byteLength),e.mode,e.filter??'NONE');bytes=Buffer.from(decoded);}
  else{assert.equal(v.buffer,0);bytes=bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);}
  assert.equal(bytes.length,v.byteLength);cache.set(i,bytes);return bytes;
 }
 function raw(i){
  const a=doc.accessors[i],width=ncomp[a.type]*csize[a.componentType];assert(!a.sparse);
  const data=a.bufferView===undefined?Buffer.alloc(a.count*width):view(a.bufferView);
  assert.equal(data.length,a.count*width);return {a,data,width};
 }
 function images(){return (doc.images??[]).map(img=>canon({...img,bufferView:hash(view(img.bufferView))})).sort();}
 function texture(i){
  const t=structuredClone(doc.textures[i]),image=i=>({...doc.images[i],bufferView:hash(view(doc.images[i].bufferView))});
  if(t.source!==undefined)t.source=image(t.source);
  if(t.sampler!==undefined)t.sampler=doc.samplers[t.sampler];
  if(t.extensions?.EXT_texture_webp)t.extensions.EXT_texture_webp.source=image(t.extensions.EXT_texture_webp.source);
  return t;
 }
 function material(i){
  const m=structuredClone(doc.materials[i]);
  function walk(o){for(const [k,v] of Object.entries(o)){if(k==='extras'||!v||typeof v!=='object')continue;
   if(k.endsWith('Texture')&&Number.isInteger(v.index))v.index=texture(v.index);else walk(v);
  }}
  walk(m);return canon(m);
 }
 return {data,doc,raw,images,material};
}
function ids(r,p){const {a,data,width}=r.raw(p.indices);assert.equal(a.type,'SCALAR');return Array.from({length:a.count},(_,i)=>width===2?data.readUInt16LE(i*2):data.readUInt32LE(i*4));}
function sameAttributes(a,p,b,q,offset=0){
 if(canon(Object.keys(p.attributes).sort())!==canon(Object.keys(q.attributes).sort()))return false;
 for(const [k,id] of Object.entries(p.attributes)){
  const x=a.raw(id),y=b.raw(q.attributes[k]);
  if(x.a.componentType!==y.a.componentType||x.a.type!==y.a.type||!!x.a.normalized!==!!y.a.normalized||offset+x.a.count>y.a.count||
    !x.data.equals(y.data.subarray(offset*y.width,(offset+x.a.count)*y.width)))return false;
 }
 if((p.targets?.length??0)!==(q.targets?.length??0))return false;
 for(let i=0;i<(p.targets?.length??0);i++){
  if(canon(Object.keys(p.targets[i]).sort())!==canon(Object.keys(q.targets[i]).sort()))return false;
  for(const [k,id] of Object.entries(p.targets[i])){
   const x=a.raw(id),y=b.raw(q.targets[i][k]);if(x.a.type!==y.a.type||x.a.componentType!==y.a.componentType||offset+x.a.count>y.a.count||!x.data.equals(y.data.subarray(offset*y.width,(offset+x.a.count)*y.width)))return false;
  }
 }
 return true;
}
globalThis.self=globalThis;globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class{constructor(type,init){Object.assign(this,init);this.type=type}};
const {projectContactBounds}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-project-contact-shadows.mjs');
const loader=new GLTFLoader().setMeshoptDecoder(ThreeDecoder);
const load=r=>loader.parseAsync(r.data.buffer.slice(r.data.byteOffset,r.data.byteOffset+r.data.byteLength),'');
const source=resolve(process.argv[2]),output=resolve(process.argv[3]);const rows=JSON.parse(readFileSync(join(output,'report.json'),'utf8'));
for(const row of rows){
 const a=read(join(source,row.file)),b=read(join(output,row.candidate));
 assert.equal(hash(a.data),row.sourceSha256);assert.equal(hash(b.data),row.sha256);
 assert.deepEqual(a.images(),b.images());assert.deepEqual(a.doc.nodes,b.doc.nodes);
 assert.equal(a.doc.meshes.length,b.doc.meshes.length);
 let triangles=0,vertices=0,accessors=0;
 for(let i=0;i<a.doc.meshes.length;i++){
  const {primitives:orig,...origMeta}=a.doc.meshes[i],{primitives:packed,...packedMeta}=b.doc.meshes[i];assert.deepEqual(origMeta,packedMeta);
  const used=new Set();
  for(const p of packed){
   const sources=p.extras?.sourceNodes??[p.extras?.sourceNode];
   let vertex=0,index=0,idx=ids(b,p);
   for(const name of sources){
    const match=orig.find(q=>!used.has(q)&&q.extras?.sourceNode===name&&(q.mode??4)===(p.mode??4)&&a.material(q.material)===b.material(p.material)&&sameAttributes(a,q,b,p,vertex)
     &&ids(a,q).every((v,i)=>idx[index+i]===v+vertex));
    assert(match,'No equivalent primitive '+row.file+' '+name);
    used.add(match);vertex+=a.raw(match.attributes.POSITION).a.count;index+=a.raw(match.indices).a.count;accessors+=Object.keys(match.attributes).length+1;
   }
   assert.equal(vertex,b.raw(p.attributes.POSITION).a.count);assert.equal(index,idx.length);vertices+=vertex;triangles+=idx.length/3;
  }
  assert.equal(used.size,orig.length,'Missing primitive');
 }
 assert.equal(triangles,row.triangles);
 const start=performance.now();const old=await load(a);const oldLoad=performance.now()-start;
 const start2=performance.now();const fresh=await load(b);const newLoad=performance.now()-start2;
 const box=scene=>new T.Box3().setFromObject(scene);
 assert(box(old.scene).equals(box(fresh.scene)),'Box mismatch');
 const oldContact=projectContactBounds(old.scene),newContact=projectContactBounds(fresh.scene);
 assert(oldContact.equals(newContact),'Contact-shadow bounds mismatch');
 console.log(JSON.stringify({file:row.file,triangles,vertices,accessors,images:a.images().length,oldLoad,newLoad,draws:[row.sourcePrimitives,row.resultPrimitives],gzipBefore:row.gzipBefore,gzipAfter:row.gzipAfter,verified:true}));
}
