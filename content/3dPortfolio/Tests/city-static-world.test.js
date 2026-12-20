const assert = require('node:assert/strict');

describe('Static city matrices', () => {
    it('does not rewalk the stationary exterior but updates boats, late children and relocated roots', async () => {
        const {Group} = await import('three');
        const {cacheStaticCityWorld, keepCityTransformLive} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-static-world.mjs');
        const scene = new Group(), city = new Group(), street = new Group(), boat = new Group(), late = new Group();
        scene.add(city);
        city.add(street, boat);
        street.position.x = 2;
        keepCityTransformLive(boat);
        cacheStaticCityWorld(city);
        city.add(late);
        let updates = 0;
        const update = street.updateMatrixWorld;
        street.updateMatrixWorld = function(force) { updates++; update.call(this, force); };
        boat.position.x = 4;
        late.position.x = 7;
        scene.updateMatrixWorld(true);
        assert.equal(updates, 0);
        assert.equal(street.matrixWorld.elements[12], 2);
        assert.equal(boat.matrixWorld.elements[12], 4);
        assert.equal(late.matrixWorld.elements[12], 7);
        scene.position.x = 10;
        scene.updateMatrixWorld(true);
        assert.equal(updates, 1);
        assert.equal(street.matrixWorld.elements[12], 12);
        assert.equal(boat.matrixWorld.elements[12], 14);
    });
});
