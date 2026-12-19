import {readFileSync} from 'node:fs';
export function sample(){
 const b=readFileSync('../../Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/city.glb');
 const end=20+b.readUInt32LE(12), j=JSON.parse(b.toString('utf8',20,end));
 const views=new Set(), used=new Set();
 for(const node of j.nodes){
   const mesh=j.meshes[node.mesh];
   if(!mesh)continue;
   const keep=/^Bridge v24|^Riverbank promenade|^River v23|^FS • Promenade|^City v11 • nine pocket parks|^Exposition • ground|^Exposition \/ paving/.test(node.name);
   const primitives=mesh.primitives.filter(p=>keep||/\/ road_lamp_lens$|\/ warm opal diffuser$/.test(j.materials[p.material]?.name));
   if(!primitives.length){delete node.mesh;continue}
   node.mesh=j.meshes.push({...mesh,primitives})-1;
   for(const p of primitives){
     for(const a of [p.indices,...Object.values(p.attributes)])if(a!=null)views.add(j.accessors[a].bufferView);
     used.add(p.material);
   }
 }
 for(const i of used) JSON.stringify(j.materials[i],(k,v)=>{
   if(/Texture$/.test(k)&&v?.index!=null){
    const t=j.textures[v.index];
    for(const id of [t.source,t.extensions?.EXT_texture_webp?.source])if(id!=null)views.add(j.images[id].bufferView);
   }
   return v;
 });
 const parts=[];let size=0;
 for(const i of views){
   const view=j.bufferViews[i],start=end+8+(view.byteOffset||0),n=(view.byteLength+3)&~3;
   parts.push(b.subarray(start,start+n));view.byteOffset=size;size+=n;
 }
 j.buffers[0].byteLength=size;
 // Unused definitions are never loaded by GLTFLoader. Keep their IDs stable.
 const json=Buffer.from(JSON.stringify(j)+'   '),len=json.length&~3;
 const h=Buffer.alloc(20),bin=Buffer.alloc(8);
 [0x46546c67,2,28+len+size,len,0x4e4f534a].forEach((v,i)=>h.writeUInt32LE(v,4*i));
 bin.writeUInt32LE(size);bin.writeUInt32LE(0x004e4942,4);
 return Buffer.concat([h,json.subarray(0,len),bin,...parts]);
}
