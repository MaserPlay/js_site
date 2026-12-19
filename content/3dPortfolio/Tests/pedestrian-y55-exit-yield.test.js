// West Y55 exit contention regression, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const exportPath = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const inner = 'edge.avenue.pedestrian.inner.west';
const outer = 'edge.avenue.pedestrian.outer.west';
const west = ['edge.y55.crosswalk.W.0', 'edge.y55.crosswalk.W.1'];

// Ten local anonymous actors (kind, path, progress, offset, radius, heading).
// This is the geometry configuration in which both west directions blocked
// one another on green: the scooter is at W.0's exit, the walker at W.1's.
const actors = [
    ['walk', outer, 25.408, -.019, .296, 3.142],
    ['walk', inner, 14.075, .034, .313, 0],
    ['walk', inner, 12.133, 1.103, .302, .085],
    ['walk', outer, 23.626, .939, .319, 3.139],
    ['walk', 'visit.lava-promenade', 27.296, 0, .325, 2.198],
    ['walk', inner, 12.892, .517, .305, .085],
    ['walk', inner, 11.517, 1.437, .328, .085],
    ['walk', outer, 24.044, -.655, .281, 3.139],
    ['walk', inner, 13.427, -.228, .297, .085],
    ['scooter', inner, 12.598, -.708, .340, .085],
];

describe('Y55 opposing pedestrian queues', function () {
    this.timeout(15000);
    it('unblocks each green direction but leaves the same actors off a red zebra', async function () {
        const city = fs.readFileSync(exportPath + 'city.meshopt.glb');
        if (city.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/')) this.skip();
        const roads = JSON.parse(fs.readFileSync(exportPath + 'road-network.json'));
        const [{ SidewalkTraffic }, { walkablePavement }, { cityDestinations }, { GLTFLoader }, { MeshoptDecoder }] =
            await Promise.all([
                import(area + 'sidewalk-traffic.mjs'),
                import(area + 'walkable-pavement.mjs'),
                import(area + 'pedestrian-destinations.mjs'),
                import('three/addons/loaders/GLTFLoader.js'),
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
        const paved = walkablePavement(gltf.scene, roads.edges.filter(e => e.mode === 'pedestrian' && e.kind === 'sidewalk'));
        for (const green of [false, true]) {
            const traffic = new SidewalkTraffic(roads, id => green && west.includes(id), paved);
            for (const destination of cityDestinations) traffic.addDestination(destination);
            for (const [kind, edgeId, distance, offset, radius, yaw] of actors) {
                const v = kind === 'walk' ? (radius - .26) / .07 : .71;
                traffic.agents.push({ kind, edgeId, distance, offset, radius, yaw, side: v * 2 - 1,
                    halfLength: kind === 'walk' ? .3 : .69, pace: kind === 'walk' ? .88 + .88 * v : 2.35 + .6 * v,
                    speed: 0, vx: 0, vz: 0, crossing: undefined });
            }
            const entrants = new Set(), occupied = new Set();
            const leaders = traffic.agents.slice(0, 2);
            for (let frame = 0; frame < 60; frame++) {
                traffic.update(1 / 30);
                for (const id of traffic.occupiedCrosswalks) occupied.add(id);
                for (const leader of leaders) if (west.includes(leader.crossing?.id)) entrants.add(leader);
            }
            assert.deepEqual([...occupied].sort(), green ? west : []);
            assert.equal(entrants.size, green ? 2 : 0);
        }
    });
});
