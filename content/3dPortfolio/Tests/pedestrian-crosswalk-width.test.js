// Verify that real-width Y55 crowds stagger across painted stripes (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const routes = [
    ['edge.avenue.pedestrian.inner.east', 'edge.y55.crosswalk.E.0', 4.1, 5.5],
    ['edge.avenue.pedestrian.outer.east', 'edge.y55.crosswalk.E.1', 5.5, 6.9],
    ['edge.avenue.pedestrian.outer.west', 'edge.y55.crosswalk.W.0', -6.9, -5.5],
    ['edge.avenue.pedestrian.inner.west', 'edge.y55.crosswalk.W.1', -5.5, -4.1],
];

describe('Y55 crowds use the painted width', function () {
    this.timeout(15000);
    let SidewalkTraffic, network, ground;
    before(async function () {
        const full = fs.readFileSync(pack + 'city.meshopt.glb');
        if (full.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/')) this.skip();
        const [traffic, { walkablePavement }, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
            import(area + 'sidewalk-traffic.mjs'), import(area + 'walkable-pavement.mjs'),
            import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
        ]);
        SidewalkTraffic = traffic.SidewalkTraffic;
        const oldSelf = globalThis.self, oldBitmap = globalThis.createImageBitmap;
        let scene;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            scene = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
                .parseAsync(full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength), '')).scene;
        } finally {
            if (oldSelf === undefined) delete globalThis.self; else globalThis.self = oldSelf;
            if (oldBitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = oldBitmap;
        }
        network = JSON.parse(fs.readFileSync(pack + 'road-network.json'));
        ground = walkablePavement(scene, network.edges.filter(e => e.kind === 'sidewalk' && e.mode === 'pedestrian'));
    });

    for (const [side, pairs] of [['east', routes.slice(0, 2)], ['west', routes.slice(2)]]) {
        for (const dt of [1 / 45, 0.05]) {
            it('staggers both ' + side + ' queues on green without losing clearance at dt=' + dt, () => {
                let green = false;
                const enabled = new Set(pairs.map(([, id]) => id));
                const traffic = new SidewalkTraffic(network, id => green && enabled.has(id), ground);
                const crowds = pairs.map(([edge, id, minX, maxX]) => {
                    const path = traffic.paths.get(edge), span = path.crossings.find(c => c.id === id);
                    const actors = [0.04, 0.82, 0.14, 0.78].map((v, i) => traffic.spawn(edge,
                        (span.start - [2, 3.45, 5, 6.8][i]) / path.length, 'walk', v));
                    assert.ok(actors.every(Boolean));
                    return { actors, id, path, span, minX, maxX, seen: new Set(), spread: 0, stopped: new Map() };
                });
                for (let time = 0; time < 29; time += dt) {
                    green = time >= 6 && time < 22;
                    traffic.update(dt);
                    for (const group of crowds) {
                        const { actors, id, path, span, minX, maxX, seen, stopped } = group;
                        for (const a of actors) {
                            const p = traffic.pose(a);
                            if (a.crossing?.id === id) {
                                if (!seen.has(a)) assert.ok(green, 'no new admission whenever the signal is red');
                                seen.add(a);
                            }
                            if (a.edgeId !== path.edge.id || a.distance <= span.start + .6 || a.distance >= span.end - .6) continue;
                            assert.ok(p.x - a.radius >= minX - .015 && p.x + a.radius <= maxX + .015, 'stays in its marked half');
                            assert.ok(Math.abs(Math.sin(p.yaw)) < .06, 'body faces across not toward its neighbour');
                            stopped.set(a, a.speed >= .08 ? 0 : (stopped.get(a) ?? 0) + dt);
                            assert.ok(stopped.get(a) < .45, 'no sustained stop on the carriageway');
                        }
                        for (let i = 1; i < actors.length; i++) for (let j = 0; j < i; j++) {
                            const [a, b] = [actors[i], actors[j]];
                            if ([a,b].some(o => o.edgeId !== path.edge.id || o.distance <= span.start + 2.2 ||
                                o.distance >= span.end - 2.2)) continue;
                            const longitudinal = Math.abs(a.distance - b.distance);
                            const lateral = Math.abs(traffic.pose(a).x - traffic.pose(b).x);
                            assert.ok(Math.hypot(longitudinal / (a.halfLength + b.halfLength + .12),
                                lateral / (a.radius + b.radius + .06)) > .975, 'maintains physical clearance');
                            if (longitudinal < 1.05) group.spread = Math.max(group.spread, lateral);
                        }
                    }
                }
                for (const { actors, seen, spread } of crowds) {
                    assert.equal(seen.size, actors.length);
                    assert.ok(spread > .62, 'walkers are staggered across the stripe, not marching on one centerline');
                }
                assert.equal(traffic.occupiedCrosswalks.size, 0, 'the whole group clears before the next vehicle phase');
            });
        }
    }
});
