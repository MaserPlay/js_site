const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const pack = name => base + 'astra-stage1/' + name;
const testBuild = process.env.CITY_TEST_BUILD ?? '.city-tests';
const modulePath = name => '../../../node_modules/' + testBuild + '/content/3dPortfolio/Public/' + name + '.mjs';
const readGlb = name => {
    const bytes = fs.readFileSync(pack(name));
    const length = bytes.readUInt32LE(12);
    return { bytes, document: JSON.parse(bytes.toString('utf8', 20, 20 + length)) };
};

describe('Stage-1 city startup split', function () {
    this.timeout(15000);
    it('reproduces both packs, retains all root transforms, and decodes each asset', async function () {
        const originalPath = pack('city.fog.meshopt.glb');
        if (!fs.existsSync(originalPath) || fs.statSync(originalPath).size < 1000) this.skip();
        const original = readGlb('city.fog.meshopt.glb');
        const startup = readGlb('city.startup.meshopt.glb');
        const actors = readGlb('city.actors.meshopt.glb');
        const { splitCityForStartup } = await import('../Tools/split-city-startup.mjs');
        const recreated = splitCityForStartup(original.bytes);
        assert.ok(recreated.city.equals(startup.bytes));
        assert.ok(recreated.sceneryActors.equals(actors.bytes));
        assert.ok(startup.bytes.length <= original.bytes.length * .60);
        assert.ok(startup.bytes.length + actors.bytes.length < original.bytes.length);
        const roots = ({ document: d }) => d.scenes[0].nodes.map(i => {
            const { mesh, children, ...node } = d.nodes[i];
            return { ...node, hasMesh: mesh !== undefined, children: children?.map(i => d.nodes[i].name) };
        });
        const sort = (a, b) => (a.name ?? '').localeCompare(b.name ?? '');
        assert.deepEqual([...roots(startup), ...roots(actors)].sort(sort), roots(original).sort(sort));
        assert.equal(roots(actors).length, 75);
        const [{ GLTFLoader }, { MeshoptDecoder }, { scooterPrototypes }] = await Promise.all([
            import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
            import(modulePath('scooter-models')),
        ]);
        const globals = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({width: 1, height: 1, close() {}});
            const parse = ({ bytes }) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
                bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
            const city = await parse(startup);
            assert.ok(city.scene.children.length > 1000);
            const extras = await parse(actors);
            assert.equal(extras.scene.children.length, 75);
            assert.equal(scooterPrototypes(extras.scene).length, 2);
        } finally {
            for (const [k,v] of Object.entries(globals)) {
                if (v === undefined) delete globalThis[k];
                else globalThis[k] = v;
            }
        }
    });

    it('does not request the 26 MB actors at startup, shares lazy requests and falls back intact', async () => {
        const { loadCityAssets, nearCityScenery } = await import(modulePath('city-assets'));
        assert.equal(nearCityScenery(0, 12), false);
        assert.equal(nearCityScenery(33, 66), true);
        const readJson = async url => JSON.parse(fs.readFileSync(base + url.slice('pack/'.length), 'utf8'));
        const options = { astraStage1: true, splitStartup: true, meshopt: true, allowFogPack: true, readJson };
        const { Group } = await import('three');
        const called = [];
        const loader = async url => {
            called.push(url);
            return { url, scene: new Group() };
        };
        const scene = await loadCityAssets('pack', loader, options);
        assert.match(scene.cityModel.url, /\/astra-stage1\/chunks-v3\/city-core\.glb$/);
        assert.equal(called.filter(url => url.includes('.actors.')).length, 0);
        const a = scene.loadSceneryActors(), b = scene.loadSceneryActors();
        assert.equal(a, b);
        await a;
        assert.equal(called.filter(url => url.includes('.actors.')).length, 1);

        const recorded = [];
        const warn = console.warn;
        try {
            console.warn = () => {};
            const fallback = await loadCityAssets('pack', async url => {
                if (url.includes('chunks-v3/') || url.includes('chunks-v2/') || url.includes('.startup.')) throw new Error('test 404');
                if (url.endsWith('city.fog.meshopt.glb')) recorded.push(url);
                return { url };
            }, options);
            assert.equal(recorded.length, 1);
            assert.match(fallback.cityModel.url, /city\.fog\.meshopt\.glb$/);
            assert.equal(fallback.loadSceneryActors, undefined);
        } finally { console.warn = warn; }
    });
});
