import fs from 'node:fs';import cp from 'node:child_process';import zlib from 'node:zlib';import crypto from 'node:crypto';
const [,,file,savePath]=process.argv;
if(!file||!savePath||fs.existsSync(savePath))throw Error('Usage: node repack-city-core-lossless.mjs input.glb NEW-output.glb');
const b=fs.readFileSync(file),n=b.readUInt32LE(12),d=JSON.parse(b.toString('utf8',20,20+n)),bin=b.subarray(28+n);
const ff=process.env.FFMPEG_PATH??'ffmpeg';
if(crypto.createHash('sha256').update(b).digest('hex')!=='b02e6d28e85cf5becb0ed11fe7e61f5fda076cd929c371b9ba1286f63ebbb3fa')throw Error('Expected the audited original v3 core');
function encode(args,input){const r=cp.spawnSync(ff,['-hide_banner','-loglevel','error','-nostdin',...args],{input,maxBuffer:100*1024*1024,windowsHide:true});if(r.status!==0)throw Error(r.stderr.toString());return r.stdout;}
function pixels(data){return encode(['-i','pipe:0','-frames:v','1','-f','rawvideo','-pix_fmt','rgba','pipe:1'],data);}
const imageBytes=i=>{const v=d.bufferViews[i.bufferView];return bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);};
const converted=new Map();let saved=0,compressedSaved=0;
for(const [id,i] of d.images.entries()){
  const png=imageBytes(i);
  if(i.mimeType!=='image/png'||png.length<10000)continue;
  const webp=encode(['-i','pipe:0','-frames:v','1','-c:v','libwebp','-lossless','1','-compression_level','6','-quality','100','-pix_fmt','bgra','-f','webp','pipe:1'],png);
  const exact=pixels(png).equals(pixels(webp));
  const beforeGz=zlib.gzipSync(png).length,afterGz=zlib.gzipSync(webp).length;
  console.log(JSON.stringify({id,name:i.name,png:png.length,webp:webp.length,beforeGz,afterGz,exact}));
  if(exact&&afterGz+128<beforeGz){converted.set(id,webp);saved+=png.length-webp.length;compressedSaved+=beforeGz-afterGz;}
}
console.log({count:converted.size,saved,compressedSaved});

const candidate=structuredClone(d), imageByView=new Map(d.images.map((image,id)=>[image.bufferView,id]));
const chunks=[];let offset=0;
function append(bytes){
    const padding=(4-offset%4)%4;if(padding){chunks.push(Buffer.alloc(padding));offset+=padding;}
    const at=offset;chunks.push(bytes);offset+=bytes.length;return at;
}
function original(view){return bin.subarray(view.byteOffset??0,(view.byteOffset??0)+view.byteLength);}
for(const [i,view] of d.bufferViews.entries()){
    const next=candidate.bufferViews[i],ex=view.extensions?.EXT_meshopt_compression;
    if(view.buffer===0){
        const id=imageByView.get(i);
        const data=id!==undefined&&converted.has(id)?converted.get(id):original(view);
        next.byteOffset=append(data);next.byteLength=data.length;
    }
    if(ex?.buffer===0){
        next.extensions.EXT_meshopt_compression.byteOffset=append(original(ex));
    }
}
for(const [id] of converted){
    candidate.images[id].mimeType='image/webp';
    for(const t of candidate.textures){
        if(t.source!==id)continue;
        t.extensions??={};
        t.extensions.EXT_texture_webp={source:id};
        delete t.source;
    }
}
const pad=(4-offset%4)%4;if(pad)chunks.push(Buffer.alloc(pad));offset+=pad;
const outBin=Buffer.concat(chunks);
candidate.buffers[0].byteLength=outBin.length;
let json=Buffer.from(JSON.stringify(candidate),'utf8');json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(20+json.length+8+outBin.length,8);header.writeUInt32LE(json.length,12);header.writeUInt32LE(0x4e4f534a,16);
const bHead=Buffer.alloc(8);bHead.writeUInt32LE(outBin.length,0);bHead.writeUInt32LE(0x004e4942,4);
const result=Buffer.concat([header,json,bHead,outBin]);
const same=(a,z)=>JSON.stringify(a)===JSON.stringify(z);
// Any topology, scene transforms, material settings, accessors, names or animation change fails.
for(const field of Object.keys(d)){
    if(!['bufferViews','buffers','images','textures'].includes(field)&&!same(d[field],candidate[field]))throw Error('Changed '+field);
}
for(const [i,v] of d.bufferViews.entries()){
    const next=candidate.bufferViews[i],ex=v.extensions?.EXT_meshopt_compression;
    if(ex?.buffer===0){
        const e2=next.extensions.EXT_meshopt_compression;
        if(!original(ex).equals(outBin.subarray(e2.byteOffset,e2.byteOffset+e2.byteLength)))throw Error('Geometry changed '+i);
    }
    if(v.buffer===0&&!converted.has(imageByView.get(i))){
        if(!original(v).equals(outBin.subarray(next.byteOffset,next.byteOffset+next.byteLength)))throw Error('Raw bytes changed '+i);
    }
}
for(const [id,bytes] of converted){if(!pixels(imageBytes(d.images[id])).equals(pixels(bytes)))throw Error('Texture pixels changed '+id);}
if(fs.existsSync(savePath))throw Error('Candidate already exists');
fs.writeFileSync(savePath,result,{flag:'wx'});
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
const resultInfo={file:savePath,originalBytes:b.length,newBytes:result.length,originalGzip:zlib.gzipSync(b).length,newGzip:zlib.gzipSync(result).length,originalSha:digest(b),newSha:digest(result),converted:converted.size,verifiedCompressedViews:d.bufferViews.filter(v=>v.extensions?.EXT_meshopt_compression?.buffer===0).length};
console.log(resultInfo);
