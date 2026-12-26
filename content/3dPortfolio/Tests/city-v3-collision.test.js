const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const stage=pack+'astra-stage1/', dir=stage+'chunks-v3/';
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const visual=read(dir+'manifest.json'), collision=read(dir+'collision.json');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
describe('Audited v3 city visual/collision pack',function(){
    this.timeout(20000);
    it('checks every file digest, original navigation and visual linkage, and rejects changed metadata',async()=>{
        const {readCityChunkManifest,cityInitialChunks}=await import(base+'city-chunks.mjs');
        const {readCityCollisionManifest}=await import(base+'city-collision-assets.mjs');
        assert(readCityChunkManifest(visual));
        assert(await readCityCollisionManifest(collision,visual));
        assert.equal(hash(dir+'manifest.json'),collision.visualSha256);
        assert.equal(hash(stage+'chunks-v2/manifest.json'),collision.baseSha256);
        for(const file of [visual.core,...visual.chunks,collision.walkable]) {
            assert.equal(hash(dir+file.file),file.sha256);
            assert.equal(fs.statSync(dir+file.file).size,file.bytes);
        }
        for(const file of collision.nav)assert.equal(hash(stage+file.file),file.sha256);
        assert.equal(hash(stage+collision.projects.file),collision.projects.sha256);
        const original=read(stage+'chunks-v2/manifest.json');
        for(const aspect of [16/9,9/16]) {
            const bytes=(m)=>[m.core,...cityInitialChunks(m,aspect)].reduce((n,f)=>n+f.gzipBytes,0);
            assert(bytes(visual)+collision.walkable.gzipBytes<bytes(original));
        }
        assert.equal(await readCityCollisionManifest({...collision,coords:collision.coords.slice(1)},visual),undefined);
        assert.equal(await readCityCollisionManifest({...collision,walkable:{...collision.walkable,sha256:'a'.repeat(64)}},visual),undefined);
        assert.equal(await readCityCollisionManifest(collision,{...visual,core:{...visual.core,bytes:1}}),undefined);
    });
    it('starts the two v3 metadata requests without waiting for roads or placement, but gates visual/proxy loading on provenance',async()=>{
        const [T,{loadCityAssets}]=await Promise.all([import('three'),import(base+'city-assets.mjs')]);
        const jsonCalls=[],modelCalls=[];
        let releaseRoad,releasePlacement;
        const road=new Promise(r=>releaseRoad=r),placement=new Promise(r=>releasePlacement=r);
        const options={astraStage1:true,splitStartup:true,meshopt:true,allowFogPack:true,disableTraffic:true,
            readJson:async url=>{const file=pack+url.slice('pack/'.length);jsonCalls.push(url);
                if(url.endsWith('road-network.json'))await road;
                if(url.endsWith('building-placements.json'))await placement;
                return read(file);
            }};
        const pending=loadCityAssets('pack',async url=>{modelCalls.push(url);return {url,scene:new T.Group()};},options);
        await new Promise(r=>setImmediate(r));
        assert.equal(jsonCalls.filter(x=>x.includes('chunks-v3/')).length,2,'both small metadata reads already in flight');
        assert(!jsonCalls.some(x=>x.includes('chunks-v2/')),'fallback metadata remains lazy');
        assert(!modelCalls.some(x=>x.includes('/chunks-v3/')),'no unverified model starts');
        releaseRoad();await new Promise(r=>setImmediate(r));
        assert(!modelCalls.some(x=>x.includes('/chunks-v3/')),'placement also gates verified assets');
        releasePlacement();const result=await pending;
        assert(result.cityModel.url.endsWith('chunks-v3/city-core.glb'));
        assert.equal(jsonCalls.filter(x=>x.includes('chunks-v3/')).length,2,'no repeat metadata requests');
        assert.equal(modelCalls.filter(x=>x.endsWith('walkable.glb')).length,1);
    });
    it('uses v3 plus independent proxy normally, falls back v2 before fetching visuals if proxy fails',async()=>{
        const [T,{loadCityAssets}]=await Promise.all([import('three'),import(base+'city-assets.mjs')]);
        let calls=[];const load=async url=>{calls.push(url);return {url,scene:new T.Group()};};
        const options={astraStage1:true,splitStartup:true,meshopt:true,allowFogPack:true,disableTraffic:true,
            readJson:async url=>read(pack+url.slice('pack/'.length))};
        const result=await loadCityAssets('pack',load,options);
        assert.equal(result.collisionProxy.manifest.coords.length,58);
        assert(!result.collisionProxy.root.parent);
        assert.notEqual(result.cityModel.scene,result.collisionProxy.root);
        assert(result.cityModel.url.endsWith('chunks-v3/city-core.glb'));
        assert.equal(calls.filter(x=>x.endsWith('walkable.glb')).length,1);
        assert(!calls.some(x=>x.includes('chunks-v2/')||x.endsWith('city.startup.meshopt.glb')));
        calls=[];
        const oldWarn=console.warn;console.warn=()=>{};
        try{
            const fallback=await loadCityAssets('pack',load,{...options,loadCollisionModel:async()=>{throw Error('invalid proxy');}});
            assert(fallback.cityModel.url.endsWith('chunks-v2/city-core.glb'));
            assert.equal(fallback.collisionProxy,undefined);
            assert(!calls.some(x=>x.includes('chunks-v3/')));
        }finally{console.warn=oldWarn;}
    });
    it('uses the invisible proxy for real sidewalk and camera ground probes without visual geometry',async()=>{
        const [T,{GLTFLoader},{MeshoptDecoder},{OverviewCollision},{walkablePavement}]=await Promise.all([import('three'),import('three/addons/loaders/GLTFLoader.js'),import('three/addons/libs/meshopt_decoder.module.js'),import(base+'overview-collision.mjs'),import(base+'walkable-pavement.mjs')]);
        const globals={self:global.self,createImageBitmap:global.createImageBitmap};global.self=global;global.createImageBitmap=async()=>({width:1,height:1,close(){}});
        try{
            const parse=async file=>{const b=fs.readFileSync(file);return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene;};
            const original=await parse(stage+'chunks-v2/city-core.glb'), proxy=await parse(dir+'walkable.glb');
            const network=read(stage+'road-network.json');
            const paths=network.edges.filter(e=>e.mode==='pedestrian'&&e.kind==='sidewalk');
            const oldWalk=walkablePavement(original,paths), newWalk=walkablePavement(proxy,paths);
            const boxes=collision.coords.flatMap(x=>x.colliders);
            const oldBoxes=read(stage+'chunks-v2/manifest.json').chunks.flatMap(c=>c.entries.flatMap(e=>e.colliders));
            const oldCamera=new OverviewCollision(original,[],[],oldBoxes), newCamera=new OverviewCollision(proxy,[],[],boxes);
            let sampled=0, cameraSampled=0;
            for(const path of paths)for(const [x,y,z] of path.points){
                for(const offset of [0,.15,-.15]){
                    const a=oldWalk(x+offset,z,y),b=newWalk(x+offset,z,y);
                    if(a===undefined||b===undefined)assert.equal(a,b,`${x},${z}`);
                    else{assert(Math.abs(a-b)<.005);sampled++;}
                }
                const a=oldCamera.streetGround(x,z,y-.4,y+.4),b=newCamera.streetGround(x,z,y-.4,y+.4);
                if(a===undefined||b===undefined)assert.equal(a,b,`camera ${x},${z}`);
                else{assert(Math.abs(a-b)<.005);cameraSampled++;}
            }
            assert(sampled>1000);assert(cameraSampled>100);
            const [x,y,z,x1,y1,z1]=boxes[0],inside=new T.Vector3((x+x1)/2,(y+y1)/2,(z+z1)/2),out=new T.Vector3();
            newCamera.resolve(inside,new T.Vector3(x-1,y,z-1),out);
            assert(out.distanceTo(inside)>0.1);
            assert(!proxy.parent);
        }finally{for(const [key,value] of Object.entries(globals)){if(value===undefined)delete global[key];else global[key]=value;}}
    });
});
