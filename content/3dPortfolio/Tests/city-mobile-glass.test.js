const assert = require('node:assert/strict');

describe('City mobile glass', () => {
    it('uses a cheap pane, leaves the vehicle body solid, and restores full glass', async () => {
        const T = await import('three');
        const { CityMobileGlass } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-mobile-glass.mjs');
        const pane = new T.MeshPhysicalMaterial({transmission: 1});
        const car = new T.MeshPhysicalMaterial({transmission: 1, transmissionMap: new T.Texture()});
        const root = new T.Group().add(new T.Mesh(undefined, pane), new T.Mesh(undefined, car));
        const glass = new CityMobileGlass();
        glass.setSimple(true);
        glass.track(root);
        glass.track(root);
        assert.equal(pane.transmission, 0);
        assert.equal(pane.transparent, true);
        assert.equal(pane.depthWrite, false);
        assert.equal(pane.forceSinglePass, true);
        assert.ok(Math.abs(pane.opacity - .28) < 1e-8);
        assert.deepEqual([car.transmission, car.transparent, car.opacity], [0, false, 1]);
        glass.setSimple(false);
        assert.deepEqual([pane.transmission, pane.transparent, pane.depthWrite, pane.forceSinglePass, pane.opacity],
            [1, false, true, false, 1]);
        assert.equal(car.transmission, 1);
    });
});
