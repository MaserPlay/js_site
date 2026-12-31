import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;
const [,,input,output]=process.argv,report=JSON.parse(readFileSync(join(output,'report.json'))),components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4},sizes={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
function glb(path){const asset=readFileSync(path),n=asset.readUInt32LE(12);return{doc:JSON.parse(asset.toString('utf8',20,20+n)),bin:asset.subarray(28+n),cache:new Map()};}
function accessor(g,id){const a=g.doc.accessors[id],v=g.doc.bufferViews[a.bufferView],e=v.extensions?.EXT_meshopt_compression;let raw=g.cache.get(a.bufferView);if(!raw){if(e){raw=Buffer.alloc(e.count*e.byteStride);MeshoptDecoder.decodeGltfBuffer(raw,e.count,e.byteStride,g.bin.subarray(e.byteOffset??0,(e.byteOffset??0)+e.byteLength),e.mode,e.filter??'NONE')}else raw=g.bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);g.cache.set(a.bufferView,raw)}const width=components[a.type]*sizes[a.componentType],stride=v.byteStride??e?.byteStride??width,offset=a.byteOffset??0;return {a,raw,vertex:i=>raw.subarray(offset+i*stride,offset+i*stride+width),index:i=>{const o=offset+i*stride;return a.componentType===5125?raw.readUInt32LE(o):a.componentType===5123?raw.readUInt16LE(o):raw.readUInt8(o)}}}
function stable(o){return Array.isArray(o)?o.map(stable):o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;} function matSettings(mat){const {name,extras,...s}=structuredClone(mat);s.pbrMetallicRoughness??={};s.pbrMetallicRoughness.baseColorFactor=[1,1,1,1];return JSON.stringify(stable(s))}
function compareTriangles(a,ap,b,bp,j0,mat){
 const pa=accessor(a,ap.attributes.POSITION),na=accessor(a,ap.attributes.NORMAL),ia=accessor(a,ap.indices),pb=accessor(b,bp.attributes.POSITION),nb=accessor(b,bp.attributes.NORMAL),ib=accessor(b,bp.indices),cb=accessor(b,bp.attributes.COLOR_0);
 if(na.a.componentType!==nb.a.componentType||na.a.normalized!==nb.a.normalized)throw Error('normal format changed');
 if(cb.a.componentType!==5123||!cb.a.normalized)throw Error('Expected normalized UINT16 palette');const color=Buffer.alloc(6);for(let k=0;k<3;k++){const v=mat.pbrMetallicRoughness?.baseColorFactor?.[k]??1,q=Math.round(v*65535);if(Math.abs(q/65535-v)>0.5/65535+1e-12)throw Error('Color quantization bound exceeded');color.writeUInt16LE(q,k*2);}
 const equal=(a,b)=>pa.vertex(a).equals(pb.vertex(b))&&na.vertex(a).equals(nb.vertex(b))&&color.equals(cb.vertex(b));
 for(let j=0;j<ia.a.count;j+=3){const x=[0,1,2].map(k=>ia.index(j+k)),y=[0,1,2].map(k=>ib.index(j0+j+k));if(![0,1,2].some(shift=>x.every((v,k)=>equal(v,y[(k+shift)%3]))))throw Error('Triangle attribute/winding mismatch');}
 return ia.a.count;
}
let total={modifiedChunks:0,nodes:0,mergedGroups:0,triangles:0,unmodifiedPrimitives:0,images:0};
for(const row of report.rows.filter(r=>r.groups)){
 const alternate=join(output,row.file.replace('.glb','.palette-v2.glb'));const candidateFile=existsSync(alternate)?alternate:join(output,row.file);if(!existsSync(candidateFile))continue;
 const a=glb(join(input,row.file)),b=glb(candidateFile);const av=a.doc,bv=b.doc;
 const seen=new Set();
 const compareNode=(an,bn)=>{
  const ax=av.nodes[an],bx=bv.nodes[bn],{mesh:am,children:ac,...arest}=ax,{mesh:bm,children:bc,...brest}=bx;
  if(JSON.stringify(arest)!==JSON.stringify(brest)||(ac?.length??0)!==(bc?.length??0))throw Error('Node transforms/extras changed');
  total.nodes++;
  if(am!==undefined){if(bm===undefined)throw Error('Missing mesh');const k=am+':'+bm;if(!seen.has(k)){seen.add(k);const original=av.meshes[am],candidate=bv.meshes[bm],used=new Set();
   for(const p of candidate.primitives){
    const mat=bv.materials[p.material],ids=mat.extras?.sourceMaterialIds;
    if(mat.extras?.city_rgb_palette){
     let cursor=0;
     for(const id of ids){const from=original.primitives.findIndex((x,i)=>!used.has(i)&&av.materials[x.material]?.extras?.web_material_id===id);if(from<0)throw Error('Missing source material');const q=original.primitives[from],origMat=av.materials[q.material];if(matSettings(origMat)!==matSettings(mat))throw Error('PBR changed '+matSettings(origMat)+' != '+matSettings(mat));cursor+=compareTriangles(a,q,b,p,cursor,origMat);total.triangles+=av.accessors[q.indices].count/3;used.add(from);}
     if(cursor!==bv.accessors[p.indices].count)throw Error('Unexpected target indices');total.mergedGroups++;
    }else{
     const from=original.primitives.findIndex((x,i)=>!used.has(i)&&av.materials[x.material]?.name===mat.name&&av.accessors[x.attributes.POSITION].count===bv.accessors[p.attributes.POSITION].count);
     if(from<0)throw Error('Missing unchanged primitive');const q=original.primitives[from];for(const key of Object.keys(q.attributes)){const aa=accessor(a,q.attributes[key]),bb=accessor(b,p.attributes[key]);if(aa.a.count!==bb.a.count||aa.a.componentType!==bb.a.componentType)throw Error('Unchanged attr type mismatch');for(let i=0;i<aa.a.count;i++)if(!aa.vertex(i).equals(bb.vertex(i)))throw Error('Unchanged attr bytes mismatch')}if(q.indices!==undefined){const aa=accessor(a,q.indices),bb=accessor(b,p.indices);if(aa.a.count!==bb.a.count)throw Error('Unchanged indices count mismatch');for(let i=0;i<aa.a.count;i++)if(aa.index(i)!==bb.index(i))throw Error('Unchanged index mismatch')}used.add(from);total.unmodifiedPrimitives++;
    }
   }
   if(used.size!==original.primitives.length)throw Error('Original primitive omitted');
  }}
  for(let i=0;i<(ac?.length??0);i++)compareNode(ac[i],bc[i]);
 };
 if(av.scenes[0].nodes.length!==bv.scenes[0].nodes.length)throw Error('Root count changed');
 for(let i=0;i<av.scenes[0].nodes.length;i++)compareNode(av.scenes[0].nodes[i],bv.scenes[0].nodes[i]);
 const img=g=>(g.doc.images??[]).map(im=>{const v=g.doc.bufferViews[im.bufferView];return createHash('sha256').update(g.bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength)).digest('hex')}).sort();
 const ai=img(a),bi=img(b);if(JSON.stringify(ai)!==JSON.stringify(bi))throw Error('Image payload changed');total.images+=ai.length;total.modifiedChunks++;console.log(row.file,'verified');
}
writeFileSync(join(output,'independent-verification.json'),JSON.stringify(total,null,2));console.log('INDEPENDENT VERIFIED',JSON.stringify(total));