const assert = require('node:assert/strict');

describe('Early city requests', () => {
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
