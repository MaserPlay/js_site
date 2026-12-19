// Verify web-only fog pruning preserves every retained payload (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const base = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const prunedNames = new Set(['v12 • green cycle loop • static model', 'v12 • tree boulevard • static model']);
const foliage = /\/\s*road_(?:trunk|leaf_[0-9]+|grass_blade|grass_dry|weed_leaf|seed_head)$/;
const json = name => JSON.parse(fs.readFileSync(base + name, 'utf8'));

function readGLB(name) {
    const bytes = fs.readFileSync(base + name), len = bytes.readUInt32LE(12);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    const doc = JSON.parse(bytes.toString('utf8', 20, 20 + len)), seen = new Map();
    const signature = index => {
        if (seen.has(index)) return seen.get(index);
        const v = doc.bufferViews[index];
        const payload = v.extensions?.EXT_meshopt_compression ?? v;
        const offset = payload.byteOffset ?? 0;
        const hash = createHash('sha256').update(bytes.subarray(28 + len + offset, 28 + len + offset + payload.byteLength)).digest('hex');
        const sig = [v.byteLength, v.byteStride, v.target, payload.count, payload.byteStride, payload.mode, payload.filter, hash];
        seen.set(index, sig);
        return sig;
    };
    const resolveAccessor = i => {
        const { bufferView, ...rest } = doc.accessors[i];
        assert.equal(rest.sparse, undefined);
        // GLB JSON serialization canonicalizes -0 bounds to 0; actual vertex bytes are still compared by digest.
        return { ...rest, min: rest.min?.map(n => n === 0 ? 0 : n),
            max: rest.max?.map(n => n === 0 ? 0 : n), data: signature(bufferView) };
    };
    const attrs = as => Object.fromEntries(Object.entries(as).map(([k,i]) => [k, resolveAccessor(i)]));
    return { doc, bytes, signature, resolvePrimitive: p => {
        const { attributes, indices, targets, ...other } = p;
        return { ...other, attributes: attrs(attributes), indices: indices === undefined ? undefined : resolveAccessor(indices), targets: targets?.map(attrs) };
    } };
}

describe('Audited web-only fog pack', function () {
    this.timeout(15000);
    for (const prefix of ['', 'astra-stage1/']) it(prefix + ' drops only distant foliage and preserves every retained geometry and texture byte', async function () {
        const leanPath = base + prefix + 'city.fog.meshopt.glb';
        if (!fs.existsSync(leanPath) || fs.statSync(leanPath).size < 1000) this.skip();
        const full = readGLB(prefix + 'city.meshopt.glb'), lean = readGLB(prefix + 'city.fog.meshopt.glb');
        assert.ok(lean.bytes.length <= full.bytes.length * 0.80, 'at least 20 percent smaller');
        assert.deepEqual(lean.doc.nodes, full.doc.nodes);
        assert.deepEqual(lean.doc.materials, full.doc.materials);
        assert.deepEqual(lean.doc.scenes, full.doc.scenes);
        const targeted = new Map(full.doc.nodes.filter(n => prunedNames.has(n.name)).map(n => [n.mesh, n.name]));
        assert.equal(targeted.size, 2);
        const leaves = full.doc.meshes.flatMap((m,i) => !targeted.has(i) ? [] :
            m.primitives.filter(p => foliage.test(full.doc.materials[p.material].name)));
        assert.equal(leaves.length, 16);
        for (const [id,m] of full.doc.meshes.entries()) {
            const expectedPrimitives = m.primitives.filter(p => !targeted.has(id) || !foliage.test(full.doc.materials[p.material].name));
            for (const p of m.primitives.filter(p => !expectedPrimitives.includes(p))) {
                const n = full.doc.nodes.find(n => n.mesh === id);
                const { min,max } = full.doc.accessors[p.attributes.POSITION];
                const [x,,z] = n.translation ?? [0,0,0];
                const distance = Math.hypot(Math.max(0,min[0]+x-12,-12-max[0]-x),Math.max(0,min[2]+z+20,-110-max[2]-z));
                assert.ok(distance >= 193.5, n.name);
            }
            assert.deepEqual(lean.doc.meshes[id].primitives.map(lean.resolvePrimitive),
                expectedPrimitives.map(full.resolvePrimitive), m.name);
        }
        for (const [i, image] of full.doc.images.entries()) {
            const {bufferView: a, ...old} = image;
            const {bufferView: b, ...current} = lean.doc.images[i];
            assert.deepEqual(current,old);
            assert.deepEqual(lean.signature(b), full.signature(a));
        }
        const [{ GLTFLoader }, { MeshoptDecoder }, { scooterPrototypes }, { applyCityRiverWater }] = await Promise.all([
            import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
            import('../../../node_modules/.city-tests/content/3dPortfolio/Public/scooter-models.mjs'),
            import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-river-water.mjs'),
        ]);
        const old = {self:globalThis.self, createImageBitmap:globalThis.createImageBitmap};
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({width:1,height:1,close(){}});
            const scene = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
                lean.bytes.buffer.slice(lean.bytes.byteOffset, lean.bytes.byteOffset + lean.bytes.byteLength),'')).scene;
            assert.equal(scooterPrototypes(scene).length, 2);
            applyCityRiverWater(scene);
            let animated = 0;
            scene.traverse(o => { if(o.material?.defines?.RIVER_VERTICAL_WAVES) animated++; });
            assert.equal(animated,1);
        } finally {
            for (const [k,v] of Object.entries(old)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
        }
    });

    for (const astraStage1 of [false,true]) it((astraStage1 ? 'Astra' : 'Base') + ' tries lean only for its certified camera, and keeps both full fallbacks', async () => {
        const {loadCityAssets} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-assets.mjs');
        const cases = [
            { expected: ['city.fog.meshopt.glb'] },
            { reject: ['city.fog.meshopt.glb'], expected: ['city.fog.meshopt.glb','city.meshopt.glb'] },
            { reject: ['city.fog.meshopt.glb','city.meshopt.glb'], expected: ['city.fog.meshopt.glb','city.meshopt.glb','city.glb'] },
            { camera: {min:[-50,2,-110],max:[12,2,-20]}, expected: ['city.meshopt.glb'] },
            { camera: null, expected: ['city.meshopt.glb'] },
            { shiftBuilding: true, expected: ['city.meshopt.glb'] },
            { meshopt: false, expected: ['city.glb'] },
        ];
        const warn = console.warn;
        try {
            console.warn = () => {};
            for (const scenario of cases) {
                const calls = [];
                const readJson = async url => {
                    const name = url.split('/').at(-1);
                    const data = json((url.includes('/astra-stage1/') ? 'astra-stage1/' : '') + name);
                    if (name === 'camera-area.json' && scenario.camera !== undefined) return scenario.camera;
                    if (name === 'building-placements.json' && scenario.shiftBuilding) data.buildings[0].position[2] += 200;
                    return data;
                };
                const load = async url => {
                    const file = url.split('/').at(-1);
                    if (file.startsWith('city.')) {
                        calls.push(file);
                        assert.equal(url.includes('/astra-stage1/'), astraStage1);
                    }
                    if (scenario.reject?.includes(file)) throw new Error('unavailable');
                    return {file};
                };
                const {cityModel} = await loadCityAssets('pack',load,{meshopt: scenario.meshopt ?? true, allowFogPack:true, readJson, astraStage1});
                assert.deepEqual(calls, scenario.expected);
                assert.equal(cityModel.file, scenario.expected.at(-1));
            }
        } finally { console.warn = warn; }
    });
});
