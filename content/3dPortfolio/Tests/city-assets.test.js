// Startup asset scheduling regression developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('City asset loading', () => {
    it('starts project GLBs from the catalog without waiting for city.glb', async () => {
        const { loadCityAssets } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-assets.mjs');
        const requested = [];
        let finishCity;
        const heldCity = new Promise(resolve => { finishCity = resolve; });
        const loadModel = url => {
            requested.push(url);
            return url.endsWith('/city.glb') ? heldCity : Promise.resolve({ url });
        };
        const building = { technical_name: 'games', url: 'buildings/GamesM2023.glb' };
        const readJson = async url => url.endsWith('/building-catalog.json')
            ? { models: [building, { technical_name: null, url: 'not-an-interior.glb' }] }
            : { url };

        const loading = loadCityAssets('pack', loadModel, { readJson });
        await Promise.resolve();
        assert.deepEqual(requested, ['pack/city.glb', 'pack/vehicles.glb', 'pack/buildings/GamesM2023.glb']);
        finishCity({ url: 'pack/city.glb' });
        const { cityModel, projectModels } = await loading;
        assert.equal(cityModel.url, 'pack/city.glb');
        assert.deepEqual(projectModels, [{ data: building, model: { url: 'pack/buildings/GamesM2023.glb' } }]);
    });
});
