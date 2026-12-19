// Real crossing markers exercised under varied pedestrian loads (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const exportPath = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const roads = JSON.parse(fs.readFileSync(exportPath + 'road-network.json'));
const signaled = new Set(roads.signalGroups.flatMap(group => group.controlledEdgeIds));
const markers = roads.edges.filter(e => e.mode === 'pedestrian' && e.kind === 'crosswalk' && signaled.has(e.id));

const stub = (id, from, to, start, end, widthMetres) => ({
    id, from, to, points: [start, end], widthMetres, kind: 'sidewalk', mode: 'pedestrian',
});
const endAt = (a, b, d) => {
    const dx = a[0] - b[0], dz = a[2] - b[2], n = Math.hypot(dx, dz);
    return [a[0] + dx * d / n, a[1], a[2] + dz * d / n];
};

describe('Authored city crosswalk matrix', function () {
    this.timeout(15000);
    let SidewalkTraffic;
    before(async () => { ({ SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs')); });
    it('covers all twelve independently marked directions', () => {
        assert.equal(markers.length, 12);
    });

    for (const zebra of markers) {
        it(zebra.id + ': handles idle green, red queues, then a clear green at 1× and 3×', () => {
            const a = zebra.points[0], b = zebra.points.at(-1), width = Math.max(1.2, zebra.widthMetres);
            // Real marked crossing; isolated sidewalks make "clear exit" an
            // explicit precondition, not an assumption about the whole crowd.
            const path = stub('matrix.approach', 'entry', zebra.from, endAt(a, zebra.points[1], 17), a, width);
            const exit = stub('matrix.exit', zebra.to, 'leave', b, endAt(b, zebra.points.at(-2), 20), width);
            for (const delta of [1 / 60, 1 / 30, 0.05, 0.1]) {
                for (const members of [['walk'], ['scooter'], ['walk', 'walk', 'scooter'], ['scooter', 'walk', 'scooter', 'walk']]) {
                    const label = zebra.id + ' at step ' + delta + ' for ' + members.join(',');
                    let green = true;
                    const traffic = new SidewalkTraffic({
                        edges: [path, zebra, exit], controls: [],
                        signalGroups: [{ id: 'matrix.signal', controlledEdgeIds: [zebra.id] }],
                    }, id => green && id === zebra.id);
                    traffic.update(delta);
                    assert.equal(traffic.occupiedCrosswalks.size, 0, 'empty green cannot occupy road');
                    assert.equal(traffic.waitingCrosswalks.size, 0, 'empty green cannot demand entry');

                    green = false;
                    const cohort = members.map((kind, i) => traffic.spawn(path.id, (15 - i * 2.2) / 17, kind,
                        [0.42, 0.21, 0.83, 0.62][i]));
                    assert(cohort.every(Boolean), label);
                    for (let t = 0; t < 10; t += delta) {
                        traffic.update(delta);
                        assert.equal(traffic.occupiedCrosswalks.size, 0, 'no admissions during red: ' + label);
                    }
                    const head = cohort[0];
                    assert.equal(head.edgeId, path.id);
                    assert(head.speed < 0.06, 'front is actually waiting: ' + label);
                    assert(traffic.waitingCrosswalks.has(zebra.id), 'real curb demand: ' + label);

                    green = true;
                    assert(traffic.canEnter(head, zebra.id, traffic.zebraLandings.get(zebra.id)), 'green and genuinely clear: ' + label);
                    const seen = new Set();
                    const inside = new Map();
                    let firstArrival;
                    for (let t = 0; t < 30 && seen.size < members.length; t += delta) {
                        traffic.update(delta);
                        for (const actor of cohort) {
                            if (actor.crossing?.id === zebra.id || actor.edgeId === zebra.id) {
                                seen.add(actor);
                                firstArrival ??= t + delta;
                            }
                            if (actor.edgeId === zebra.id) {
                                const stopped = actor.speed < 0.05 ? (inside.get(actor) ?? 0) + delta : 0;
                                inside.set(actor, stopped);
                                assert(stopped < 0.45, 'admitted actor keeps moving across an empty exit: ' + label);
                            }
                        }
                    }
                    assert(firstArrival <= 2.4, 'empty green landing must not leave the ready head stuck: ' + label);
                    assert.equal(seen.size, members.length, 'all admitted without body jumps: ' + label);
                    green = false;
                    for (let t = 0; t < 24 && traffic.occupiedCrosswalks.size; t += delta) traffic.update(delta);
                    assert.equal(traffic.occupiedCrosswalks.size, 0, 'all admitted actors clear the road after red: ' + label);
                }
            }
        });
    }
});
