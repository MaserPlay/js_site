/** Lossless project-shell alternatives: geometry attributes and texture bytes
 * are exact; combine only same opaque material and compatible indexed layout.
 * Source GLBs are never touched. */
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import {buildPart} from './split-city-startup.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),align=n=>(n+3)&~3;
const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4},sizes={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
export function parseGLB(asset){
 const n=asset.readUInt32LE(12);
 if(asset.toString('ascii',0,4)!=='glTF'||asset.readUInt32LE(4)!==2||asset.readUInt32LE(8)!==asset.length||asset.toString('ascii',16,20)!=='JSON'||asset.readUInt32LE(24+n)!==0x004e4942)throw Error('Not a GLB');
 return [JSON.parse(asset.toString('utf8',20,20+n)),asset.subarray(28+n)];
}
function opaque(p,doc){
 const m=doc.materials[p.material];
 return !!m&&(!m.alphaMode||m.alphaMode==='OPAQUE')&&!m.extensions?.KHR_materials_transmission?.transmissionFactor&&
 !p.extensions&&(p.mode??4)===4&&p.indices!==undefined&&p.attributes.POSITION!==undefined&&p.attributes.NORMAL!==undefined&&
 Object.keys(p.extras??{}).every(k=>k==='sourceNode')&&Object.keys(p.attributes).every(k=>/^(POSITION|NORMAL|TEXCOORD_\d+|COLOR_0|TANGENT)$/.test(k));
}
export async function packProjectShell(asset){
 await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
 const [doc,bin]=parseGLB(asset);
 if(doc.buffers.length!==1||doc.animations?.length||doc.skins?.length||doc.scenes.length!==1||
 doc.buffers[0].uri||doc.bufferViews.some(v=>v.buffer!==0||v.extensions))throw Error('Unsupported shell graph');
 const report={sourcePrimitives:0,resultPrimitives:0,mergedGroups:0,exactAccessors:0,compressedViews:0,triangles:0};
 let physical=bin.length,virtual=0;
 const payloads=[{offset:0,data:bin}];
 const rawViews=new Map();
 function raw(id){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],stride=sizes[a.componentType]*components[a.type];
  if(!stride||a.sparse)throw Error('Unsupported accessor layout '+id);
  if(a.bufferView===undefined)return {a,v:undefined,bytes:Buffer.alloc(a.count*stride),stride};
  if(v.byteStride&&v.byteStride!==stride||a.byteOffset&&a.byteOffset!==0||v.byteLength!==a.count*stride)throw Error('Unsupported accessor layout '+id);
  const bytes=rawViews.get(a.bufferView)??bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);
  if(bytes.length!==v.byteLength)throw Error('Invalid accessor bytes');
  return {a,v,bytes,stride};
 }
 function rawAppend(data,type,componentType,count,normalized=false,min,max,target){
  // Preserve implicit-zero morph targets without allocating a transmitted stream.
  const zero=data.every(b=>b===0);
  const id=zero?undefined:doc.bufferViews.push({buffer:0,byteOffset:0,byteLength:data.length,...(target?{target}:{})})-1;
  if(id!==undefined)rawViews.set(id,data);
  return doc.accessors.push({...(id!==undefined?{bufferView:id}:{}),componentType,type,count,...(normalized?{normalized:true}:{}),...(min?{min,max}:{})})-1;
 }
 for(const mesh of doc.meshes){
  report.sourcePrimitives+=mesh.primitives.length;
  const groups=new Map();
  for(const p of mesh.primitives){
   if(!opaque(p,doc))continue;
   const layout=attrs=>Object.entries(attrs).sort().map(([k,id])=>{const {a}=raw(id);return [k,a.type,a.componentType,!!a.normalized]});
   if(p.targets?.length&&(!Array.isArray(mesh.weights)||p.targets.length!==mesh.weights.length||p.targets.some(t=>Object.keys(t).some(k=>!['POSITION','NORMAL','TANGENT'].includes(k)))))continue;
   const key=JSON.stringify([p.material,layout(p.attributes),(p.targets??[]).map(layout)]);
   const arr=groups.get(key)??[];arr.push(p);groups.set(key,arr);
  }
  const replaced=new Map();
  for(const ps of groups.values()){
   if(ps.length<2)continue;
   // Keep the same contact-shadow bounds logic intact. It tests local Y extents
   // per primitive; merging dissimilar vertical extents changes that result.
   const bounds=p=>{const a=doc.accessors[p.attributes.POSITION];return a.min&&a.max&&a.min[1]<=.75&&a.max[1]>=1.25&&a.max[1]-a.min[1]>=1.1;};
   const byBounds=[ps.filter(bounds),ps.filter(p=>!bounds(p))];
   for(const parts of byBounds){
    if(parts.length<2)continue;
    const count=parts.reduce((n,p)=>n+doc.accessors[p.attributes.POSITION].count,0);
    // A union of short pieces could otherwise accidentally become a wall.
    const ys=parts.map(p=>doc.accessors[p.attributes.POSITION]);
    const minY=Math.min(...ys.map(a=>a.min[1])),maxY=Math.max(...ys.map(a=>a.max[1]));
    if(!bounds(parts[0])&&minY<=.75&&maxY>=1.25&&maxY-minY>=1.1)continue;
    const mergeAttrs=get=>{const attrs={};
    for(const k of Object.keys(get(parts[0]))){
     const src=parts.map(p=>raw(get(p)[k])),a=src[0].a;
     if(src.some(x=>x.a.count!==doc.accessors[parts[src.indexOf(x)].attributes.POSITION].count))throw Error('Attribute count mismatch');
     let min,max;
     if(src.every(x=>Array.isArray(x.a.min)&&Array.isArray(x.a.max))){
      min=a.min.map((_,i)=>Math.min(...src.map(x=>x.a.min[i])));max=a.max.map((_,i)=>Math.max(...src.map(x=>x.a.max[i])));
     }
     attrs[k]=rawAppend(Buffer.concat(src.map(x=>x.bytes)),a.type,a.componentType,count,a.normalized,min,max,34962);
    }
    return attrs;};
    const attrs=mergeAttrs(p=>p.attributes),targets=parts[0].targets?.map((_,i)=>mergeAttrs(p=>p.targets[i]));
    const indexCount=parts.reduce((n,p)=>n+doc.accessors[p.indices].count,0),stride=count<=65535?2:4,out=Buffer.alloc(indexCount*stride);
    let offset=0,vertex=0;
    for(const p of parts){
     const {a,bytes,stride:oldStride}=raw(p.indices);
     if(a.type!=='SCALAR'||a.count%3||![2,4].includes(oldStride))throw Error('Invalid index stream');
     const vertices=doc.accessors[p.attributes.POSITION].count;
     for(let i=0;i<a.count;i++){
      const v=oldStride===2?bytes.readUInt16LE(i*2):bytes.readUInt32LE(i*4);
      if(v>=vertices)throw Error('Index out of range');
      if(stride===2)out.writeUInt16LE(v+vertex,offset*2);else out.writeUInt32LE(v+vertex,offset*4);
      offset++;
     }
     vertex+=vertices;
    }
    const sources=parts.map(p=>p.extras?.sourceNode).filter(Boolean);
    replaced.set(parts[0],{attributes:attrs,indices:rawAppend(out,'SCALAR',stride===2?5123:5125,indexCount,false,undefined,undefined,34963),material:parts[0].material,...(targets?{targets}:{}),...(sources.length?{extras:{sourceNode:sources[0],sourceNodes:sources}}:{})});
    for(const p of parts.slice(1))replaced.set(p,null);
    report.mergedGroups++;
   }
  }
  mesh.primitives=mesh.primitives.flatMap(p=>replaced.has(p)?(replaced.get(p)?[replaced.get(p)]:[]):[p]);
  report.resultPrimitives+=mesh.primitives.length;
  report.triangles+=mesh.primitives.reduce((sum,p)=>sum+doc.accessors[p.indices].count/3,0);
 }
 // Compress every live accessor. Other views (images) retain their exact
 // payloads. INDICES mode preserves index bytes, not just triangle winding.
 const used=new Set();
 for(const mesh of doc.meshes)for(const p of mesh.primitives){
  for(const id of Object.values(p.attributes))used.add(id);
  for(const target of p.targets??[])for(const id of Object.values(target))used.add(id);
  if(p.indices!==undefined)used.add(p.indices);
 }
 const seen=new Map();
 for(const id of used){
  const originalAccessor=doc.accessors[id];
  // Implicit zero morph targets and sparse streams remain byte-exact, unchanged.
  if(originalAccessor.bufferView===undefined||originalAccessor.sparse)continue;
  if(seen.has(originalAccessor.bufferView)){report.exactAccessors++;continue;}
  const {a,v,bytes,stride}=raw(id);
  const mode=a.type==='SCALAR'&&[2,4].includes(stride)?'INDICES':'ATTRIBUTES';
  if(mode==='ATTRIBUTES'&&stride%4)throw Error('Unsupported stride');
  const prior=seen.get(a.bufferView);
  if(prior){report.exactAccessors++;continue;}
  const encoded=Buffer.from(MeshoptEncoder.encodeGltfBuffer(bytes,a.count,stride,mode,0));
  const decoded=new Uint8Array(bytes.length);MeshoptDecoder.decodeGltfBuffer(decoded,a.count,stride,encoded,mode,'NONE');
  if(!Buffer.from(decoded).equals(bytes))throw Error('Nonexact compression');
  report.exactAccessors++;report.compressedViews++;
  physical=align(physical);virtual=align(virtual);
  payloads.push({offset:physical,data:encoded});
  const bufferView=a.bufferView;
  doc.bufferViews[bufferView]={buffer:1,byteOffset:virtual,byteLength:bytes.length,...(v.target?{target:v.target}:{}),extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:physical,byteLength:encoded.length,byteStride:stride,count:a.count,mode}}};
  seen.set(bufferView,true);physical+=encoded.length;virtual+=bytes.length;
 }
 const data=Buffer.alloc(align(physical));
 for(const {offset,data:buf} of payloads)buf.copy(data,offset);
 doc.buffers[0].byteLength=data.length;doc.buffers.push({byteLength:virtual,extensions:{EXT_meshopt_compression:{fallback:true}}});
 doc.extensionsUsed=[...new Set([...(doc.extensionsUsed??[]),'EXT_meshopt_compression'])];
 doc.extensionsRequired=[...new Set([...(doc.extensionsRequired??[]),'EXT_meshopt_compression'])];
 const packed=buildPart(doc,data,doc.scenes[0].nodes);
 return {packed,report};
}
if(process.argv[2]){
 const source=resolve(process.argv[2]),output=resolve(process.argv[3]);if(existsSync(output))throw Error('Choose new output directory');
 mkdirSync(output,{recursive:true});const rows=[];
 for(const file of readdirSync(source).filter(f=>f.endsWith('.shell.glb'))){
  const original=readFileSync(join(source,file)),{packed,report}=await packProjectShell(original);
  const candidate=file.replace(/\.glb$/,file.startsWith('QuickVox')?'.compact-v2.glb':'.compact-v1.glb');
  const row={file,candidate,sourceSha256:sha(original),sha256:sha(packed),before:original.length,after:packed.length,gzipBefore:gzipSync(original).length,gzipAfter:gzipSync(packed).length,...report};
  rows.push(row);writeFileSync(join(output,candidate),packed,{flag:'wx'});console.log(JSON.stringify(row));
 }
 writeFileSync(join(output,'report.json'),JSON.stringify(rows,null,2));
}
