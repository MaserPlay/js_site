const assert = require('node:assert/strict');

describe('City HTTP asset URLs', () => {
    it('uses the same content address for early preloads and lazy requests', async () => {
        const { versionCityAssetUrl: url } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-asset-url.mjs');
        const hash = 'a'.repeat(64);
        const versions = { 'exports/city.glb': hash };
        const root = 'https://example.com/content/3dPortfolio';
        const address = '/content/3dPortfolio/Public/exports/city.glb?v=' + hash;
        assert.equal(url('Public/exports/city.glb', versions, root + '/'), address);
        assert.equal(url(address, versions, root + '/?project=quickvox'), address);
        assert.equal(url('Public/exports/city.glb', versions, root + '/quickvox'), address);
        assert.equal(url('Public/exports/city.glb', {}, root + '/'), address.split('?')[0]);
        assert.equal(url('https://cdn.example.com/content/3dPortfolio/Public/exports/city.glb', versions, root),
            'https://cdn.example.com/content/3dPortfolio/Public/exports/city.glb');
    });
});
