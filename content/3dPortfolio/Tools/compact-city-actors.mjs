// Lossless city actor packaging developed with ChatGPT assistance.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const [, , srcDir, outDir] = process.argv;
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const visual = ['pedestrians.glb','scooter-6.glb','scooter-7.glb'];
const untouched = ['amara-motion.glb','daniel-motion.glb','ATTRIBUTION_people.md'];
const inputFiles = visual.map(name => {
    const bytes=fs.readFileSync(path.join(srcDir,name));
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    assert.equal(bytes.readUInt32LE(4),2);
    assert.equal(bytes.readUInt32LE(8),bytes.length);
    const n=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+n));
    assert.equal(doc.buffers.length,1); assert.equal(doc.buffers[0].uri,undefined);
    assert.equal(bytes.readUInt32LE(24+n),0x004e4942);
    return {name, bytes, doc, bin:bytes.subarray(28+n,28+n+doc.buffers[0].byteLength)};
});
const embedded = new Map(), repeated = new Map();
for(const f of inputFiles) {
    for(const image of f.doc.images) {
        assert.equal(image.mimeType,'image/png');
        const view=f.doc.bufferViews[image.bufferView], start=view.byteOffset??0;
        assert.equal(view.buffer,0);
        const bytes=f.bin.subarray(start,start+view.byteLength), key=sha(bytes);
        embedded.set(key,{bytes,count:1+(embedded.get(key)?.count??0)});
    }
}
fs.mkdirSync(path.join(outDir,'shared-images'),{recursive:true});
for(const [key,entry] of embedded) {
    if(entry.count<2)continue;
    const uri='shared-images/'+key+'.png';
    fs.writeFileSync(path.join(outDir,uri),entry.bytes,{flag:'wx'});
    repeated.set(key,uri);
}
const padded = n => (n + 3) & ~3;
const stamp = {};
for(const f of inputFiles){
    const doc=structuredClone(f.doc), removed=new Set();
    for(const image of doc.images) {
        const view=f.doc.bufferViews[image.bufferView], start=view.byteOffset??0;
        const bytes=f.bin.subarray(start,start+view.byteLength), key=sha(bytes);
        const uri=repeated.get(key);
        if(!uri) continue;
        removed.add(image.bufferView);
        delete image.bufferView;
        image.uri=uri;
    }
    const visited = new Map();
    const rewrite = (value, patch) => {
        if(typeof value !== 'object'||value===null)return;
        for(const [key,child] of Object.entries(value)){
            if(key==='bufferView'){
                assert(Number.isInteger(child));
                if(patch) value[key]=patch.get(child);
                else visited.set(child,true);
            } else if(key!=='bufferViews') rewrite(child,patch);
        }
    };
    rewrite(doc);
    for(const i of visited.keys())removed.delete(i);
    const remap=new Map(),parts=[],newViews=[];
    let offset=0;
    for(const [i,view] of f.doc.bufferViews.entries()){
        if(removed.has(i)) continue;
        assert.equal(view.buffer,0);
        const start=view.byteOffset??0,block=f.bin.subarray(start,start+view.byteLength);
        assert.equal(block.length,view.byteLength);
        if(offset!==padded(offset)){const pad=padded(offset)-offset;parts.push(Buffer.alloc(pad));offset+=pad;}
        remap.set(i,newViews.length);
        newViews.push({...view,byteOffset:offset});
        parts.push(block);
        offset+=block.length;
    }
    for(const id of visited.keys()) assert(remap.has(id),'removed a used buffer view');
    rewrite(doc,remap);
    doc.bufferViews=newViews;
    doc.buffers[0].byteLength=offset;
    if(offset!==padded(offset)){const pad=padded(offset)-offset;parts.push(Buffer.alloc(pad));offset+=pad;}
    const raw=Buffer.from(JSON.stringify(doc));
    const j=Buffer.concat([raw,Buffer.alloc(padded(raw.length)-raw.length,32)]);
    const head=Buffer.alloc(20),chunk=Buffer.alloc(8);
    head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+j.length+offset,8);head.writeUInt32LE(j.length,12);head.write('JSON',16);
    chunk.writeUInt32LE(offset);chunk.writeUInt32LE(0x004e4942,4);
    const emitted=Buffer.concat([head,j,chunk,...parts]);
    fs.writeFileSync(path.join(outDir,f.name),emitted,{flag:'wx'});
    stamp[f.name]={originalBytes:f.bytes.length,compactBytes:emitted.length,oldSha256:sha(f.bytes),sha256:sha(emitted),
        uniqueRetainedViews:newViews.length,externalImages:doc.images.filter(img=>img.uri).length};
}
for(const name of untouched)fs.copyFileSync(path.join(srcDir,name),path.join(outDir,name),fs.constants.COPYFILE_EXCL);
const catalog=JSON.parse(fs.readFileSync(path.join(srcDir,'pedestrian-catalog.json')));
for(const model of catalog.models) {
    assert.equal(model.url,'pedestrians.glb');
    assert.equal(model.sha256,stamp[model.url].oldSha256);
    model.sha256=stamp[model.url].sha256;
}
const oldCatalog=fs.readFileSync(path.join(srcDir,'pedestrian-catalog.json')).length;
const newCatalog=JSON.stringify(catalog,null,2)+'\n';
fs.writeFileSync(path.join(outDir,'pedestrian-catalog.json'),newCatalog,{flag:'wx'});
const sharedPngBytes=[...embedded.values()].filter(i=>i.count>1).reduce((sum,i)=>sum+i.bytes.length,0);
const before=oldCatalog+Object.values(stamp).reduce((sum,x)=>sum+x.originalBytes,0);
const after=Buffer.byteLength(newCatalog)+sharedPngBytes+Object.values(stamp).reduce((sum,x)=>sum+x.compactBytes,0);
const report={before,after,saved:before-after,savedPercent:100*(before-after)/before,sharedPngCount:repeated.size,sharedPngBytes,untouched,models:stamp};
fs.writeFileSync(path.join(path.dirname(outDir),'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report));
