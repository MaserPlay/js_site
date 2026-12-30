const assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto'),zlib=require('node:zlib');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const dir=pack+'astra-stage1/chunks-v3/';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const parse=b=>{const n=b.readUInt32LE(12);return {d:JSON.parse(b.toString('utf8',20,20+n)),bin:b.subarray(28+n)};};
const range=(b,v)=>b.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);
describe('Compact procedural city lawn',()=>{
    it('changes just the lawn source image bytes and preserves all geometry, materials, UVs, normal-map bindings and other images',async()=>{
        const {cityV3ProceduralLawnCore,cityV3LosslessCore}=await import(base+'city-collision-assets.mjs');
        const original=fs.readFileSync(dir+cityV3LosslessCore.file),candidate=fs.readFileSync(dir+cityV3ProceduralLawnCore.file);
        assert.equal(hash(candidate),cityV3ProceduralLawnCore.sha256);
        assert.equal(candidate.length,cityV3ProceduralLawnCore.bytes);
        assert.equal(zlib.gzipSync(candidate).length,cityV3ProceduralLawnCore.gzipBytes);
        const {d:a,bin:x}=parse(original),{d:b,bin:y}=parse(candidate);
        for(const k of Object.keys(a))if(!['bufferViews','buffers'].includes(k))assert.deepEqual(a[k],b[k],k);
        const image=a.images.find(i=>i.name==='lawn_albedo');
        assert.equal(a.bufferViews[image.bufferView].byteLength,849282);
        assert.equal(b.bufferViews[image.bufferView].byteLength,9670);
        let geometry=0;
        for(const [i,v] of a.bufferViews.entries()){
            const next=b.bufferViews[i],ex=v.extensions?.EXT_meshopt_compression;
            if(ex?.buffer===0){assert(range(x,ex).equals(range(y,next.extensions.EXT_meshopt_compression)),String(i));geometry++;}
            if(v.buffer===0&&i!==image.bufferView)assert(range(x,v).equals(range(y,next)),String(i));
        }
        assert.equal(geometry,1879);
    });
    it('chooses the compact asset when requested by visitor policy, and falls back to canonical core on failure',async()=>{
        const {Group}=await import('three');
        const {loadCityAssets}=await import(base+'city-assets.mjs');
        const {cityV3ProceduralLawnCore,cityV3LosslessCore}=await import(base+'city-collision-assets.mjs');
        const options={meshopt:true,astraStage1:true,splitStartup:true,allowFogPack:true,disableTraffic:true,useLosslessCore:true,
            readJson:async url=>JSON.parse(fs.readFileSync(pack+url.slice('pack/'.length),'utf8'))};
        const load=async url=>({url,scene:new Group()});
        const calls=[];
        const alternate=async(url,sha)=>{calls.push({url,sha});return load(url);};
        const defaultCore=await loadCityAssets('pack',load,{...options,loadLosslessCore:alternate});
        assert(defaultCore.cityModel.url.endsWith(cityV3LosslessCore.file));
        const lawn=await loadCityAssets('pack',load,{...options,proceduralLawn:true,loadLosslessCore:alternate});
        assert(lawn.cityModel.url.endsWith(cityV3ProceduralLawnCore.file));
        assert.equal(calls.at(-1).sha,cityV3ProceduralLawnCore.sha256);
        const warn=console.warn;console.warn=()=>{};
        try{
            const failure=await loadCityAssets('pack',load,{...options,proceduralLawn:true,loadLosslessCore:async()=>{throw Error('Unavailable');}});
            assert(failure.cityModel.url.endsWith('/city-core.glb'));
        }finally{console.warn=warn;}
    });
    it('uses the shader tile by default for visitors while preserving comparison and debug choices',async()=>{
        const {cityLawnMode,wantsCityLosslessCore}=await import(base+'city-collision-assets.mjs');
        assert.equal(cityLawnMode(''),'shader');
        assert.equal(cityLawnMode('city-lawn=shader'),'shader');
        assert.equal(cityLawnMode('city-lawn=tile'),'tile');
        assert.equal(cityLawnMode('city-lawn=texture'),'texture');
        assert.equal(cityLawnMode('city-lawn=0'),'texture');
        assert.equal(cityLawnMode('',true),'texture');
        assert.equal(cityLawnMode('city-lawn=shader',true),'shader');
        assert.equal(wantsCityLosslessCore('core-lossless=0'),false);
    });
    it('does not replace the original shader unless exactly the verified tile-only mode marked this material',async()=>{
        const T=await import('three');
        const {grassMaterial}=await import(base+'city-grass.mjs');
        const mat=new T.MeshStandardMaterial({name:'Exposition / textured lawn / 2 metre tile'});
        mat.userData.city_v20_grass=true;
        assert.notEqual(grassMaterial(mat),mat);
        mat.userData.cityProceduralLawnTileOnly=true;
        assert.equal(grassMaterial(mat),mat);
    });
});
