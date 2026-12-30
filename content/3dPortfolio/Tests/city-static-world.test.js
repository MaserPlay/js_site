const assert = require('node:assert/strict');

describe('Static city matrices', () => {
    it('uses the stationary transform cache by default with an explicit diagnostic rollback',async()=>{
        const {cityStaticCacheEnabled}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-static-world.mjs');
        assert.equal(cityStaticCacheEnabled('',false),true);
        assert.equal(cityStaticCacheEnabled('',true),true);
        assert.equal(cityStaticCacheEnabled('?city-static-cache=1',false),true);
        assert.equal(cityStaticCacheEnabled('?city-static-cache=0',true),false);
    });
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

describe('Streamed static city matrices',()=>{
    it('caches only explicitly static late geometry and invalidates when a branch becomes live',async()=>{
        const {Group}=await import('three');
        const {cacheStaticCityWorld,cacheStaticCityBranch,keepCityTransformLive}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-static-world.mjs');
        const scene=new Group(), city=new Group(), branch=new Group(), leaf=new Group(), moving=new Group();
        scene.add(city); cacheStaticCityWorld(city);
        city.add(branch,moving);branch.add(leaf);
        branch.position.x=5;leaf.position.x=3; cacheStaticCityBranch(city,branch);
        let updates=0;
        const original=branch.updateMatrixWorld;
        branch.updateMatrixWorld=function(force){updates++;original.call(this,force);};
        for(let i=0;i<120;i++){moving.position.x=i;scene.updateMatrixWorld(true);}
        assert.equal(updates,0);
        assert.equal(leaf.matrixWorld.elements[12],8);
        assert.equal(moving.matrixWorld.elements[12],119);
        keepCityTransformLive(leaf);leaf.position.x=10;scene.updateMatrixWorld(true);
        assert.equal(updates,1);assert.equal(leaf.matrixWorld.elements[12],15);
    });
});
