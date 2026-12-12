
// Active Blender sidecar integration coverage developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

describe('Blender character motion sidecar', () => {
    it('plays all new walk/idle clips and displays both unmodified scooter poses through the live loader', async function () {
        this.timeout(15000);
        const pack = path.resolve(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles');
        const folder = 'actor-motion-2026-12-12';
        const asset = name => fs.readFileSync(path.join(pack, folder, name));
        const files = ['pedestrians.glb', 'amara-motion.glb', 'daniel-motion.glb', 'scooter-6.glb', 'scooter-7.glb'];
        if (files.some(name => asset(name).toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/'))) this.skip();
        const catalog = JSON.parse(asset('pedestrian-catalog.json'));
        const hash = b => crypto.createHash('sha256').update(b).digest('hex');
        assert(catalog.models.every(model => model.sha256 === hash(asset('pedestrians.glb'))));

        const { StreetCrowd } = await import('../node_modules/.city-tests/content/3dPortfolio/street-crowd.mjs');
        const { registerActorMotionPack } = await import('../node_modules/.city-tests/content/3dPortfolio/actor-motion-pack.mjs');
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const T = await import('three');
        const identity = JSON.parse(fs.readFileSync(path.join(pack, 'road-network.json')));
        const base = 'https://local-model-check.invalid/models';
        const city = new T.Group();
        registerActorMotionPack(city, base, identity);
        const edge = (id, x) => ({ id, from:id+'a', to:id+'b', mode:'pedestrian', kind:'sidewalk',
            widthMetres:2, points:[[x, 0, 0], [x, 0, 25]] });
        const traffic = StreetCrowd.create({ exportId:identity.exportId, citySha256:identity.citySha256,
            edges:[edge('west', -5),edge('east', 5)], controls:[], signalGroups:[] }, city, () => false);
        const originals = { self:globalThis.self, createImageBitmap:globalThis.createImageBitmap, fetch:globalThis.fetch };
        const originalLoad = GLTFLoader.prototype.loadAsync;
        const loads = new Map();
        const readUrls = [];
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width:1, height:1, close() {} });
            globalThis.fetch = async request => {
                const url = typeof request === 'string' ? request : request.url;
                if (url.startsWith('blob:')) return originals.fetch(request);
                readUrls.push(url);
                if (url === base + '/pedestrian-corridors.json' || url === base + '/pedestrian-visit-trips.json') return Response.json({});
                if (url === base + '/' + folder + '/pedestrian-catalog.json') return Response.json(catalog);
                const filename = url.slice((base + '/' + folder + '/').length);
                assert(['pedestrians.glb', 'scooter-6.glb', 'scooter-7.glb'].includes(filename), url);
                assert(!loads.has(filename), 'shared models load only once: ' + filename);
                const response = new Response(asset(filename));
                loads.set(filename, response);
                return response;
            };
            GLTFLoader.prototype.loadAsync = function (url) {
                assert(url.startsWith(base + '/' + folder + '/'), url);
                const filename = url.slice((base + '/' + folder + '/').length);
                assert(files.includes(filename));
                assert(!loads.has(filename), 'shared models load only once: ' + filename);
                const ready = this.parseAsync(Uint8Array.from(asset(filename)).buffer, '');
                loads.set(filename, ready);
                return ready;
            };
            const camera = new T.PerspectiveCamera(60, 1, 0.1, 100);
            camera.position.set(0, 12, 22);
            camera.lookAt(0, 0, 9);
            camera.updateMatrixWorld(true);
            assert.equal(loads.size, 0, 'scooters are not a prerequisite of city construction');
            const ridersReady = traffic.scheduleScooterModels();
            traffic.scheduleScooterModels = undefined;
            traffic.update(1 / 60, camera);
            await Promise.all([traffic.loadPedestrians(base), ridersReady]);
            assert.deepEqual([...loads.keys()].sort(), [...files].sort());
            assert(readUrls.includes(base + '/pedestrian-corridors.json'), 'routing remains in the original pack');
            assert.deepEqual(traffic.prototypes.map(p => p.model.id), catalog.models.map(m => m.id));
            assert(traffic.prototypes.every(p => p.walk.validate() && p.idle.validate() && p.plantOnStop));
            assert.deepEqual(traffic.prototypes.map(p => p.model.animations.walkCycleSpeedMps), [1.1, 1.3, 1.3, 1.3]);
            for (const p of traffic.prototypes) {
                const rig = p.source;
                const appearanceIds = [];
                rig.traverse(object => {
                    if (object.userData.web_variant_id) appearanceIds.push(object.userData.web_variant_id);
                });
                assert.deepEqual(appearanceIds, [p.model.meshNodeId], 'hidden appearances are not cloned');
                const foot = rig.getObjectByName('footL');
                assert(foot?.isBone);
                const mixer = new T.AnimationMixer(rig);
                const walk = mixer.clipAction(p.walk).play();
                mixer.setTime(0.13);
                const a = foot.getWorldPosition(new T.Vector3());
                mixer.setTime(0.63);
                assert(a.distanceTo(foot.getWorldPosition(new T.Vector3())) > 0.1);
                walk.stop();
                mixer.clipAction(p.idle).play();
                mixer.setTime(1.8);
                assert(foot.getWorldPosition(new T.Vector3()).toArray().every(Number.isFinite));
                mixer.stopAllAction();
            }
            assert.deepEqual(traffic.riders.map(r => r.root.children[0]?.userData.web_id), ['scooter.6','scooter.7']);
            traffic.setPopulation(4);
            traffic.setPopulation(4);
            assert.equal(traffic.views.length, 4);
            traffic.setPopulation(0);
            assert.equal(traffic.riders.length, 2, 'the pedestrian slider must not remove the scooters');
        } finally {
            GLTFLoader.prototype.loadAsync = originalLoad;
            for (const [key, value] of Object.entries(originals)) {
                if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
            }
        }
    });
});
