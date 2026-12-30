const assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto'),zlib=require('node:zlib');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const dir=pack+'astra-stage1/chunks-v3/';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const parse=b=>{const n=b.readUInt32LE(12);return {d:JSON.parse(b.toString('utf8',20,20+n)),bin:b.subarray(28+n)};};
const range=(b,v)=>b.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);

describe('Audited optional lossless core',()=>{
    it('pins the original and candidate; every non-image data view, transform, material and accessor is preserved',async()=>{
        const {cityV3LosslessCore,cityV3LosslessSourceSha}=await import(base+'city-collision-assets.mjs');
        const original=fs.readFileSync(dir+'city-core.glb'),alternate=fs.readFileSync(dir+cityV3LosslessCore.file);
        assert.equal(hash(original),cityV3LosslessSourceSha);
        assert.equal(hash(alternate),cityV3LosslessCore.sha256);
        assert.equal(alternate.length,cityV3LosslessCore.bytes);
        assert.equal(zlib.gzipSync(alternate).length,cityV3LosslessCore.gzipBytes);
        assert(zlib.gzipSync(alternate).length<zlib.gzipSync(original).length*.76);
        const {d:a,bin:x}=parse(original),{d:b,bin:y}=parse(alternate);
        for(const key of Object.keys(a))if(!['bufferViews','buffers','images','textures'].includes(key))assert.deepEqual(a[key],b[key],key);
        const imageViews=new Set(a.images.map(i=>i.bufferView));
        let count=0;
        for(const [i,v] of a.bufferViews.entries()){
            const next=b.bufferViews[i],ex=v.extensions?.EXT_meshopt_compression;
            if(ex?.buffer===0){assert(range(x,ex).equals(range(y,next.extensions.EXT_meshopt_compression)),String(i));count++;}
            if(v.buffer===0&&!imageViews.has(i))assert(range(x,v).equals(range(y,next)),String(i));
        }
        assert.equal(count,1879);
        let webp=0;
        for(const [i,image] of a.images.entries()){
            const next=b.images[i];
            assert.equal(next.bufferView,image.bufferView);
            assert.equal(next.name,image.name);
            if(next.mimeType==='image/webp'){
                webp++;
                for(const t of b.textures)assert.notEqual(t.source,i,'WebP uses the glTF extension source');
                assert(b.textures.some(t=>t.extensions?.EXT_texture_webp?.source===i));
                const bytes=range(y,b.bufferViews[next.bufferView]);
                assert.equal(bytes.toString('ascii',12,16),'VP8L');
            }else assert(range(x,a.bufferViews[image.bufferView]).equals(range(y,b.bufferViews[next.bufferView])));
        }
        assert.equal(webp,16);
    });

    it('loads the opt-in candidate only for valid v3; ordinary startup and failed decoding use original', async()=>{
        const {Group}=await import('three');
        const {loadCityAssets}=await import(base+'city-assets.mjs');
        const {cityV3LosslessCore}=await import(base+'city-collision-assets.mjs');
        const options={meshopt:true,astraStage1:true,splitStartup:true,allowFogPack:true,disableTraffic:true,
            readJson:async url=>JSON.parse(fs.readFileSync(pack+url.slice('pack/'.length),'utf8'))};
        const normal=[],variants=[];
        const load=async url=>{normal.push(url);return {url,scene:new Group()};};
        const alternative=async(url,sha)=>{variants.push(url);assert.equal(sha,cityV3LosslessCore.sha256);return {url,scene:new Group()};};
        let result=await loadCityAssets('pack',load,{...options,loadLosslessCore:alternative});
        assert(result.cityModel.url.endsWith('/chunks-v3/city-core.glb'));
        assert.equal(variants.length,0);
        normal.length=0;
        result=await loadCityAssets('pack',load,{...options,loadLosslessCore:alternative,useLosslessCore:true});
        assert(result.cityModel.url.endsWith('/chunks-v3/city-core.lossless.glb'));
        assert.equal(variants.length,1);
        assert(!normal.some(url=>url.endsWith('/city-core.glb')));
        const warn=console.warn;console.warn=()=>{};
        try{
            normal.length=0;
            result=await loadCityAssets('pack',load,{...options,useLosslessCore:true,loadLosslessCore:async()=>{throw Error('no decoder');}});
            assert(result.cityModel.url.endsWith('/chunks-v3/city-core.glb'));
            assert(!normal.some(url=>url.includes('chunks-v2')));
            result=await loadCityAssets('pack',load,{...options,useLosslessCore:true,loadLosslessCore:alternative,loadCollisionModel:async()=>{throw Error('invalid proxy');}});
            assert(result.cityModel.url.endsWith('/chunks-v2/city-core.glb'));
            assert.equal(variants.length,1);
        }finally{console.warn=warn;}
    });

    it('requires actual successful embedded VP8L decode', async()=>{
        const {supportsCityLosslessWebP,wantsCityLosslessCore}=await import(base+'city-collision-assets.mjs');
        assert.equal(wantsCityLosslessCore(''),true);
        assert.equal(wantsCityLosslessCore('core-lossless=0'),false);
        assert.equal(wantsCityLosslessCore('',true),false);
        assert.equal(wantsCityLosslessCore('core-lossless=1',true),true);
        const old=globalThis.createImageBitmap;let closed=0;
        try{
            delete globalThis.createImageBitmap;
            assert.equal(await supportsCityLosslessWebP(),false);
            globalThis.createImageBitmap=async()=>{throw Error('unsupported');};
            assert.equal(await supportsCityLosslessWebP(),false);
            globalThis.createImageBitmap=async(blob,options)=>{
                assert.equal(blob.type,'image/webp');assert.equal(options.colorSpaceConversion,'none');
                return {width:1,height:1,close(){closed++;}};
            };
            assert.equal(await supportsCityLosslessWebP(),true);
            assert.equal(await supportsCityLosslessWebP('Mozilla Version/16.6 Safari/605.1.15'),false);
            assert.equal(await supportsCityLosslessWebP('Mozilla Firefox/97.0'),false);
            assert.equal(closed,1);
        }finally{if(old===undefined)delete globalThis.createImageBitmap;else globalThis.createImageBitmap=old;}
    });
});
