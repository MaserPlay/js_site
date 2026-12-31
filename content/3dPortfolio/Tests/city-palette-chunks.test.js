// Reversible RGB palette visual alternatives retain canonical collision manifest.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const source=path.resolve(__dirname,'../Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/chunks-v3/manifest.json');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
describe('Certified RGB palette chunk alternatives',()=>{
    it('ties alternate files to exact original chunk identities and smaller compressed size',async()=>{
        const {cityPaletteAlternates}=await import(base+'city-palette-chunks.mjs');
        const manifest=JSON.parse(fs.readFileSync(source,'utf8')),before=JSON.stringify(manifest);
        const alternates=cityPaletteAlternates(manifest,async()=>({}));
        assert(alternates.size>10);
        for(const [id,row] of alternates){const chunk=manifest.chunks.find(c=>c.id===id);assert(row.file.gzipBytes<chunk.gzipBytes);assert.equal(row.file.file,id+'.palette-v2.glb');}
        const one=manifest.chunks.find(c=>alternates.has(c.id));one.sha256='f'.repeat(64);
        assert(!cityPaletteAlternates(manifest,async()=>({})).has(one.id));
        one.sha256=JSON.parse(before).chunks.find(c=>c.id===one.id).sha256;
        assert.equal(JSON.stringify(manifest),before);
    });
    it('selects available compact chunks for normal visitors and leaves debug/rollback in control',async()=>{
        const {wantsCityPaletteChunks}=await import(base+'city-assets.mjs');
        const versions={'exports/model/astra-stage1/chunks-v3/city-chunk-01.palette-v2.glb':'a'.repeat(64)};
        assert.equal(wantsCityPaletteChunks('',{}),false);
        assert.equal(wantsCityPaletteChunks('',versions),true);
        assert.equal(wantsCityPaletteChunks('debug=1',versions),false);
        assert.equal(wantsCityPaletteChunks('city-palette-chunks=0',versions),false);
        assert.equal(wantsCityPaletteChunks('debug=1&city-palette-chunks=1',versions),true);
    });
    it('includes the audited asset bytes, with an availability gate for builds lacking the optional files',async()=>{
        const {cityPaletteAlternates}=await import(base+'city-palette-chunks.mjs');
        const manifest=JSON.parse(fs.readFileSync(source,'utf8'));
        const map=cityPaletteAlternates(manifest,async()=>({}));
        assert.equal(map.size,21);
        for(const {file} of map.values()){
            const bytes=fs.readFileSync(path.join(path.dirname(source),file.file));
            assert.equal(bytes.length,file.bytes);
            assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),file.sha256);
        }
        assert.equal(cityPaletteAlternates(manifest,async()=>({}),()=>false).size,0);
        const only=[...map.values()][0].file;
        const selected=cityPaletteAlternates(manifest,async()=>({}),(f,h)=>f===only.file&&h===only.sha256);
        assert.equal(selected.size,1);
    });
    it('loads the verified alternative once and falls back to the original on decode or hash failure',async()=>{
        const {CityChunkStream,CityChunkNetwork}=await import(base+'city-chunks.mjs');
        const {cityPaletteAlternates}=await import(base+'city-palette-chunks.mjs');
        const T=await import('three'),manifest=JSON.parse(fs.readFileSync(source,'utf8')),calls=[],verified=[];
        const model=()=>({scene:new T.Group()});
        const alternate=cityPaletteAlternates(manifest,async(url,hash)=>{
            verified.push([url,hash]);if(verified.length===1)throw Error('Invalid alternate SHA');return model();
        });
        const stream=new CityChunkStream(manifest,x=>x,async(url)=>{calls.push(url);return model()},new CityChunkNetwork({effectiveType:'2g'}),alternate);
        const warning=console.warn;console.warn=()=>{};
        try{await stream.loadInitial(16/9)}finally{console.warn=warning}
        assert(verified.length>1);
        const first=verified[0][0].replace('.palette-v2.glb','.glb');
        assert(calls.includes(first));
        for(const [url,sha] of verified.slice(1)){const id=url.replace('.palette-v2.glb','');assert.equal(alternate.get(id).file.sha256,sha);assert(!calls.includes(id+'.glb'))}
    });
});