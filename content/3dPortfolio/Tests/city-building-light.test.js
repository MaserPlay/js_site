const assert = require('node:assert/strict');


describe('3D city building contrast', function () {
    const ready = import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-building-light.mjs');

    it('dims exported backdrop buildings without changing neighboring objects', async function () {
        const { dimBackgroundBuildings } = await ready;
        const { Group, Mesh, MeshStandardMaterial, PropertyBinding } = await import('three');
        const shared = new MeshStandardMaterial({color: 0x68796a});
        const city = new Group();
        const road = new Mesh(undefined, shared);
        const roots = ['Skyline v09 • Round 94', 'Urban district v19 • 10',
            'Street v25 / 0 / CHAMFER_OFFICE / building', 'URBAN v24 • 1 • TOWNHOUSE • готовое здание'];
        const buildings = roots.map(name => {
            const group = new Group(), mesh = new Mesh(undefined, shared);
            group.name = PropertyBinding.sanitizeNodeName(name);
            group.add(mesh);
            city.add(group);
            return mesh;
        });
        city.add(road);
        dimBackgroundBuildings(city);
        for (const building of buildings) {
            assert.notEqual(building.material, shared, building.parent.name);
            assert.equal(building.material, buildings[0].material);
            assert(building.material.color.r < shared.color.r);
        }
        assert.equal(road.material, shared);
    });
    it('brightens only project walls and preserves cast, glass, paving and authored emission', async function () {
        const { brightenProjectFacades } = await ready;
        const { Group, Mesh, MeshStandardMaterial, MeshPhysicalMaterial } = await import('three');
        const root = new Group();
        const wall = new Mesh(undefined, new MeshStandardMaterial({name:'wall', color:0x688085}));
        const original = wall.material;
        wall.castShadow = wall.receiveShadow = true;
        const pavement = new Mesh(undefined, new MeshStandardMaterial({name:'City v09 paving'}));
        const glass = new Mesh(undefined, new MeshPhysicalMaterial({transmission:.75}));
        const preview = new Mesh(undefined, original);
        preview.userData.projectWindowPreview = true;
        const sign = new Mesh(undefined, new MeshStandardMaterial({name:'wall sign'}));
        const accent = new Mesh(undefined, new MeshStandardMaterial({emissive:0xff00cc, emissiveIntensity:.42}));
        root.add(wall, pavement, glass, preview, sign, accent);
        const intact = [pavement, glass, preview, sign].map(mesh => mesh.material);
        brightenProjectFacades([root]);
        assert(wall.material.color.r > original.color.r);
        assert(wall.material.emissive.getHex() > 0);
        assert.deepEqual([wall.castShadow, wall.receiveShadow, wall.userData.skipProjectShadowReceive], [true, false, true]);
        assert.deepEqual([pavement, glass, preview, sign].map(mesh => mesh.material), intact);
        assert.equal(accent.material.emissive.getHex(), 0xff00cc);
        assert.equal(accent.material.emissiveIntensity, .42);
    });
});
