// Verify original geometry and identity survive compression (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const originalNetwork = JSON.parse(fs.readFileSync(pack + 'road-network.json','utf8'));
function readOpen(name) {
    const fd = fs.openSync(pack + name, 'r');
    const read = (len, offset) => {
        const buffer = Buffer.alloc(len);
        assert.equal(fs.readSync(fd, buffer, 0, len, offset),len);
        return buffer;
    };
    const header = read(20,0);
    assert.equal(header.toString('ascii',0,4), 'glTF');
    const size = header.readUInt32LE(12);
    return { read, json: JSON.parse(read(size,20).toString()), bin: 28 + size, close: () => fs.closeSync(fd) };
}
describe('Lossless packed city', () => {
    it('keeps the same scene and decodes sample geometry and textures without changes', async () => {
        const { MeshoptDecoder } = await import('meshoptimizer');
        await MeshoptDecoder.ready;
        const baseline = readOpen('city.glb'), packed = readOpen('city.meshopt.glb');
        try {
            assert.ok(fs.statSync(pack+'city.meshopt.glb').size < fs.statSync(pack+'city.glb').size * .52);
            const a = baseline.json, b = packed.json;
            assert.deepEqual(a.nodes,b.nodes);
            assert.deepEqual(a.meshes,b.meshes);
            assert.deepEqual(a.materials,b.materials);
            assert.deepEqual(a.accessors,b.accessors);
            assert.ok(b.extensionsRequired.includes('EXT_meshopt_compression'));
            const encodedViews = b.bufferViews.flatMap((view, index) =>
                view.extensions?.EXT_meshopt_compression ? [index] : []);
            assert.equal(encodedViews.length, 5603);
            for (const i of [0,3,24,113,1001,1999,5602].map(n => encodedViews[n])) {
                const old = a.bufferViews[i], view = b.bufferViews[i].extensions.EXT_meshopt_compression;
                assert.ok(view);
                const output = Buffer.alloc(view.count*view.byteStride);
                const encoded = packed.read(view.byteLength,packed.bin+view.byteOffset);
                MeshoptDecoder.decodeGltfBuffer(output,view.count,view.byteStride,encoded,view.mode,view.filter);
                assert.deepEqual(output,baseline.read(old.byteLength,baseline.bin+(old.byteOffset??0)));
            }
            for(const image of a.images){
                const av=a.bufferViews[image.bufferView], bv=b.bufferViews[image.bufferView];
                assert.deepEqual(packed.read(bv.byteLength,packed.bin+(bv.byteOffset??0)),
                    baseline.read(av.byteLength,baseline.bin+(av.byteOffset??0)));
            }
        } finally { baseline.close();packed.close(); }
    });
    it('uses Meshopt only for the matching export and falls back to the original GLB', async () => {
        const {loadCityAssets}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-assets.mjs');
        const warnings=console.warn;
        console.warn=()=>{};
        try {
            const cases=[
                [true,originalNetwork,false,'city.meshopt.glb',['city.meshopt.glb']],
                [true,originalNetwork,true,'city.glb',['city.meshopt.glb','city.glb']],
                [false,originalNetwork,false,'city.glb',['city.glb']],
                [true,{...originalNetwork,citySha256:'another city'},false,'city.glb',['city.glb']],
            ];
            for(const [meshopt,network,fail,expected,expectedRequests] of cases){
                const log=[];
                const readJson=async url=>url.endsWith('/road-network.json')?network:{models:[],buildings:[]};
                const load=async url=>{
                    const file=url.split('/').at(-1);
                    if(file.startsWith('city.')) log.push(file);
                    if(file==='city.meshopt.glb'&&fail) throw new Error('Not available');
                    return {file};
                };
                const result=await loadCityAssets('pack',load,{meshopt,readJson});
                assert.equal(result.cityModel.file,expected);
                assert.deepEqual(log,expectedRequests);
            }
        } finally { console.warn=warnings; }
    });
});
