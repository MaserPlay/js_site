const assert = require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto');

describe('Early city requests', () => {
    it('only preloads one exact verified visual core by default for verified visitor startup or when explicitly requested',async()=>{
        const {earlyCoreFile,cityStartupPack}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-early-load.mjs');
        const names=['building-catalog.json','building-placements.json','camera-area.json','astra-stage1/road-network.json',
            'astra-stage1/priority-approaches.json','astra-stage1/chunks-v3/manifest.json','astra-stage1/chunks-v3/collision.json',
            'astra-stage1/chunks-v3/walkable.glb','astra-stage1/chunks-v3/city-core.lawn.glb','astra-stage1/chunks-v3/city-core.lossless.glb'];
        const root='content/3dPortfolio/'+cityStartupPack+'/';
        const prefix=cityStartupPack.slice('Public/'.length)+'/';
        const versions=Object.fromEntries(names.map(name=>[prefix+name,crypto.createHash('sha256').update(fs.readFileSync(root+name)).digest('hex')]));
        const opt='?startup-core-preload=1';
        assert.equal(earlyCoreFile(opt,versions,true),cityStartupPack+'/astra-stage1/chunks-v3/city-core.lawn.glb');
        assert.equal(earlyCoreFile(opt+'&city-lawn=tile',versions,true),cityStartupPack+'/astra-stage1/chunks-v3/city-core.lawn.glb');
        assert.equal(earlyCoreFile(opt+'&city-lawn=texture',versions,true),cityStartupPack+'/astra-stage1/chunks-v3/city-core.lossless.glb');
        assert.equal(earlyCoreFile('',versions,true),cityStartupPack+'/astra-stage1/chunks-v3/city-core.lawn.glb');
        for(const search of ['?city-network-priority=0','?startup-core-preload=0',opt+'&core-lossless=0',opt+'&debug=1',opt+'&astra-stage1=0'])
            assert.equal(earlyCoreFile(search,versions,true),undefined,search);
        assert.equal(earlyCoreFile(opt,versions,false),undefined);
        assert.equal(earlyCoreFile(opt,{...versions,[prefix+'camera-area.json']:'0'.repeat(64)},true),undefined);
        assert.equal(earlyCoreFile(opt,{...versions,[prefix+'astra-stage1/chunks-v3/city-core.lawn.glb']:'0'.repeat(64)},true),undefined);
    });
    it('preloads only critical metadata and the small verified walkable proxy, never visual GLBs', async () => {
        const {earlyCityAssets} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-early-load.mjs');
        const normal = earlyCityAssets('', true);
        assert.deepEqual(normal.filter(url => url.endsWith('.glb')).map(url=>url.split('/').at(-1)), ['walkable.glb']);
        assert.ok(normal.some(url=>url.endsWith('vehicle-catalog.json')));
        assert.ok(normal.some(url=>url.endsWith('project-interiors-v1/manifest.json')));
        assert.ok(normal.some(url=>url.endsWith('project-interiors-v1/shell-bounds.json')));
        assert(!earlyCityAssets('',true,true).some(url=>url.endsWith('shell-bounds.json')));
        assert(!earlyCityAssets('?debug=1&project-swap=1',true).some(url=>url.endsWith('shell-bounds.json')));
        assert(!earlyCityAssets('?project-lod=0',true).some(url=>url.includes('project-interiors-v1/')));
        assert.ok(normal.some(url => url.endsWith('/astra-stage1/chunks-v3/manifest.json')));
        assert.ok(normal.some(url => url.endsWith('/astra-stage1/road-network.json')));
        for (const candidates of [earlyCityAssets('', false), earlyCityAssets('?astra-stage1=0', true)]) {
            assert.ok(candidates.every(url => !url.endsWith('.glb')));
            assert.ok(candidates.length > 0);
        }
        assert.deepEqual(earlyCityAssets('?debug=1&startup-early=0', true), []);
        assert.deepEqual(earlyCityAssets('?startup-early=0', true), normal);
    });
});
