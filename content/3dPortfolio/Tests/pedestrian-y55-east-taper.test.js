// Green east approach taper regression using the actual pavement (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const exportPath = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const path = 'edge.avenue.pedestrian.outer.east';
const crossing = 'edge.y55.crosswalk.E.1';

// Anonymous starting positions in the five-body narrowing at 3×.
const snapshot = [
    ['visit.east-promenade', 3.813, -.536, .329, -1.856],
    [path, 13.407, -1.134, .292, -.003],
    [path, 14.337, .385, .325, -.003],
    [path, 13.955, -.720, .284, -.003],
    [path, 12.676, -1.709, .281, -.003],
    [path, 14.480, -.286, .314, -.003],
];

describe('East Y55 approach taper', function () {
    this.timeout(15000);
    it('unwedges the lead before the curb on an allowed green at 3×', async function () {
        const city = fs.readFileSync(exportPath + 'city.meshopt.glb');
        if (city.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/')) this.skip();
        const roads = JSON.parse(fs.readFileSync(exportPath + 'road-network.json'));
        const [{ SidewalkTraffic }, { walkablePavement }, { cityDestinations }, { GLTFLoader }, { MeshoptDecoder }] =
            await Promise.all([
                import(area + 'sidewalk-traffic.mjs'), import(area + 'walkable-pavement.mjs'),
                import(area + 'pedestrian-destinations.mjs'), import('three/addons/loaders/GLTFLoader.js'),
                import('three/addons/libs/meshopt_decoder.module.js'),
            ]);
        const original = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
        let gltf;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
                .parseAsync(city.buffer.slice(city.byteOffset, city.byteOffset + city.byteLength), '');
        } finally {
            for (const [key, value] of Object.entries(original)) {
                if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
            }
        }
        let green = false;
        const paved = walkablePavement(gltf.scene, roads.edges.filter(e => e.mode === 'pedestrian' && e.kind === 'sidewalk'));
        const traffic = new SidewalkTraffic(roads, id => green && id === crossing, paved);
        for (const destination of cityDestinations) traffic.addDestination(destination);
        for (const [edgeId, distance, offset, radius, yaw] of snapshot) {
            const variant = (radius - .26) / .07;
            traffic.agents.push({ kind: 'walk', edgeId, distance, offset, radius, yaw, side: variant * 2 - 1,
                halfLength: .3, pace: .88 + .88 * variant, speed: 0, vx: 0, vz: 0, crossing: undefined });
        }
        const lead = traffic.agents.at(-1);
        for (let frame = 0; frame < 20; frame++) {
            traffic.update(.05);
            assert.equal(traffic.occupiedCrosswalks.size, 0);
        }
        assert(Math.abs(lead.distance - snapshot.at(-1)[1]) < 0.01, 'the recorded queue is genuinely stopped on red');
        green = true;
        const span = traffic.paths.get(path).crossings.find(c => c.id === crossing);
        assert(traffic.canEnter(lead, crossing, span.landing), 'green and genuinely clear across the road');
        let admitted = false;
        for (let frame = 0; frame < 54; frame++) {
            const before = traffic.pose(lead);
            traffic.update(.05);
            const after = traffic.pose(lead);
            assert(Math.hypot(after.x - before.x, after.z - before.z) < .14, 'no teleporting through the taper');
            if (lead.crossing?.id === crossing) admitted = true;
        }
        assert(admitted, 'the leading pedestrian must reach the clear green crossing in its recorded window');
    });
});
