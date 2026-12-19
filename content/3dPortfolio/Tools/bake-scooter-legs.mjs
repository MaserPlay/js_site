
import fs from 'node:fs'; import assert from 'node:assert/strict'; import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
globalThis.self=globalThis;globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
const [city, temp, output, target = 'legs'] = process.argv.slice(2);
assert(['legs', 'arms'].includes(target));
const m=await new GLTFLoader().parseAsync(Uint8Array.from(fs.readFileSync(city)).buffer,'');

const hash=p=>{let h=2166136261;for(let i=0;i<p.count;i++) for(const v of [p.getX(i),p.getY(i),p.getZ(i)])h=Math.imul(h^Math.round(v*1e5),16777619);return h>>>0;};
const edited={};
for(const id of [6,7]) {
 const records=Object.values(JSON.parse(fs.readFileSync(temp+'/pose-'+target+'-'+id+'.json')));
 const byKey = new Map(), touched=new Set();
 const key = v=>v.map(x=>Math.round(x*1e5)).join(',');
 for(const [a,b] of records) {
  const prior=byKey.get(key(a));
  if(!prior) byKey.set(key(a),{a,b});
  else if(prior.b.some((x,i)=>Math.abs(x-b[i])>.0001)) throw Error('morph ambiguity');
 }
 const mesh=m.scene.getObjectByName('RIDER_v15_•_scooter_'+id+'_•_person');
 const list=[];
 mesh.traverse(child=>{
   if(!child.isMesh)return;
   const p=child.geometry.getAttribute('position'), out=[];
   for(let i=0;i<p.count;i++){
    const a=[p.getX(i),p.getY(i),p.getZ(i)];
    const candidate=byKey.get(key(a)); if(!candidate)continue;
    if(candidate.a.some((x,j)=>Math.abs(x-a[j])>.000018)) throw Error('wrong key');
    touched.add(candidate);out.push([i,...candidate.b.map(x=>Math.round(x*1e4))]);
   }
   if(out.length) {
    const bytes=Buffer.alloc(out.length*8);
    out.forEach(([i,x,y,z],row)=>{const j=row*8; bytes.writeUInt16LE(i,j); bytes.writeInt16LE(x,j+2); bytes.writeInt16LE(y,j+4); bytes.writeInt16LE(z,j+6)});
    list.push({ name:child.name, count:p.count, hash:hash(p), data:bytes.toString('base64')});
    console.log(id,child.name,p.count,out.length,hash(p));
   }
 });
 edited[id]=list;
 console.log('unique',id,touched.size,byKey.size, 'totals', records.length);
 assert(touched.size>byKey.size*.78);
}
const type = target === 'legs' ? 'Leg' : 'Arm';
const js='// Generated from Blender rider poses; see content/3dPortfolio/Tools/bake-scooter-'+target+'.py and content/3dPortfolio/Tools/bake-scooter-legs.mjs. ChatGPT-assisted.\n'
  +'export const scooter'+type+'Geometry: Record<number, { name: string; count: number; hash: number; data: string }[]> = {\n'
  +Object.entries(edited).map(([id, parts])=> '    '+id+': [\n'+parts.map(({name,count,hash,data})=>
     '        { name: '+JSON.stringify(name)+', count: '+count+', hash: '+hash+', data:\n'
      +data.match(/.{1,112}/g).map(s=>'            '+JSON.stringify(s)).join(' +\n')+' },\n'
   ).join('')+'    ],\n').join('')+'};\n';
fs.writeFileSync(output,js);
