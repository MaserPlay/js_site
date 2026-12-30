// Rebuild the audited lossless core with a deterministic, compact procedural lawn.
// Geometry and all non-lawn image bytes remain untouched.
import fs from 'node:fs';
import crypto from 'node:crypto';
import cp from 'node:child_process';
import zlib from 'node:zlib';
const [,,source,target]=process.argv;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
if(!source||!target||fs.existsSync(target))throw Error('Usage: node repack-city-lawn.mjs input.glb NEW-output.glb');
const raw=fs.readFileSync(source);
if(sha(raw)!=='90d883344496d9b22acdd056ae8c96526f364b6ab0c574917c974feaf14b336a')throw Error('Expected audited lossless city core');
const n=raw.readUInt32LE(12),d=JSON.parse(raw.toString('utf8',20,20+n)),bin=raw.subarray(28+n);
const img=d.images.find(i=>i.name==='lawn_albedo'),index=d.images.indexOf(img);
if(index!==5)throw Error('Unexpected lawn image');
const users=new Set(d.textures.map((t,i)=>[i,t.extensions?.EXT_texture_webp?.source??t.source]).filter(t=>t[1]===index).map(t=>t[0]));
const allowed=new Set(['Exposition / textured lawn / 2 metre tile','Cyber Road / v12 \u2022 green cycle loop / road_grass','Cyber Road / v12 \u2022 tree boulevard / road_grass']);
for(const m of d.materials){
    const p=m.pbrMetallicRoughness;
    if(users.has(p?.baseColorTexture?.index)&&!allowed.has(m.name))throw Error('Unexpected lawn material '+m.name);
    if([p?.metallicRoughnessTexture,m.occlusionTexture,m.emissiveTexture].some(t=>users.has(t?.index)))throw Error('Lawn referenced as noncolor map');
    if(users.has(m.normalTexture?.index) && !(allowed.has(m.name)&&m.name.endsWith('/ road_grass')))throw Error('Unexpected normal-map use '+m.name);
}
const size=128;
let state=0x54a3fce7;
const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296;};
const pixels=Buffer.alloc(size*size*3);
for(let i=0;i<size*size;i++){
    const grain=(random()-.5)*8;
    pixels[i*3]=49+grain;pixels[i*3+1]=73+grain;pixels[i*3+2]=26+grain*.6;
}
// Pixel-scale blades are wrapped across borders; no seams and no runtime work.
for(let i=0;i<1450;i++){
    const x=Math.floor(random()*size),y=Math.floor(random()*size);
    const dx=random()<.5?-1:1,dy=random()<.5?-1:1;
    const length=1+Math.floor(random()*3),tint=5+random()*16;
    for(let j=0;j<length;j++){
        const p=((y+j*dy+size)%size*size+(x+Math.floor(j/2)*dx+size)%size)*3;
        pixels[p]=Math.min(88,pixels[p]+tint);
        pixels[p+1]=Math.min(117,pixels[p+1]+tint*1.12);
        pixels[p+2]=Math.min(45,pixels[p+2]+tint*.66);
    }
}
const ff=cp.spawnSync(process.env.FFMPEG_PATH??'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',size+'x'+size,'-i','pipe:0','-frames:v','1','-c:v','libwebp','-lossless','1','-compression_level','6','-quality','100','-pix_fmt','bgra','-f','webp','pipe:1'],{input:pixels,windowsHide:true,maxBuffer:1024*1024});
if(ff.status!==0)throw Error(ff.stderr.toString());
const texture=ff.stdout,copy=structuredClone(d),chunks=[];
let offset=0;
function append(bytes){const pad=(4-offset%4)%4;if(pad){chunks.push(Buffer.alloc(pad));offset+=pad;}const at=offset;chunks.push(bytes);offset+=bytes.length;return at;}
const range=v=>bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);
for(const [i,v] of d.bufferViews.entries()){
    const next=copy.bufferViews[i],ex=v.extensions?.EXT_meshopt_compression;
    if(v.buffer===0){const data=i===img.bufferView?texture:range(v);next.byteOffset=append(data);next.byteLength=data.length;}
    if(ex?.buffer===0)next.extensions.EXT_meshopt_compression.byteOffset=append(range(ex));
}
const pad=(4-offset%4)%4;if(pad)chunks.push(Buffer.alloc(pad));offset+=pad;
const out=Buffer.concat(chunks);copy.buffers[0].byteLength=out.length;
let json=Buffer.from(JSON.stringify(copy));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
const h=Buffer.alloc(20),bh=Buffer.alloc(8);h.write('glTF');h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+out.length,8);h.writeUInt32LE(json.length,12);h.writeUInt32LE(0x4e4f534a,16);bh.writeUInt32LE(out.length,0);bh.writeUInt32LE(0x004e4942,4);
const result=Buffer.concat([h,json,bh,out]);
for(const [i,v] of d.bufferViews.entries()){
    const next=copy.bufferViews[i],ex=v.extensions?.EXT_meshopt_compression;
    const check=(a,b)=>range(a).equals(out.subarray(b.byteOffset??0,(b.byteOffset??0)+b.byteLength));
    if(ex?.buffer===0&&!check(ex,next.extensions.EXT_meshopt_compression))throw Error('Geometry changed '+i);
    if(v.buffer===0&&i!==img.bufferView&&!check(v,next))throw Error('Other view changed '+i);
}
fs.writeFileSync(target,result,{flag:'wx'});
console.log({sha256:sha(result),bytes:result.length,gzipBytes:zlib.gzipSync(result).length,oldTexture:d.bufferViews[img.bufferView].byteLength,newTexture:texture.length});


