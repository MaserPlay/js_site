// Active compact Blender sidecar and fallback coverage developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

describe('Blender character motion sidecar', () => {
    for (const failedImage of [false, true]) {
        const name = failedImage
            ? 'falls back to the original Blender pack if a shared PNG fails'
            : 'loads compact actors, keeps the full clips and requests each shared PNG once';
        it(name, async function () {
            this.timeout(15000);
            const pack = path.resolve(__dirname, '../Public/exports/actors-runtime-candidate-v13-native-vehicles');
            const original = 'actor-motion-2026-12-12';
            const compact = original + '-compact';
            const asset = (folder, file) => fs.readFileSync(path.join(pack, folder, file));
            const visual = ['pedestrians.glb', 'scooter-6.glb', 'scooter-7.glb'];
            const files = [...visual, 'amara-motion.glb', 'daniel-motion.glb'];
            const shared = fs.readdirSync(path.join(pack, compact, 'shared-images'));
            const eyePng = 'c97c64fb92937bd66aeca560b39705bf1a80f9d9a06960b4bc72f1f41864a787.png';
            const isLfsPointer = contents => contents.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/');
            if ([original, compact].some(folder => files.some(file => isLfsPointer(asset(folder, file)))) ||
                shared.some(file => isLfsPointer(asset(compact, 'shared-images/' + file)))) this.skip();
            const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
            const catalog = Object.fromEntries([original, compact].map(folder => [folder, JSON.parse(asset(folder, 'pedestrian-catalog.json'))]));
            for (const folder of [original, compact]) {
                assert(catalog[folder].models.every(model => model.sha256 === hash(asset(folder, 'pedestrians.glb'))));
            }
            assert.equal(shared.length, 16);
            for (const file of shared) assert.equal(hash(asset(compact, 'shared-images/' + file)) + '.png', file);

            const { StreetCrowd } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs');
            const { registerActorMotionPack } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/actor-motion-pack.mjs');
            const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
            const T = await import('three');
            const identity = JSON.parse(fs.readFileSync(path.join(pack, 'road-network.json')));
            const base = 'https://local-model-check.invalid/models';
            const city = new T.Group();
            registerActorMotionPack(city, base, identity);
            const edge = (id, x) => ({ id, from: id + 'a', to: id + 'b', mode: 'pedestrian', kind: 'sidewalk',
                widthMetres: 2, points: [[x, 0, 0], [x, 0, 25]] });
            const traffic = StreetCrowd.create({ exportId: identity.exportId, citySha256: identity.citySha256,
                edges: [edge('west', -5), edge('east', 5)], controls: [], signalGroups: [] }, city, () => false);
            const globals = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap, fetch: globalThis.fetch };
            const originalLoad = GLTFLoader.prototype.loadAsync;
            const warnings = console.warn, errors = console.error;
            const reads = new Set(), imageReads = new Map(), decoded = [];
            try {
                globalThis.self = globalThis;
                globalThis.createImageBitmap = async blob => {
                    const bytes = Buffer.from(await blob.arrayBuffer());
                    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
                    const sha256 = hash(bytes);
                    decoded.push(sha256);
                    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256, close() {} };
                };
                if (failedImage) {
                    console.warn = (...args) => { if (!String(args[0]).includes('compact actor pack')) warnings(...args); };
                    console.error = (...args) => { if (!String(args[0]).includes("Couldn't load texture")) errors(...args); };
                }
                const localPath = url => {
                    assert(url.startsWith(base + '/'), url);
                    return url.slice(base.length + 1);
                };
                globalThis.fetch = async request => {
                    const url = typeof request === 'string' ? request : request.url;
                    if (url.startsWith('blob:')) return globals.fetch(request);
                    const local = localPath(url);
                    if (local === 'pedestrian-corridors.json' || local === 'pedestrian-visit-trips.json') return Response.json({});
                    const [folder, ...parts] = local.split('/');
                    const file = parts.join('/');
                    assert([original, compact].includes(folder), local);
                    if (file === 'pedestrian-catalog.json') return Response.json(catalog[folder]);
                    if (file.startsWith('shared-images/')) {
                        assert.equal(folder, compact);
                        const filename = parts.at(-1);
                        assert(shared.includes(filename));
                        imageReads.set(filename, (imageReads.get(filename) ?? 0) + 1);
                        if (failedImage && filename === eyePng) return new Response('missing PNG', { status: 404 });
                    } else {
                        assert(visual.includes(file), local);
                        assert(!reads.has(local), 'each visual GLB is downloaded once');
                        reads.add(local);
                    }
                    return new Response(asset(folder, file), { headers: { 'content-type': file.endsWith('.png') ? 'image/png' : 'model/gltf-binary' } });
                };
                GLTFLoader.prototype.loadAsync = function (url) {
                    const local = localPath(url);
                    const [folder, file] = local.split('/');
                    assert([original, compact].includes(folder));
                    assert(files.includes(file) && !visual.includes(file));
                    assert(!reads.has(local), 'shared motion clips load only once');
                    reads.add(local);
                    return this.parseAsync(Uint8Array.from(asset(folder, file)).buffer, '');
                };

                const camera = new T.PerspectiveCamera(60, 1, 0.1, 100);
                camera.position.set(0, 12, 22);
                camera.lookAt(0, 0, 9);
                camera.updateMatrixWorld(true);
                assert.equal(reads.size, 0, 'actors are not needed for city construction');
                traffic.updateVisuals(0,camera,undefined,false);
                await new Promise(resolve=>setImmediate(resolve));
                assert.equal(reads.size,0,'project-priority gate postpones actor transfers');
                assert.equal(typeof traffic.scheduleScooterModels,'function','deferred scooter request remains queued');
                const ridersReady = traffic.scheduleScooterModels();
                traffic.scheduleScooterModels = undefined;
                traffic.update(1 / 60, camera);
                await Promise.all([traffic.loadPedestrians(base), ridersReady]);

                const loadedPack = failedImage ? original : compact;
                assert.deepEqual([...reads].sort(), [compact, ...(failedImage ? [original] : [])]
                    .flatMap(folder => files.map(file => folder + '/' + file)).sort());
                assert.equal(imageReads.size, shared.length);
                assert([...imageReads.values()].every(count => count === 1), 'each hashed image is fetched once even across walkers and both scooters');
                if (!failedImage) assert.equal(decoded.length, 18, '16 shared images plus 2 unique embedded images');
                assert.deepEqual(traffic.prototypes.map(p => p.model.id), catalog[loadedPack].models.map(m => m.id));
                assert(traffic.prototypes.every(p => p.walk.validate() && p.idle.validate() && p.plantOnStop));
                assert.deepEqual(traffic.prototypes.map(p => p.model.animations.walkCycleSpeedMps), [1.1, 1.3, 1.3, 1.3]);
                for (const p of traffic.prototypes) {
                    const rig = p.source;
                    const variants = [];
                    rig.traverse(object => {
                        if (object.userData.web_variant_id) variants.push(object.userData.web_variant_id);
                    });
                    assert.deepEqual(variants, [p.model.meshNodeId]);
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
                // Downloaded rigs must wait for a safe offscreen reveal, rather than
                // appearing in front of the viewer on their async completion frame.
                assert.equal(traffic.pendingScooterVisuals.size,2);
                assert(traffic.riders.every(r=>r.root.children.length===0));
                const riderBounds=new T.Box3().setFromPoints(traffic.riders.map(r=>r.root.position));
                const center=riderBounds.getCenter(new T.Vector3());
                const distance=Math.max(10,riderBounds.getSize(new T.Vector3()).length()*2+10);
                camera.far=distance*4;camera.updateProjectionMatrix();
                camera.position.copy(center).add(new T.Vector3(0,distance,0.01));
                camera.lookAt(center);camera.updateMatrixWorld(true);
                traffic.updateVisuals(0,camera);
                assert(traffic.riders.every(r=>r.root.children.length===0),'no scooter pops into an active camera view');
                camera.lookAt(camera.position.clone().add(new T.Vector3(0,10,0)));
                camera.updateMatrixWorld(true);
                traffic.updateVisuals(0,camera);
                assert.equal(traffic.pendingScooterVisuals.size,0);
                assert.deepEqual(traffic.riders.map(r => r.root.children[0]?.userData.web_id), ['scooter.6', 'scooter.7']);
                traffic.updateVisuals(0,camera);
                assert(traffic.riders.every(r=>r.root.children.length===1),'each scooter is mounted once');
                traffic.setPopulation(4);
                traffic.setPopulation(4);
                assert.equal(traffic.views.length, 4);
                traffic.setPopulation(0);
                assert.equal(traffic.riders.length, 2, 'the pedestrian slider must not remove scooters');
            } finally {
                console.warn = warnings;
                console.error = errors;
                GLTFLoader.prototype.loadAsync = originalLoad;
                for (const [key, value] of Object.entries(globals)) {
                    if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
                }
            }
        });
    }
});
