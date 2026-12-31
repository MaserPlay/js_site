// Optional, audited RGB-palette repacker for the v3 visual chunks. Original geometry/collision stays untouched.
// Vertex positions/normals and triangle winding are preserved; colors use normalized UINT16
// with at most 0.5/65535 linear error. Untextured opaque building primitives only.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { buildPart } from './split-city-startup.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const align=n=>(n+3)&~3;
const architecture=/^(?:Infill v\d+ •|URBAN|Urban district|Skyline v\d+|Street v\d+.*building|CIVIC)/i;
const detail=/plant|road_(?:trunk|leaf|grass|weed|seed)|river_(?:trunk|leaf)|petal|mulch/i;
function stable(o){return Array.isArray(o)?o.map(stable):o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;}
function parse(asset){if(asset.toString('ascii',0,4)!=='glTF'||asset.readUInt32LE(8)!==asset.length)throw Error('invalid GLB');const n=asset.readUInt32LE(12);return[JSON.parse(asset.toString('utf8',20,20+n)),asset.subarray(28+n)];}
const componentBytes={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
export async function combine(asset){
 await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
 const [doc,binary]=parse(asset);
 if(doc.buffers.length!==2||!doc.buffers[1].extensions?.EXT_meshopt_compression?.fallback||doc.animations?.length||doc.skins?.length||doc.scenes.length!==1)throw Error('Unexpected static chunk schema');
 const rootUsers=new Map();
 for(const n of doc.nodes){if(n.mesh!==undefined){const users=rootUsers.get(n.mesh)??[];users.push(n);rootUsers.set(n.mesh,users);}}
 const decoded=new Map(),payloads=[{offset:0,buf:binary}];
 let physical=binary.length,virtual=doc.buffers[1].byteLength;
 function bytes(id){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],ext=v.extensions?.EXT_meshopt_compression;
  if(a.sparse||!components[a.type]||!componentBytes[a.componentType])throw Error('Unsupported accessor');
  let raw=decoded.get(a.bufferView);
  if(!raw){if(ext){raw=new Uint8Array(ext.count*ext.byteStride);MeshoptDecoder.decodeGltfBuffer(raw,ext.count,ext.byteStride,binary.subarray(ext.byteOffset??0,(ext.byteOffset??0)+ext.byteLength),ext.mode,ext.filter??'NONE');}else{if(v.buffer!==0)throw Error('Missing compressed stream');raw=binary.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);}decoded.set(a.bufferView,raw);}
  const width=components[a.type]*componentBytes[a.componentType], stride=v.byteStride??ext?.byteStride??width,offset=a.byteOffset??0;
  if(offset+(a.count-1)*stride+width>raw.length)throw Error('Accessor range invalid');
  return {a,raw,width,stride,offset};
 }
 function append(raw,count,stride,mode,componentType,type,normalized=false,min,max){
  const packed=Buffer.from(MeshoptEncoder.encodeGltfBuffer(raw,count,stride,mode,0));const verification=new Uint8Array(raw.length);
  MeshoptDecoder.decodeGltfBuffer(verification,count,stride,packed,mode,'NONE');
  if(mode==='ATTRIBUTES'&&!Buffer.from(verification).equals(Buffer.from(raw)))throw Error('Nonexact attribute re-encode');
  if(mode==='TRIANGLES'){const orig=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),out=new DataView(verification.buffer);const get=(v,i)=>stride===2?v.getUint16(i*2,true):v.getUint32(i*4,true);for(let i=0;i<count;i+=3){const a=[0,1,2].map(j=>get(orig,i+j)),b=[0,1,2].map(j=>get(out,i+j));if(![0,1,2].some(k=>a.every((v,j)=>v===b[(j+k)%3])))throw Error('Triangle topology changed');}}
  physical=align(physical); virtual=align(virtual); payloads.push({offset:physical,buf:packed});
  const view={buffer:1,byteOffset:virtual,byteLength:raw.length,target:mode==='TRIANGLES'?34963:34962,extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:physical,byteLength:packed.length,byteStride:stride,count,mode}}};
  if(mode==='ATTRIBUTES'&&stride!==components[type]*componentBytes[componentType])view.byteStride=stride;
  const bv=doc.bufferViews.push(view)-1;
  const a={bufferView:bv,count,componentType,type,...(normalized?{normalized:true}:{}),...(min?{min,max}:{})};
  physical+=packed.length;virtual+=raw.length;return doc.accessors.push(a)-1;
 }
 const report={groups:0,drawReduction:0,triangles:0,mergedVertices:0,weldedVertices:0,attributeDecodedBytesBefore:0,attributeDecodedBytesAfter:0,examples:[]};
 for(const [meshId,users] of rootUsers){
  if(!users.every(n=>architecture.test(n.name??'')&&!n.skin&&!n.weights&&!n.extensions&&!n.children?.length))continue;
  const mesh=doc.meshes[meshId];const groups=new Map();
  for(const p of mesh.primitives){
   const mat=doc.materials[p.material],pos=doc.accessors[p.attributes.POSITION],normal=doc.accessors[p.attributes.NORMAL];
   if(!mat||detail.test(mat.name??'')||p.targets||p.extensions||p.mode!==undefined&&p.mode!==4||
    mat.alphaMode&&mat.alphaMode!=='OPAQUE'||mat.extensions||mat.emissiveFactor?.some(x=>x!==0)||
    /Texture/.test(JSON.stringify(mat))||!normal||pos.componentType!==5126||pos.type!=='VEC3'||normal.type!=='VEC3'||
    p.indices===undefined||p.attributes.COLOR_0!==undefined||Object.keys(p.attributes).some(k=>! /^(POSITION|NORMAL|TEXCOORD_\d+)$/.test(k)))continue;
   const {name,extras,...settings}=structuredClone(mat);
   const pp=settings.pbrMetallicRoughness??{};settings.pbrMetallicRoughness=pp;
   const color=pp.baseColorFactor??[1,1,1,1];if(color.length!==4||color[3]!==1||color.some(x=>!Number.isFinite(x)||x<0||x>1))continue;
   pp.baseColorFactor=[1,1,1,1];
   const key=JSON.stringify([stable(settings),normal.componentType,normal.normalized??false]);
   const arr=groups.get(key)??[];arr.push({p,settings,color,mat});groups.set(key,arr);
  }
  const replaced=new Set(),firsts=new Map();
  for(const arr of groups.values()){
   if(arr.length<2)continue;
   let count=0,indexCount=0;for(const {p} of arr){count+=doc.accessors[p.attributes.POSITION].count;indexCount+=doc.accessors[p.indices].count;}
   if(count>250000||indexCount%3)continue;
   const firstNorm=doc.accessors[arr[0].p.attributes.NORMAL],normalStride=align(3*componentBytes[firstNorm.componentType]);
   let posRaw=new Uint8Array(count*12),normalRaw=new Uint8Array(count*normalStride),colorRaw=new Uint8Array(count*8);const colorView=new DataView(colorRaw.buffer);
   let indexStride=count<=65535?2:4,indexRaw=new Uint8Array(indexCount*indexStride);const indexView=new DataView(indexRaw.buffer);
   const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];let vOffset=0,iOffset=0;
   for(const {p,color} of arr){
    const ps=bytes(p.attributes.POSITION),ns=bytes(p.attributes.NORMAL),is=bytes(p.indices);if(ps.a.count!==ns.a.count||is.a.count%3)throw Error('Invalid primitive');
    for(let i=0;i<ps.a.count;i++){
     posRaw.set(ps.raw.subarray(ps.offset+i*ps.stride,ps.offset+i*ps.stride+12),(vOffset+i)*12);
     normalRaw.set(ns.raw.subarray(ns.offset+i*ns.stride,ns.offset+i*ns.stride+ns.width),(vOffset+i)*normalStride);
     for(let j=0;j<3;j++)colorView.setUint16((vOffset+i)*8+j*2,Math.round(color[j]*65535),true);
    }
    for(let j=0;j<3;j++){min[j]=Math.min(min[j],ps.a.min[j]);max[j]=Math.max(max[j],ps.a.max[j]);}
    const iv=new DataView(is.raw.buffer,is.raw.byteOffset,is.raw.byteLength);
    for(let i=0;i<is.a.count;i++){const o=is.offset+i*is.stride,idx=is.a.componentType===5123?iv.getUint16(o,true):is.a.componentType===5125?iv.getUint32(o,true):iv.getUint8(o);if(idx>=ps.a.count)throw Error('Index out of bounds');if(indexStride===2)indexView.setUint16((iOffset+i)*2,vOffset+idx,true);else indexView.setUint32((iOffset+i)*4,vOffset+idx,true);}
    vOffset+=ps.a.count;iOffset+=is.a.count;
    for(const a of Object.values(p.attributes)){const x=doc.accessors[a];report.attributeDecodedBytesBefore+=x.count*components[x.type]*componentBytes[x.componentType];}
    report.attributeDecodedBytesBefore+=is.a.count*componentBytes[is.a.componentType];
   }
   // No tolerance: weld only byte-identical position, normal and RGB.
   // UVs are unused by these untextured materials. This removes artificial UV-seam
   // duplicates without changing any per-triangle interpolated quantity.
   const oldCount=count,remap=new Uint32Array(count),seen=new Map();
   const po=Buffer.from(posRaw.buffer),no=Buffer.from(normalRaw.buffer),co=Buffer.from(colorRaw.buffer);
   const newPos=new Uint8Array(posRaw.length),newNormal=new Uint8Array(normalRaw.length),newColor=new Uint8Array(colorRaw.length);
   let unique=0;
   for(let i=0;i<count;i++){
    const key=po.toString('hex',i*12,i*12+12)+'|'+no.toString('hex',i*normalStride,(i+1)*normalStride)+'|'+co.toString('hex',i*8,i*8+8);
    let k=seen.get(key);
    if(k===undefined){k=unique++;seen.set(key,k);newPos.set(posRaw.subarray(i*12,i*12+12),k*12);newNormal.set(normalRaw.subarray(i*normalStride,(i+1)*normalStride),k*normalStride);newColor.set(colorRaw.subarray(i*8,i*8+8),k*8);}
    remap[i]=k;
   }
   const newIndexStride=unique<=65535?2:4,newIndex=new Uint8Array(indexCount*newIndexStride),newIndexView=new DataView(newIndex.buffer);
   for(let i=0;i<indexCount;i++){const k=remap[indexStride===2?indexView.getUint16(i*2,true):indexView.getUint32(i*4,true)];if(newIndexStride===2)newIndexView.setUint16(i*2,k,true);else newIndexView.setUint32(i*4,k,true);}
   count=unique;indexStride=newIndexStride;indexRaw=newIndex;posRaw=newPos.subarray(0,count*12);normalRaw=newNormal.subarray(0,count*normalStride);colorRaw=newColor.subarray(0,count*8);
   report.weldedVertices+=oldCount-count;
   const mergedMaterial={...arr[0].settings,name:arr[0].mat.name+' / baked RGB palette',extras:{city_rgb_palette:true,sourceMaterialIds:arr.map(x=>x.mat.extras?.web_material_id).filter(Boolean)}};
   const resulting={attributes:{POSITION:append(posRaw,count,12,'ATTRIBUTES',5126,'VEC3',false,min,max),NORMAL:append(normalRaw,count,normalStride,'ATTRIBUTES',firstNorm.componentType,'VEC3',firstNorm.normalized),COLOR_0:append(colorRaw,count,8,'ATTRIBUTES',5123,'VEC3',true)},indices:append(indexRaw,indexCount,indexStride,'TRIANGLES',indexStride===2?5123:5125,'SCALAR'),material:doc.materials.push(mergedMaterial)-1};
   firsts.set(arr[0].p,resulting);for(const {p} of arr)replaced.add(p);
   report.groups++;report.drawReduction+=(arr.length-1)*users.length;report.triangles+=indexCount/3;report.mergedVertices+=count;report.attributeDecodedBytesAfter+=posRaw.length+normalRaw.length+colorRaw.length+indexRaw.length;
   if(report.examples.length<3)report.examples.push({mesh:mesh.name,parts:arr.length,vertices:count,triangles:indexCount/3,material:mergedMaterial.name});
  }
  if(replaced.size)mesh.primitives=mesh.primitives.flatMap(p=>firsts.has(p)?[firsts.get(p)]:replaced.has(p)?[]:[p]);
 }
 if(!report.groups)return{asset,report};
 doc.buffers[1].byteLength=virtual;
 const data=Buffer.alloc(align(physical));for(const {buf,offset} of payloads)buf.copy(data,offset);
 doc.buffers[0].byteLength=data.length;
 const result=buildPart(doc,data,doc.scenes[0].nodes);
 return{asset:result,report};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2]||!process.argv[3])throw Error('Usage: node repack-city-building-palette.mjs chunks-v3 new-output-directory');
 const input=resolve(process.argv[2]),output=resolve(process.argv[3]);if(existsSync(output))throw Error('Choose new output directory');
 const manifest=JSON.parse(readFileSync(join(input,'manifest.json'),'utf8'));
 mkdirSync(output,{recursive:true});
 const rows=[],total={before:0,after:0,gzipBefore:0,gzipAfter:0,drawReduction:0,mergedVertices:0,weldedVertices:0,triangles:0,attributeDecodedBytesBefore:0,attributeDecodedBytesAfter:0};
 for(const chunk of manifest.chunks){
  const asset=readFileSync(join(input,chunk.file));if(sha(asset)!==chunk.sha256)throw Error('Unexpected source hash '+chunk.file);
  const res=await combine(asset),gz=gzipSync(res.asset).length;
  const row={file:chunk.file,before:asset.length,after:res.asset.length,gzipBefore:chunk.gzipBytes,gzipAfter:gz,sha256:sha(res.asset),...res.report};
  if(res.report.groups&&gz<chunk.gzipBytes)writeFileSync(join(output,chunk.file.replace('.glb','.palette-v2.glb')),res.asset,{flag:'wx'});
  rows.push(row);for(const k of Object.keys(total))total[k]+=row[k]??0;
  console.log(row.file,JSON.stringify({groups:row.groups,drawReduction:row.drawReduction,before:row.before,after:row.after,gzipBefore:row.gzipBefore,gzipAfter:row.gzipAfter}));
 }
 writeFileSync(join(output,'report.json'),JSON.stringify({total,rows},null,2));
 console.log('PALETTE TOTAL',JSON.stringify(total));
}