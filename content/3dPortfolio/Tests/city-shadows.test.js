// Shadow setup and fog regression tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');
let THREE, CityShadowMap, markCityShadowMeshes, isBoundedCityShadowCaster, CityFogCulling, shadowNormalBias;

before(async () => {
    THREE = await import('three');
    ({ CityShadowMap, markCityShadowMeshes, isBoundedCityShadowCaster, shadowNormalBias } =
        await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-shadows.mjs'));
    ({ CityFogCulling } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog-culling.mjs'));
});

describe('Bounded night shadows', () => {
    it('marks opaque architecture, skin and car bodies but not standalone glass or water', () => {
        const group = new THREE.Group();
        const geometry = new THREE.BoxGeometry();
        const building = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
        const actor = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ alphaTest: 0.4 }));
        const glass = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ transmission: 0.9 }));
        const water = new THREE.Mesh(geometry, new THREE.ShaderMaterial());
        const atlas = new THREE.MeshPhysicalMaterial({
            name: 'Vehicles • shared PBR atlas', transmission: 1, transmissionMap: new THREE.Texture(),
        });
        const cars = new THREE.InstancedMesh(geometry, atlas, 2);
        group.add(building, actor, glass, water, cars);
        markCityShadowMeshes(group);
        for (const mesh of [building, actor, cars]) {
            assert.equal(mesh.castShadow, true);
            assert.equal(mesh.receiveShadow, true);
            assert.equal(isBoundedCityShadowCaster(mesh), true);
        }
        for (const mesh of [glass, water]) {
            assert.equal(mesh.castShadow, false);
            assert.equal(mesh.receiveShadow, false);
        }
    });

    it('enables shadows before drawing the final graph and refreshes one bounded moon map', () => {
        const scene = new THREE.Scene();
        let hookCalls = 0;
        scene.onBeforeRender = () => hookCalls++;
        const moon = new THREE.DirectionalLight();
        const lamp = new THREE.SpotLight();
        scene.add(moon, lamp);
        const map = new CityShadowMap(scene, moon);
        const tiledTrees = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
        scene.add(tiledTrees);
        const renderer = { shadowMap: { enabled: false } };
        scene.onBeforeRender(renderer);
        scene.onBeforeRender(renderer);
        assert.equal(hookCalls, 2);
        assert.equal(renderer.shadowMap.enabled, true);
        assert.equal(tiledTrees.castShadow, true);
        assert.equal(moon.castShadow, true);
        assert.equal(lamp.castShadow, false);
        assert.equal(moon.shadow.mapSize.x, 1024);
        assert.equal(moon.shadow.camera.right - moon.shadow.camera.left, 76);
        assert.equal(moon.shadow.autoUpdate, false);
        const focus = new THREE.Vector3(500, 10, 21);
        const start = performance.now() + 100;
        map.update(focus, start);
        assert.deepEqual(moon.target.position.toArray(), focus.toArray());
        assert.deepEqual(moon.position.clone().sub(focus).toArray(), [-45, 75, -30]);
        moon.shadow.needsUpdate = false;
        map.update(focus, start + 10);
        assert.equal(moon.shadow.needsUpdate, false);
        map.update(focus, start + 40);
        assert.equal(moon.shadow.needsUpdate, true);
    });

    it('keeps 30 Hz shadow updates on a 60 Hz monitor despite fractional RAF timestamps', () => {
        const scene = new THREE.Scene(), moon = new THREE.DirectionalLight();
        const map = new CityShadowMap(scene, moon), focus = new THREE.Vector3();
        const start = performance.now() + 1000;
        map.update(focus, start);
        let draws = 0;
        for (let i = 1; i <= 60; i++) {
            moon.shadow.needsUpdate = false;
            map.update(focus, start + i * 16.6);
            draws += Number(moon.shadow.needsUpdate);
        }
        assert.equal(draws, 30);
    });
    it('narrows the shadow contact bias for sharp desktop maps without under-biasing coarse maps',()=>{
        assert.equal(shadowNormalBias(55,2048),.035);
        assert.ok(shadowNormalBias(30,512)>.07);
        assert.ok(shadowNormalBias(38,1024)>.035);
    });

    it('continues culling fogged city geometry and instanced traffic without disabling their shadows', () => {
        const group = new THREE.Group();
        const geometry = new THREE.BoxGeometry();
        const material = new THREE.MeshStandardMaterial();
        const farBuilding = new THREE.Mesh(geometry, material);
        farBuilding.position.z = 30;
        const cars = new THREE.InstancedMesh(geometry, material, 2);
        group.add(farBuilding, cars);
        markCityShadowMeshes(group);
        const culling = new CityFogCulling();
        culling.trackStatic(group);
        culling.setView(new THREE.PerspectiveCamera(), 10);
        assert.equal(farBuilding.intersectsFrustum(new THREE.Frustum()), false);
        const near = new THREE.Object3D();
        const far = new THREE.Object3D();
        far.position.z = 30;
        culling.writeVehicleInstances(cars, [near, far]);
        assert.equal(cars.count, 1);
        assert.equal(cars.castShadow, true);
        assert.equal(farBuilding.castShadow, true);
    });
});
