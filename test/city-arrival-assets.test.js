// Arrival artwork integration regressions, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const folder = path.join(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles');
const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'arrival-v1/arrival.json')));
const built = '../node_modules/.city-tests/content/3dPortfolio/';
const digest = b => crypto.createHash('sha256').update(b).digest('hex');

describe('Arrival visual overlay', () => {
    it('loads once on the matching base, stays out of the navigation root and fails soft', async () => {
        const { loadCityAssets } = await import(built + 'city-assets.mjs');
        const T = await import('three');
        const identity = JSON.parse(fs.readFileSync(path.join(folder, 'road-network.json')));
        const city = new T.Group(), garden = new T.Group(), arrival = new T.Group();
        const urls = [];
        const read = id => async url => url.endsWith('/building-catalog.json') ? { models: [] }
            : url.endsWith('/road-network.json') ? id : {};
        const main = failGarden => async url => {
            urls.push(url);
            if (url.endsWith('/suv.glb')) throw new Error('Mock SUV not provided');
            if (url.endsWith('/north-gardens.glb')) {
                if (failGarden) throw new Error('Mock missing north layer');
                return { scene: garden };
            }
            if (url.endsWith('/arrival.glb')) return { scene: arrival };
            return { scene: url.endsWith('/city.glb') ? city : new T.Group() };
        };
        const old = console.warn;
        try {
            console.warn = () => {};
            const value = await loadCityAssets('pack', main(false), { readJson: read(identity) });
            assert.equal(value.arrivalOverlay, arrival);
            assert.deepEqual(city.children, [garden]);
            assert.equal(arrival.parent, null);
            assert.equal(urls.filter(url => url.endsWith('/arrival.glb')).length, 1);
            const missing = await loadCityAssets('pack', main(true), { readJson: read(identity) });
            assert.equal(missing.arrivalOverlay, undefined);
            urls.length = 0;
            await loadCityAssets('pack', main(false), { readJson: read({ ...identity, citySha256: 'other' }) });
            assert.equal(urls.some(url => url.includes('arrival-v1')), false);
        } finally {
            console.warn = old;
        }
    });

    it('decodes all 250 static instances from the verified arrival GLB', async function () {
        this.timeout(10000);
        const file = fs.readFileSync(path.join(folder, 'arrival-v1/arrival.glb'));
        const garden = fs.readFileSync(path.join(folder, 'north-gardens-v1/north-gardens.glb'));
        if ([file, garden].some(b => b.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/'))) this.skip();
        assert.equal(file.length, manifest.bytes);
        assert.equal(digest(file), manifest.sha256);
        assert.equal(digest(garden), manifest.requires.northSha256);
        assert.equal(manifest.changesSimulation, false);
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const T = await import('three');
        const self = globalThis.self, bitmap = globalThis.createImageBitmap;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
            const { scene, animations, cameras } = await new GLTFLoader().parseAsync(data, '');
            let batches = 0, count = 0;
            scene.traverse(actor => {
                assert.equal(Boolean(actor.isLight), false);
                if (actor instanceof T.InstancedMesh) { batches++; count += actor.count; }
            });
            assert.equal(animations.length + cameras.length, 0);
            assert.equal(batches, manifest.instancedGroups);
            assert.equal(count, manifest.instances);
            assert.ok(new T.Box3().setFromObject(scene).max.x >= 220 - .01, 'east street reaches the authored fog line');
        } finally {
            if (self === undefined) delete globalThis.self; else globalThis.self = self;
            if (bitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = bitmap;
        }
    });
});
