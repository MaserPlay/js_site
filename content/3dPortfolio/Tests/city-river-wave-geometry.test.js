// Vertical river geometry regression tests, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');

describe('City river wave geometry', () => {
    it('subdivides only water strips, preserves UVs and joins equally sampled banks', async () => {
        const T = await import('three');
        const { applyCityRiverWater } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-river-water.mjs');
        const original = new T.BufferGeometry();
        original.setAttribute('position', new T.Float32BufferAttribute([
            0,0,5, 28,0,5, 28,0,0, 0,0,0,
            0,0,0, 28,0,0, 28,0,-1, 0,0,-1,
        ], 3));
        original.setAttribute('uv', new T.Float32BufferAttribute([
            0,0, 1,0, 1,0.5, 0,0.5,
            0,0.5, 1,0.5, 1,1, 0,1,
        ], 2));
        original.setIndex([0,1,2,0,2,3, 4,5,6,4,6,7]);
        const city = new T.Group();
        const water = new T.Mesh(original, new T.MeshPhysicalMaterial({ name: 'River / river_water' }));
        const bank = new T.Mesh(original, new T.MeshStandardMaterial({ name: 'River / river_bank' }));
        city.add(water, bank);
        applyCityRiverWater(city);
        assert.notStrictEqual(water.geometry, original);
        assert.strictEqual(bank.geometry, original);
        assert.equal(original.getAttribute('position').count, 8);
        assert.equal(water.geometry.index.count, 16 * (8 + 2) * 6);
        const position = water.geometry.getAttribute('position');
        const across = water.geometry.getAttribute('riverBankCoordinate');
        const uv = water.geometry.getAttribute('uv');
        assert.equal(position.count, 17 * (9 + 3));
        for (let col = 0; col < 17; col++) {
            const a = col; // Downstream strip comes first after the z sort.
            const b = (3 + 8) * 17 + col;
            assert.equal(position.getX(a), position.getX(b));
            assert.equal(position.getZ(a), position.getZ(b));
            assert.equal(across.getX(a), across.getX(b));
            assert.equal(uv.getX(a), col / 16);
            assert.equal(uv.getY(a), 0.5);
        }
        assert.deepEqual([across.getX(0), across.getX(8), across.getX(16)], [-1, 0, 1]);
        assert.equal(water.geometry.boundingBox.max.y, 0.42);
        assert.equal(water.geometry.boundingBox.min.y, -0.42);
        assert.equal(water.material.defines.RIVER_VERTICAL_WAVES, 1);
        assert.match(water.material.vertexShader, /world\.y \+= riverLift/);
        assert.match(water.material.vertexShader, /sho?re \* farFade/);
        assert.match(water.material.vertexShader, /float energy = smoothstep/);
    });

    it('keeps the approved v13 grid bounded and draws only fog-visible river strips', async () => {
        const T = await import('three');
        const { subdivideRiverStrips, limitRiverDraw } =
            await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-wave-geometry.mjs');
        const fd = fs.openSync('content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/city.glb', 'r');
        try {
            const read = (size, offset) => {
                const data = Buffer.alloc(size);
                assert.equal(fs.readSync(fd, data, 0, size, offset), size);
                return data;
            };
            const jsonSize = read(4, 12).readUInt32LE();
            const glb = JSON.parse(read(jsonSize, 20).toString('utf8'));
            const water = glb.meshes.flatMap(m => m.primitives)
                .find(p => glb.materials[p.material]?.name.endsWith('/ river_water'));
            assert.ok(water);
            const binaryOffset = 28 + jsonSize;
            const fromAccessor = (id, TypedArray, expectedType) => {
                const accessor = glb.accessors[id];
                const view = glb.bufferViews[accessor.bufferView];
                assert.equal(accessor.type, expectedType);
                assert.equal(view.byteStride, undefined);
                assert.equal(accessor.byteOffset ?? 0, 0);
                const raw = read(view.byteLength, binaryOffset + view.byteOffset);
                return new TypedArray(raw.buffer, raw.byteOffset, raw.byteLength / TypedArray.BYTES_PER_ELEMENT);
            };
            const source = new T.BufferGeometry();
            source.setAttribute('position', new T.BufferAttribute(fromAccessor(water.attributes.POSITION, Float32Array, 'VEC3'), 3));
            source.setIndex(new T.BufferAttribute(fromAccessor(water.indices, Uint16Array, 'SCALAR'), 1));
            const result = subdivideRiverStrips(source, new T.Matrix4());
            assert.ok(result);
            assert.ok(result.getAttribute('position').count < 60000);
            assert.ok(result.index.count / 3 < 100000);
            const { cityFullFogDistance } =
                await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog.mjs');
            for (const z of [-55, 17]) {
                limitRiverDraw(result, z, cityFullFogDistance);
                assert.ok(result.drawRange.start % 6 === 0);
                assert.ok(result.drawRange.count > 0 && result.drawRange.count / 3 <= 20000,
                    'visible river triangle budget at z=' + z + ': ' + result.drawRange.count / 3);
            }
            limitRiverDraw(result, 0, Infinity);
            assert.deepEqual(result.drawRange, {start: 0, count: result.index.count});
            assert.ok(result.index.count > source.index.count);
            const originalPositions = source.getAttribute('position');
            const finalPositions = result.getAttribute('position');
            const before = new T.Box3().setFromBufferAttribute(originalPositions);
            const after = new T.Box3().setFromBufferAttribute(finalPositions);
            assert.deepEqual(after.min.toArray(), before.min.toArray());
            assert.deepEqual(after.max.toArray(), before.max.toArray());
            console.log('v13 river geometry: ' + originalPositions.count + ' to ' + finalPositions.count +
                ' vertices; ' + source.index.count / 3 + ' to ' + result.index.count / 3 + ' triangles');
        } finally {
            fs.closeSync(fd);
        }
    });
    for (const file of ['city.glb', 'city.meshopt.glb', 'astra-stage1/city.glb', 'astra-stage1/city.fog.meshopt.glb']) {
        it('bobs and sails both hulls inside their open-water reaches in ' + file, async function () {
            this.timeout(15000);
            const root = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
            const bytes = fs.readFileSync(root + file);
            if (bytes.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/')) this.skip();
            const [T, { GLTFLoader }, { MeshoptDecoder }, { applyCityRiverWater, updateCityRiverWater },
                { riverVertexLift }, { maxRiverLift }] = await Promise.all([
                import('three'), import('three/addons/loaders/GLTFLoader.js'),
                import('three/addons/libs/meshopt_decoder.module.js'),
                import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-river-water.mjs'),
                import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-wave-motion.mjs'),
                import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-wave-geometry.mjs'),
            ]);
            const original = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
            let city;
            try {
                globalThis.self = globalThis;
                globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
                city = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
                    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
            } finally {
                for (const [key, val] of Object.entries(original)) {
                    if (val === undefined) delete globalThis[key]; else globalThis[key] = val;
                }
            }
            const boats = city.children.filter(object => /^River[ _]v23[ _]•[ _](?:Катер|Моторная[ _]яхта)$/u.test(object.name));
            assert.equal(boats.length, 2);
            const banks = city.children.find(object => /Riverbank/.test(object.name));
            assert.ok(banks);
            const stillBank = banks.position.clone();
            const authored = boats.map(boat => boat.position.clone());
            const bridgeMeshes = [];
            city.children.filter(o => /^Bridge[_ ]v/.test(o.name)).forEach(o => o.traverse(node => {
                if (node.isMesh) {
                    const source = Array.isArray(node.material) ? node.material : [node.material];
                    for (const material of source) material.side = T.DoubleSide;
                    bridgeMeshes.push(node);
                }
            }));
            assert.ok(bridgeMeshes.length >= 4);
            const airDraft = boats.map(boat => {
                boat.updateWorldMatrix(true, true);
                const localInverse = boat.matrixWorld.clone().invert();
                const v = new T.Vector3();
                let y = -Infinity;
                boat.traverse(mesh => {
                    if (!mesh.isMesh) return;
                    const attr = mesh.geometry.getAttribute('position');
                    const toBoat = localInverse.clone().multiply(mesh.matrixWorld);
                    for (let i = 0; i < attr.count; i++) {
                        v.fromBufferAttribute(attr, i).applyMatrix4(toBoat);
                        y = Math.max(y, v.y + Math.sin(0.105) * (Math.abs(v.x) + Math.abs(v.z)) + maxRiverLift);
                    }
                });
                return y;
            });
            const spans = boats.map(() => ({ min: Infinity, max: -Infinity, tilt: 0, onset: 0 }));
            applyCityRiverWater(city);
            let water;
            city.traverse(o => { if (o.material?.name === 'City river night water') water = o; });
            assert.ok(water.geometry.getAttribute('riverBankCoordinate'));
            const attrs = water.geometry.getAttribute('position'), weights = water.geometry.getAttribute('riverBankCoordinate');
            const camera = new T.PerspectiveCamera();
            camera.position.set(1000, 10, 0);
            updateCityRiverWater(city, camera, 0, 0);
            const rest = boats.map(boat => ({ pos: boat.position.clone(), quat: boat.quaternion.clone() }));
            rest.forEach(({ pos }, index) => assert.ok(Math.abs(pos.z - authored[index].z) < 1e-8));
            camera.position.set(-63, 5, -45);
            const sample = new T.Vector3();
            let peak = 0, typicalOverview = 0;
            for (let time = 0; time <= 32; time += 0.25) {
                updateCityRiverWater(city, camera, time, 0);
                assert.equal(water.material.uniforms.riverTime.value, time);
                boats.forEach((boat, index) => {
                    const { pos, quat } = rest[index];
                    const span = spans[index];
                    const dy = boat.position.y - pos.y;
                    assert.ok(Math.abs(dy) <= maxRiverLift);
                    assert.equal(boat.position.x, pos.x);
                    assert.equal(boat.position.z, pos.z);
                    const angle = boat.quaternion.angleTo(quat);
                    assert.ok(angle < 0.15);
                    span.min = Math.min(span.min, dy);
                    span.max = Math.max(span.max, dy);
                    span.tilt = Math.max(span.tilt, angle);
                    if (time <= 4) span.onset = Math.max(span.onset, Math.abs(dy));
                });
                if (time % 2 !== 0) continue;
                for (let v = 0; v < attrs.count; v++) {
                    const bank = weights.getX(v);
                    sample.fromBufferAttribute(attrs, v).applyMatrix4(water.matrixWorld);
                    if (sample.z < -125 || sample.z > 35) continue;
                    const height = riverVertexLift(sample, bank, camera.position, time);
                    if (Math.abs(bank) === 1) assert.ok(height === 0);
                    peak = Math.max(peak, Math.abs(height));
                    if (sample.z > -60 && sample.z < -10) {
                        typicalOverview = Math.max(typicalOverview,
                            Math.abs(riverVertexLift(sample, bank, new T.Vector3(0,22,12), time)));
                    }
                }
            }
            for (const span of spans) {
                assert.ok(span.max - span.min > 0.08, JSON.stringify(span));
                assert.ok(span.tilt > 0.01 && span.onset > 0.018, JSON.stringify(span));
            }
            assert.ok(peak > 0.29 && peak <= maxRiverLift);
            assert.ok(typicalOverview > 0.20, String(typicalOverview));
            camera.position.set(1000, 10, 0);
            updateCityRiverWater(city, camera, 2, 0);
            assert.ok(banks.position.equals(stillBank));
            boats.forEach((boat, index) => {
                assert.ok(boat.position.equals(rest[index].pos));
                assert.ok(boat.quaternion.angleTo(rest[index].quat) < 0.00001);
                boat.traverse(child => { if (child.isMesh) assert.equal(child.frustumCulled, true); });
            });
            const { riverBoatRoute, authoredBoatReach } =
                await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-boat-route.mjs');
            const reaches = boats.map((boat, index) => riverBoatRoute(authoredBoatReach(boat.name), authored[index].z));
            const footprint = new T.Box3(), expected = new T.Vector3(), forward = new T.Vector3();
            const actual = new T.Vector3(), hullAxis = new T.Vector3();
            const at = new T.Vector3(0,22,12), sampleBounds = [];
            const cross = [0, -55].map(z => ({ z, minClearance: Infinity, sides: new Set() }));
            const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0,1,0), 0, 12);
            let northYachtHull = -Infinity, southLaunchHull = Infinity;
            const length = reaches.map(r => r.period);
            assert.ok(length[0] > 95 && length[1] > 115);
            for (let t = 0; t <= Math.max(...reaches.map(r => r.period)); t += 0.25) {
                updateCityRiverWater(city, camera, 2, t);
                boats.forEach((boat, i) => {
                    reaches[i].sample(t, expected, forward);
                    boat.getWorldPosition(actual);
                    assert.ok(actual.distanceTo(expected) < 1e-5, boat.name);
                    hullAxis.set(1, 0, 0).applyQuaternion(boat.quaternion);
                    assert.ok(hullAxis.distanceTo(forward) < 1e-5);
                    footprint.setFromObject(boat);
                    if (authored[i].z < -55) {
                        northYachtHull = Math.max(northYachtHull, footprint.max.z);
                        assert.ok(footprint.max.z < -90 && airDraft[i] > 5.8);
                    } else {
                        southLaunchHull = Math.min(southLaunchHull, footprint.min.z);
                        assert.ok(airDraft[i] < 2.77);
                        for (const span of cross) {
                            if (Math.abs(expected.z - span.z) > 7) continue;
                            if (Math.abs(expected.z - span.z) < 1) span.sides.add(Math.sign(forward.z));
                            // Sample the whole width/length as the hull passes all deck trusses.
                            for (const x of [footprint.min.x, expected.x, footprint.max.x])
                                for (const z of [footprint.min.z, expected.z, footprint.max.z]) {
                                    ray.ray.origin.set(x, 0.02, z);
                                    const hit = ray.intersectObjects(bridgeMeshes, false)[0];
                                    if (hit) span.minClearance = Math.min(span.minClearance, hit.point.y - airDraft[i]);
                                }
                        }
                    }
                    const previous = sampleBounds[i];
                    if (previous) assert.ok(actual.distanceTo(previous) < 0.66);
                    sampleBounds[i] = actual.clone();
                });
            }
            assert.ok(southLaunchHull - northYachtHull > 6);
            for (const span of cross) {
                assert.ok(span.sides.has(-1) && span.sides.has(1), 'bridge ' + span.z);
                assert.ok(Number.isFinite(span.minClearance) && span.minClearance > 0.44);
            }
            console.log('bridge aperture check: ' + JSON.stringify({
                airDraft, clearance: cross.map(s => [s.z, s.minClearance]), southLaunchHull, northYachtHull, periods: length,
            }));
            camera.position.copy(at);
            updateCityRiverWater(city, camera, 7, 7);
            for (const [index, boat] of boats.entries()) {
                const start = rest[index].pos;
                assert.ok(Math.hypot(boat.position.x - start.x, boat.position.z - start.z) > 7);
            }
            console.log('boat wave motion: ' + JSON.stringify({ spans, peak, typicalOverview }));
        });
    }

});
