const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const src='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const directory=src+'astra-stage1/chunks-v2/';
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const manifest=JSON.parse(fs.readFileSync(directory+'manifest.json','utf8'));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const glb=bytes=>{
    const n=bytes.readUInt32LE(12);
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    assert.equal(bytes.readUInt32LE(8),bytes.length);
    return {doc:JSON.parse(bytes.toString('utf8',20,20+n)), data:bytes.subarray(28+n)};
};
const roots=({doc})=>doc.scenes[0].nodes.map(i=>{
    const {mesh,children,...rest}=doc.nodes[i];
    return {...rest,hasMesh:mesh!==undefined,children:children?.map(i=>doc.nodes[i].name)};
});
const sort=(a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b));
const signatures=(part,node)=>{
    const {doc,data}=part;
    const signature=id=>{
        const acc=doc.accessors[id],view=doc.bufferViews[acc.bufferView];
        const r=view.extensions?.EXT_meshopt_compression??view;
        const start=r.byteOffset??0;
        return [acc.componentType,acc.type,acc.count,acc.min,acc.max,hash(data.subarray(start,start+r.byteLength))];
    };
    return doc.meshes[node.mesh].primitives.map(p=>({
        material:doc.materials[p.material].name,
        attributes:Object.fromEntries(Object.entries(p.attributes).map(([name,id])=>[name,signature(id)])),
        indices:p.indices===undefined?undefined:signature(p.indices),
    }));
};

