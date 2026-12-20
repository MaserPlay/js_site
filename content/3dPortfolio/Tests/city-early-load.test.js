const assert = require('node:assert/strict');

describe('Early city requests', () => {
    it('preloads one city model and first-frame JSON, never fallback GLBs, on the ordinary path', async () => {
        const {earlyCityAssets} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-early-load.mjs');
        const normal = earlyCityAssets('', true);
        assert.equal(normal.filter(url => url.endsWith('.glb')).length, 1);
        assert.ok(normal.some(url => url.endsWith('/astra-stage1/city.startup.meshopt.glb')));
        assert.ok(normal.some(url => url.endsWith('/astra-stage1/road-network.json')));
        for (const candidates of [earlyCityAssets('', false), earlyCityAssets('?astra-stage1=0', true)]) {
            assert.ok(candidates.every(url => !url.endsWith('.glb')));
            assert.ok(candidates.length > 0);
        }
        assert.deepEqual(earlyCityAssets('?debug=1&startup-early=0', true), []);
        assert.deepEqual(earlyCityAssets('?startup-early=0', true), normal);
    });
});
