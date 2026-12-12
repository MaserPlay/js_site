// Astra visual package regression coverage, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const exportId = 'actors-runtime-candidate-v13-native-vehicles';
const citySha256 = 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab';
const pack = path.join(__dirname, '../content/3dPortfolio/exports', exportId, 'north-gardens-v1');
const compiled = '../node_modules/.city-tests/content/3dPortfolio/';

describe('Astra city package', () => {
    it('matches the export identity, plants the new garden once, and preserves the fallback SUV', async () => {
        const { Group } = await import('three');
        const { loadCityAssets } = await import(compiled + 'city-assets.mjs');
        const garden = new Group();
        const city = new Group();
        const calls = [];
        const load = async url => {
            calls.push(url);
            if (url.endsWith('/suv.glb')) throw new Error('Fixture: unavailable SUV');
            return { scene: url.endsWith('/north-gardens.glb') ? garden : url.endsWith('/city.glb') ? city : new Group() };
        };
        const read = identity => async url => url.endsWith('/building-catalog.json') ? { models: [] }
            : url.endsWith('/road-network.json') ? identity : {};
        const warn = console.warn;
        try {
            console.warn = () => {};
            const result = await loadCityAssets('pack', load, { readJson: read({ exportId, citySha256 }) });
            assert.equal(result.vehicleAppearance, undefined);
            assert.deepEqual(result.cityModel.scene.children, [garden]);
            assert.deepEqual(garden.matrix.toArray(), new Group().matrix.toArray());
            assert(calls.includes('pack/vehicles.glb'));
            assert.equal(calls.filter(url => url.endsWith('/north-gardens.glb')).length, 1);
            calls.length = 0;
            await loadCityAssets('pack', load, { readJson: read({ exportId, citySha256: 'different' }) });
            assert(calls.every(url => !url.includes('north-gardens-v1')));
        } finally {
            console.warn = warn;
        }
    });

    it('keeps the same SUV paint after culling and installs at most one rack per pose', async function () {
        this.timeout(10000);
        const T = await import('three');
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const { prepareAstraSUV } = await import(compiled + 'vehicle-appearance.mjs');
        const { CityFogCulling } = await import(compiled + 'city-fog-culling.mjs');
        const asset = name => readFileSync(path.join(pack, name));
        const files = ['suv.glb', 'roof-accessories.glb'];
        if (files.some(name => asset(name).toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/'))) this.skip();
        const oldSelf = globalThis.self;
        const oldBitmap = globalThis.createImageBitmap;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            const loader = new GLTFLoader();
            const [suv, roof] = await Promise.all(files.map(name => loader.parseAsync(Uint8Array.from(asset(name)).buffer, '')));
            const [trim, paint, bars, basket] = prepareAstraSUV(suv.scene, roof.scene);
            assert.equal(paint.mesh.material.name, 'SUV_BodyPaint');
            assert.equal(trim.style, undefined);
            assert.ok(bars.mesh.geometry.boundingBox.min.y > 1.5);
            assert.ok(basket.mesh.geometry.boundingBox.min.y > 1.5);
            const poses = Array.from({ length: 42 }, () => new T.Object3D());
            const styles = new Set(poses.map(p => paint.style.color(p).getHexString()));
            assert.equal(styles.size, 4);
            assert(poses.some(p => bars.style.includes(p)));
            assert(poses.some(p => basket.style.includes(p)));
            assert(poses.every(p => !(bars.style.includes(p) && basket.style.includes(p))));

            const batch = new T.InstancedMesh(paint.mesh.geometry, paint.mesh.material, 2);
            const [distant, near] = poses;
            distant.position.x = 500;
            const culling = new CityFogCulling();
            const camera = new T.PerspectiveCamera();
            culling.setView(camera, undefined);
            culling.writeVehicleInstances(batch, [distant, near], paint.style);
            const initial = new T.Color();
            batch.getColorAt(1, initial);
            culling.setView(camera, 50);
            culling.writeVehicleInstances(batch, [distant, near], paint.style);
            const compacted = new T.Color();
            batch.getColorAt(0, compacted);
            assert.equal(batch.count, 1);
            assert.deepEqual(compacted.toArray(), initial.toArray());
        } finally {
            if (oldSelf === undefined) delete globalThis.self; else globalThis.self = oldSelf;
            if (oldBitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = oldBitmap;
        }
    });
});
