const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const directory='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/chunks-v3/';
const manifest=JSON.parse(fs.readFileSync(directory+'manifest.json','utf8'));

describe('Progressive city skyline',()=>{
    it('keeps the nearby first frame while excluding the expensive distant skyline',async()=>{
        const {cityInitialChunks,cityProgressiveStartupFog,cityChunkDistance}=await import(base+'city-chunks.mjs');
        for(const aspect of [16/9,9/16,390/844]){
            const full=cityInitialChunks(manifest,aspect), near=cityInitialChunks(manifest,aspect,cityProgressiveStartupFog);
            assert(near.length>0 && near.length<full.length);
            assert(near.every(c=>full.includes(c)));
            assert(near.every(c=>cityChunkDistance(c,0,12)<cityProgressiveStartupFog+1));
            const sum=chunks=>manifest.core.gzipBytes+chunks.reduce((total,c)=>total+c.gzipBytes,0);
            assert(sum(near)<sum(full)*.94);
        }
    });
    it('keeps pending chunks in fog until their asynchronous scene mount finishes, then clears', async()=>{
        const {CityChunkNetwork,CityChunkStream,cityInitialChunks,cityProgressiveStartupFog,cityChunkDistance}=await import(base+'city-chunks.mjs');
        const {Group}=await import('three');
        const calls=[];
        const stream=new CityChunkStream(manifest,x=>x,async file=>{calls.push(file);return {scene:new Group()};},new CityChunkNetwork({saveData:true}));
        await stream.loadInitial(16/9,cityProgressiveStartupFog);
        const item=cityInitialChunks(manifest,16/9).find(c=>!calls.includes(c.file));
        const selected=c=>c===item;
        const prior=stream.coveredFogDistance(0,12,138,selected);
        assert.equal(prior,Math.max(28,cityChunkDistance(item,0,12)-3));
        assert.equal(stream.coveredFogDistance(0,12,50,selected),50);
        // A large group can have its closest piece behind the camera. Fog follows the
        // nearest visible piece instead of covering the walkable foreground.
        assert.equal(stream.coveredFogDistance(0,12,138,selected,()=>111),108);
        assert(stream.deferredBounds().length>0);
        let release;
        const gate=new Promise(r=>release=r);
        stream.update(0,12,138,()=>gate,selected);
        await new Promise(r=>setImmediate(r));
        assert.equal(stream.coveredFogDistance(0,12,138,selected),prior);
        release();
        await new Promise(r=>setImmediate(r));
        assert.equal(stream.coveredFogDistance(0,12,138,selected),138);
        assert.equal(calls.filter(c=>c===item.file).length,1);
    });
    it('cannot reveal a pending skyline gap merely because the orbit camera zooms or turns',async()=>{
        const {CityChunkCoverage,CityChunkStream,CityChunkNetwork,cityInitialChunks,cityProgressiveStartupFog}=await import(base+'city-chunks.mjs');
        const {Group}=await import('three');
        const coverage=new CityChunkCoverage(),stream=new CityChunkStream(manifest,x=>x,async()=>({scene:new Group()}),new CityChunkNetwork({saveData:true}));
        await stream.loadInitial(16/9,cityProgressiveStartupFog);
        const item=cityInitialChunks(manifest,16/9).find(c=>!stream.profile().loaded.includes(c.id));
        coverage.begin(0,-20,true);
        let visibleDistance=72;
        const d=c=>coverage.distance(c,c===item?visibleDistance:Infinity);
        const visible=c=>Number.isFinite(d(c));
        assert.equal(stream.coveredFogDistance(0,-20,138,visible,d),69);
        visibleDistance=Infinity;
        coverage.begin(0,-20,true); // zoom changes the frustum, not the focus
        assert.equal(stream.coveredFogDistance(0,-20,138,visible,d),69);
        stream.update(0,-20,138,()=>{},visible);
        await new Promise(r=>setImmediate(r));
        assert.equal(stream.coveredFogDistance(0,-20,138,visible,d),138);
        coverage.begin(10,-20,true); // panning opens a new coverage area
        assert.equal(d(item),Infinity);
    });
    it('does not leave an opaque fog bank forever if a nonessential chunk fails', async()=>{
        const {CityChunkNetwork,CityChunkStream,cityInitialChunks,cityProgressiveStartupFog}=await import(base+'city-chunks.mjs');
        const {Group}=await import('three');
        const selected=cityInitialChunks(manifest,16/9,cityProgressiveStartupFog);
        const pending=cityInitialChunks(manifest,16/9).find(c=>!selected.includes(c));
        const stream=new CityChunkStream(manifest,x=>x,async file=>{
            if(file===pending.file)throw Error('missing');
            return {scene:new Group()};
        },new CityChunkNetwork({saveData:true}));
        await stream.loadInitial(16/9,cityProgressiveStartupFog);
        const filter=c=>c===pending;
        assert(stream.coveredFogDistance(0,12,138,filter)<138);
        const warn=console.warn;console.warn=()=>{};
        try{
            stream.update(0,12,138,()=>{},filter);
            await new Promise(r=>setImmediate(r));
            assert.equal(stream.coveredFogDistance(0,12,138,filter),138);
        }finally{console.warn=warn;}
    });
    it('imports the exact installed, licensed Three.js browser build from the same server',()=>{
        const html=fs.readFileSync('content/3dPortfolio/index.ejs','utf8');
        const pkg=require('../../../package.json');
        assert(html.includes('/vendor/three-'+pkg.devDependencies.three+'/build/three.module.js'));
        assert(!html.includes('unpkg.com/three'));
        const vendor=['LICENSE','build/three.module.js','build/three.core.js','examples/jsm/controls/OrbitControls.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/libs/meshopt_decoder.module.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js'];
        const src=fs.readFileSync('build.ts','utf8');
        for(const file of vendor){
            assert(fs.existsSync(path.join('node_modules/three',file)),file);
            assert(src.includes("'"+file+"'"),file);
        }
    });
    it('reports only actual completed initial core and chunks, including parallel workers',async()=>{
        const {CityChunkNetwork,CityChunkStream,cityInitialChunks,cityProgressiveStartupFog}=await import(base+'city-chunks.mjs');
        const {Group}=await import('three');const events=[],calls=[];
        const stream=new CityChunkStream(manifest,x=>x,async file=>{calls.push(file);return {scene:new Group()};},new CityChunkNetwork({downlink:10}));
        await stream.loadInitial(16/9,cityProgressiveStartupFog,undefined,(done,total)=>events.push([done,total]));
        const total=1+cityInitialChunks(manifest,16/9,cityProgressiveStartupFog).length;
        assert.equal(calls.length,total);assert.deepEqual(events,Array.from({length:total+1},(_,i)=>[i,total]));
    });});