describe('Experimental city chunks',function(){
    this.timeout(20000);
    let api,THREE;
    before(async()=>{
        api=await import(base+'city-chunks.mjs');
        THREE=await import('three');
    });
    it('packs independent urban roots without changing nodes, geometry, or duplicating templates',async function(){
        const sourcePath=src+'astra-stage1/city.startup.meshopt.glb';
        if(!fs.existsSync(sourcePath)||fs.statSync(sourcePath).size<1000)this.skip();
        const originalBytes=fs.readFileSync(sourcePath);
        assert.equal(hash(originalBytes),manifest.sourceSha256);
        assert.equal(typeof api.readCityChunkManifest(manifest),'object');
        const original=glb(originalBytes);
        const unique=new Set(), parts=[], corePart=glb(fs.readFileSync(directory+manifest.core.file));
        const sourceIds=new Set(original.doc.scenes[0].nodes);
        const templateToChunk=new Map();
        for(const entry of [manifest.core,...manifest.chunks]){
            const bytes=fs.readFileSync(directory+entry.file);
            if(bytes.length<1000)this.skip();
            assert.equal(bytes.length,entry.bytes);
            assert.equal(hash(bytes),entry.sha256);
            const part=glb(bytes);parts.push(part);
            if(entry===manifest.core) continue;
            assert.equal(part.doc.scenes[0].nodes.length,entry.entries.length);
            for(const [index,nodeId] of part.doc.scenes[0].nodes.entries()){
                const node=part.doc.nodes[nodeId], info=entry.entries[index],id=info.id;
                assert(!unique.has(id));unique.add(id);
                assert(sourceIds.has(info.sourceRoot));
                const originalNode=original.doc.nodes[info.sourceRoot];
                const originalSignatures=signatures(original,originalNode).sort(sort);
                if(id.endsWith('-visual')){
                    const retained=corePart.doc.nodes.find(n=>n.name===originalNode.name);
                    assert(retained);
                    assert.deepEqual([...signatures(part,node),...signatures(corePart,retained)].sort(sort),originalSignatures);
                }else{
                    assert.deepEqual(signatures(part,node).sort(sort),originalSignatures);
                    const key=originalNode.extras?.urban_template_key??'mesh:'+originalNode.mesh;
                    const prior=templateToChunk.get(key);
                    if(prior)assert.equal(prior,entry.id);else templateToChunk.set(key,entry.id);
                }
                const {name,mesh,...rest}=node,{name:sourceName,mesh:sourceMesh,...originalRest}=originalNode;
                assert.deepEqual(rest,originalRest);
                assert.equal(name,id.endsWith('-visual')?sourceName+' (streamed facade)':sourceName);
                for(const primitive of part.doc.meshes[node.mesh].primitives)
                    assert.doesNotMatch(part.doc.materials[primitive.material].name??'',/road_asphalt|road_sidewalk|road_path|pedestrian stone|exposition.*paving|courtyard pedestrian paving|civic_paving|road_lamp_lens|warm opal diffuser/i);
            }
        }
        assert.equal(unique.size,1361);
        const wholeRoots=parts.flatMap(roots).filter(n=>!n.name?.endsWith(' (streamed facade)'));
        assert.deepEqual(wholeRoots.sort(sort),roots(original).sort(sort));
        // Every original primitive is preserved without re-encoding.
        assert([manifest.core,...manifest.chunks].reduce((s,c)=>s+c.bytes,0)<originalBytes.length*1.025);
        const {splitCityChunks}=await import('../Tools/split-city-chunks.mts');
        const generated=splitCityChunks(originalBytes);
        assert.deepEqual(generated.manifest,manifest);
        for(const [file,bytes] of generated.files)
            assert.equal(hash(bytes),hash(fs.readFileSync(directory+file)));
    });
    it('rejects incompatible manifests and selects initial viewport only',()=>{
        for(const bad of [{...manifest,sourceSha256:'b'.repeat(64)}, {...manifest,chunks:[]},
            {...manifest,chunks:[...manifest.chunks.slice(0,-1),manifest.chunks[0]]}])
            assert.equal(api.readCityChunkManifest(bad),undefined);
        for(const aspect of [16/9,9/16,21/9]){
            const selected=api.cityInitialChunks(manifest,aspect);
            assert(selected.length>0&&selected.length<manifest.chunks.length);
            const raw=[manifest.core,...selected].reduce((n,x)=>n+x.bytes,0);
            assert(raw<manifest.source.bytes*.66, 'initial bytes reflect real GLBs');
        }
        const desktop=api.cityInitialChunks(manifest,16/9);
        assert(desktop.length>api.cityInitialChunks(manifest,9/16).length);
    });
    it('limits the first view and later priority transfers, never loads the same chunk twice',async()=>{
        const calls=[], added=[];
        let active=0, peak=0;
        const network=new api.CityChunkNetwork({effectiveType:'3g',saveData:true});
        const loader=async file=>{
            calls.push(file);peak=Math.max(++active,peak);
            await new Promise(resolve=>setImmediate(resolve));
            active--;
            const scene=new THREE.Group();const root=new THREE.Group();root.name=file;scene.add(root);
            return {scene};
        };
        const stream=new api.CityChunkStream(manifest,x=>x,loader,network);
        const core=await stream.loadInitial(16/9);
        assert.equal(calls[0],manifest.core.file);
        assert.deepEqual(calls.slice(1),api.cityInitialChunks(manifest,16/9).map(x=>x.file));
        assert.equal(peak,1);
        assert.equal(core.scene.children.length,calls.length);
        const far=manifest.chunks.find(c=>!calls.includes(c.file));
        const bounds=far.entries[0].bounds;
        const x=(bounds[0]+bounds[3])/2,z=(bounds[2]+bounds[5])/2;
        const before=calls.length;
        stream.update(x,z,0,model=>{added.push(model.scene.children[0].name);});
        stream.update(x,z,0,model=>{added.push(model.scene.children[0].name);});
        await new Promise(resolve=>setImmediate(resolve));
        assert(calls[before]);
        assert(!calls.slice(0,before).includes(calls[before]));
        assert.equal(added.length,1);
        assert.equal(new Set(calls).size,calls.length);
        assert.equal(network.concurrency,1);
        const fast=new api.CityChunkNetwork({downlink:30});
        assert.equal(fast.concurrency,3);
        assert.equal(fast.prioritizeProjectTransfers,false);
        assert.equal(new api.CityChunkNetwork({effectiveType:'3g'}).prioritizeProjectTransfers,true);
        assert.equal(new api.CityChunkNetwork({downlink:9}).prioritizeProjectTransfers,false);
        assert.equal(new api.CityChunkNetwork().prioritizeProjectTransfers,false);
        assert(fast.horizon(1000000)>network.horizon(1000000));
        assert(fast.horizon(1000000)>new api.CityChunkNetwork({downlink:1}).horizon(1000000));
        fast.observe(100000,1000);
        assert.equal(fast.concurrency,1);
        assert.equal(fast.prioritizeProjectTransfers,true);
    });
    it('retains unloaded building collision before a chunk is available',async()=>{
        const {OverviewCollision}=await import(base+'overview-collision.mjs');
        const b=manifest.chunks.flatMap(c=>c.entries).find(e=>e.colliders.length).colliders[0];
        const [x,y,z,x1,y1,z1]=b;
        const p=new THREE.Vector3((x+x1)/2,(y+y1)/2,(z+z1)/2);
        const out=new THREE.Vector3();
        const collision=new OverviewCollision(new THREE.Group(),[],[],[b]);
        collision.resolve(p,new THREE.Vector3(x-3,y,z-3),out);
        assert(out.distanceTo(p)>0.1);
    });
    it('preloads the manifest by default and falls back to the audited monolith on failure',async()=>{
        const {earlyCityAssets}=await import(base+'city-early-load.mjs');
        const {loadCityAssets}=await import(base+'city-assets.mjs');
        assert(earlyCityAssets('',true).some(x=>x.endsWith('chunks-v3/manifest.json')));
        assert.deepEqual(earlyCityAssets('',true).filter(x=>x.endsWith('.glb')).map(x=>x.split('/').at(-1)),['walkable.glb']);
        const readJson=async url=>JSON.parse(fs.readFileSync(src+url.slice('pack/'.length),'utf8'));
        const called=[];
        const loader=async url=>{called.push(url);return {url,scene:new THREE.Group()};};
        const options={astraStage1:true,splitStartup:true,meshopt:true,allowFogPack:true,readJson};
        const scene=await loadCityAssets('pack',loader,options);
        assert(scene.chunkStream);
        assert(scene.cityModel.url.endsWith('chunks-v3/city-core.glb'));
        assert(!called.some(x=>x.endsWith('city.startup.meshopt.glb')));
        const trafficCalled=[];
        const trafficLoader=async url=>{trafficCalled.push(url);return {url,scene:new THREE.Group()};};
        const deferred=await loadCityAssets('pack',trafficLoader,{...options,deferTraffic:true});
        assert(!trafficCalled.some(x=>x.endsWith('/vehicles.glb')||x.endsWith('/suv.glb')));
        assert.equal(deferred.vehicleModels,undefined);
        const loading=deferred.loadTrafficModels();
        assert.equal(loading,deferred.loadTrafficModels());
        await loading;
        assert.equal(trafficCalled.filter(x=>x.endsWith('/vehicles.glb')).length,1);
        trafficCalled.length=0;
        const severe=await loadCityAssets('pack',trafficLoader,{...options,disableTraffic:true});
        assert.equal(severe.vehicleModels,undefined);assert.equal(severe.loadTrafficModels,undefined);
        assert.equal(severe.loadSceneryActors,undefined);
        assert(!trafficCalled.some(x=>x.endsWith('/vehicles.glb')||x.endsWith('/suv.glb')));
        assert.equal(api.extremeCityConnection({}),false);
        assert.equal(api.extremeCityConnection({effectiveType:'3g',downlink:.4}),false);
        assert.equal(api.extremeCityConnection({effectiveType:'2g'}),true);
        assert.equal(api.extremeCityConnection({saveData:true}),true);
        const warn=console.warn;console.warn=()=>{};
        try {
            const fallback=await loadCityAssets('pack',async url=>{
                if(url.includes('chunks-v3/')||url.includes('chunks-v2/'))throw Error('missing');
                return loader(url);
            },options);
            assert.equal(fallback.chunkStream,undefined);
            assert(fallback.cityModel.url.endsWith('city.startup.meshopt.glb'));
        }finally{console.warn=warn;}
    });
});
