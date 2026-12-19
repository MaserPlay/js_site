// Crossing landing regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let SidewalkTraffic;
before(async () => {
    ({ SidewalkTraffic } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs'));
});

const edge = (id, from, to, a, b, kind = 'sidewalk', widthMetres = 1.2) => ({
    id, from, to, points: [a, b], widthMetres, kind, mode: 'pedestrian',
});
const approach = edge('approach', 'a', 'b', [0, 0, 0], [0, 0, 10]);
const zebra = edge('zebra', 'b', 'c', [0, 0, 10], [4, 0, 10], 'crosswalk');
const exit = edge('exit', 'c', 'd', [4, 0, 10], [4, 0, 17]);
// A perpendicular walkway shares the landing, but remains a separate route.
const corner = edge('corner', 'm', 'n', [4, 0, 5], [4, 0, 10]);
const tick = (traffic, seconds) => {
    for (let frame = 0; frame < seconds * 60; frame++) traffic.update(1 / 60);
};

describe('Crossing exit clearance', () => {

    it('holds the heading of the crowd at the crossing and still lets it move on green', async function () {
        this.timeout(8000);
        const root = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
        const { RoadNetwork } = await import(root + 'road_network.mjs');
        const { JunctionController } = await import(root + 'road_controllers.mjs');
        const { cityDestinations } = await import(root + 'pedestrian-destinations.mjs');
        const data = JSON.parse(require('node:fs').readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
        const network = new RoadNetwork({ ...data, signalHeads: data.signalHeads.map(head => ({ ...head, lenses: [] })) });
        const signals = data.junctions.filter(j => j.id.startsWith('junction.avenue.')).map(j =>
            new JunctionController(j, network, new Map()));
        const allow = id => signals.some(signal => signal.canPedestrianEnter(id));
        const traffic = new SidewalkTraffic(data, allow, () => 0.172);
        const sidewalks = data.edges.filter(e => e.mode === 'pedestrian' && e.kind === 'sidewalk');
        for (const [i, fraction, variation] of [[0, 0.74, 0.71], [2, 0.10, 0.33]]) {
            assert(traffic.spawn(sidewalks[i].id, fraction, 'scooter', variation));
        }
        cityDestinations.forEach(destination => traffic.addDestination(destination));
        const fractions = [0.19, 0.77, 0.33, 0.92, 0.44, 0.60, 0.07, 0.53, 0.84, 0.26, 0.12, 0.68, 0.39, 0.97, 0.48];
        for (let i = 0; i < sidewalks.length * fractions.length && traffic.agents.length < 38; i++) {
            traffic.spawn(sidewalks[i % sidewalks.length].id, fractions[Math.floor(i / sidewalks.length)],
                'walk', (0.19 + i * 0.61803398875) % 1);
        }
        assert.equal(traffic.agents.length, 38);
        const starts = new Map(sidewalks.map(edge => [edge.id,
            data.controls.filter(c => c.edgeId === edge.id).map(c => c.distanceAlongMetres)]));
        const states = new Map(traffic.agents.map(agent => [agent, {
            edge: agent.edgeId, offset: agent.offset, distance: agent.distance, direction: 0, lastCross: null
        }]));
        let reversals = 0, entered = 0;
        const delta = 1 / 30;
        for (let frame = 0; frame < 52 / delta; frame++) {
            signals.forEach(signal => signal.update(delta));
            traffic.update(delta);
            for (const a of traffic.agents) {
                const state = states.get(a), crossed = a.crossing?.id ?? null;
                if (crossed && state.lastCross !== crossed) entered++;
                const controlAhead = starts.get(a.edgeId)?.some(d => d - a.distance >= 0 && d - a.distance < 3.25);
                if (!crossed && a.edgeId === state.edge && controlAhead &&
                    Math.abs(a.distance - state.distance) / delta < 0.15 && Math.abs(a.offset - state.offset) / delta > 0.26) {
                    const sign = Math.sign(a.offset - state.offset);
                    if (state.direction && state.direction !== sign) reversals++;
                    state.direction = sign;
                    assert(Math.abs(Math.sin(a.yaw)) < 0.2, 'a sideways adjustment must not turn the body to face another walker');
                }
                Object.assign(state, { edge: a.edgeId, offset: a.offset, distance: a.distance, lastCross: crossed });
            }
        }
        assert(reversals <= 12, 'too many repeated sideways shifts: ' + reversals);
        assert(entered >= 25, 'holding position must not freeze the queue through green');
    });


    it('drains both queues when scooters must slow down at a narrowing paired curb', () => {
        const data = JSON.parse(require('node:fs').readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
        const zebraIds = ['edge.avenue.pedestrian.inner.bottom', 'edge.avenue.pedestrian.outer.bottom'];
        const approachIds = ['edge.avenue.pedestrian.inner.west', 'edge.avenue.pedestrian.outer.east'];
        let green = false;
        const traffic = new SidewalkTraffic(data, id => green && zebraIds.includes(id),
            x => Math.abs(x) >= 4.4 && Math.abs(x) <= 7 ? 0.172 : undefined);
        const cohorts = approachIds.map((id, side) => {
            const { points } = data.edges.find(e => e.id === id);
            const length = points.slice(1).reduce((sum, b, i) =>
                sum + Math.hypot(...b.map((v, j) => v - points[i][j])), 0);
            return Array.from({ length: side ? 3 : 5 }, (_, i) => {
                const agent = traffic.spawn(id, 1 - (2.35 + i * 1.63) / length, i === 1 ? 'scooter' : 'walk',
                    (0.331 + i * 0.618 + side * 0.31) % 1);
                assert(agent);
                return agent;
            });
        });
        const delta = 1 / 30;
        const crossed = cohorts.map(() => new Set());
        const stalled = new Map();
        for (let frame = 0; frame < 32 / delta; frame++) {
            green = frame >= 10 / delta && frame < 18 / delta;
            traffic.update(delta);
            cohorts.forEach((cohort, i) => cohort.forEach(a => {
                if (a.crossing || a.edgeId === zebraIds[i]) {
                    if (!crossed[i].has(a)) assert(green, 'nobody new enters on red');
                    crossed[i].add(a);
                }
                const framesStopped = a.edgeId === zebraIds[i] && a.speed < 0.05 ? (stalled.get(a) ?? 0) + 1 : 0;
                stalled.set(a, framesStopped);
                assert(framesStopped < 0.5 / delta, 'once in the road, do not stall');
            }));
        }
        assert.deepEqual(crossed.map(group => group.size), [5, 3]);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });

    it('lets two opposite scooter lanes at the real Y55 zebra start on the same green', () => {
        const network = JSON.parse(require('node:fs').readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
        const inner = 'edge.avenue.pedestrian.inner.west';
        const outer = 'edge.avenue.pedestrian.outer.west';
        const signals = ['edge.y55.crosswalk.W.1', 'edge.y55.crosswalk.W.0'];
        let green = false;
        const traffic = new SidewalkTraffic(network, id => signals.includes(id) && green);
        const first = traffic.spawn(inner, 0.235, 'scooter', 0.33);
        const second = traffic.spawn(outer, 0.43, 'scooter', 0.71);
        assert(first && second);
        tick(traffic, 5);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
        const clearances = [
            -60.2 - traffic.pose(first).z - first.halfLength,
            traffic.pose(second).z - (-49.8) - second.halfLength,
        ];
        for (const gap of clearances) assert(gap >= 0.08 && gap <= 0.21, 'front-to-curb gap: ' + gap);
        green = true;
        tick(traffic, 1);
        assert(signals.every(id => traffic.occupiedCrosswalks.has(id)));
        green = false;
        tick(traffic, 6);
        assert(traffic.pose(first).z > -49.1);
        assert(traffic.pose(second).z < -60.9);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });

    it('lets a walker wait right at the curb without putting a foot in the street', () => {
        let green = false;
        const traffic = new SidewalkTraffic({ edges: [approach, zebra, exit], controls: [], signalGroups: [] }, () => green);
        const walker = traffic.spawn('approach', 0.8, 'walk', 0.95);
        assert(walker);
        tick(traffic, 5);
        const gap = 10 - traffic.pose(walker).z - walker.halfLength;
        assert(gap >= 0.08 && gap <= 0.21, 'front-to-curb gap: ' + gap);
        assert.equal(walker.speed, 0);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
        green = true;
        tick(traffic, 0.6);
        assert.equal(walker.edgeId, 'zebra');
    });

    it('holds a five-person queue on the sidewalk even on green when the far landing is blocked', () => {
        let green = false;
        const traffic = new SidewalkTraffic({ edges: [approach, zebra, exit, corner], controls: [], signalGroups: [] }, () => green);
        const blocker = traffic.spawn('corner', 0.75, 'walk', 0.3);
        const walkers = [0.75, 0.59, 0.43, 0.27, 0.11].map((p, i) => traffic.spawn('approach', p, 'walk', 0.42 + i * 0.04));
        assert(blocker && walkers.every(Boolean));
        tick(traffic, 5);
        green = true;
        tick(traffic, 15);
        assert.equal(traffic.pose(blocker).z, 10);
        assert(walkers.every(agent => agent.edgeId === 'approach' && traffic.pose(agent).z + agent.halfLength < 10));
        assert.equal(traffic.occupiedCrosswalks.size, 0);

        traffic.remove(blocker);
        tick(traffic, 20);
        assert(walkers.every(agent => agent.edgeId === 'exit'));
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });

    it('reserves the turn and keeps vehicles waiting until a scooter clears the curb on red', () => {
        let green = true;
        const traffic = new SidewalkTraffic({ edges: [approach, zebra, exit, corner], controls: [], signalGroups: [] }, () => green);
        const scooter = traffic.spawn('approach', 0.83, 'scooter', 0.5);
        assert(scooter);
        for (let i = 0; i < 180 && !traffic.occupiedCrosswalks.has('zebra'); i++) traffic.update(1 / 60);
        assert.equal(scooter.edgeId, 'approach');
        assert(scooter.distance + scooter.halfLength >= 10);
        assert(traffic.occupiedCrosswalks.has('zebra'));
        const sideWalker = traffic.spawn('corner', 0.6, 'walk', 0.85);
        const follower = traffic.spawn('approach', 0.67, 'walk', 0.2);
        assert(sideWalker && follower);
        green = false;
        let clearanceFrames = 0;
        for (let f = 0; f < 240; f++) {
            traffic.update(1 / 60);
            if (scooter.edgeId === 'zebra') assert(scooter.speed > 0.05, 'scooter must not stop on the stripes');
            if (scooter.edgeId === 'exit' && scooter.distance < scooter.halfLength) {
                assert(traffic.occupiedCrosswalks.has('zebra'));
                clearanceFrames++;
            }
        }
        assert(clearanceFrames > 0);
        assert.equal(scooter.edgeId, 'exit');
        assert(follower.edgeId === 'approach' && traffic.pose(follower).z + follower.halfLength < 10);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
        assert(sideWalker.distance > 4, 'corner walker can continue after the scooter clears');
    });

    it('uses the same clearance for an authored signal in the middle of a sidewalk', () => {
        const continuous = edge('through', 'a', 'b', [-8, 0, 10], [12, 0, 10]);
        const marker = edge('stripe', 'c', 'd', [0, 0, 10], [4, 0, 10], 'crosswalk');
        let green = false;
        const traffic = new SidewalkTraffic({
            edges: [continuous, marker, corner],
            controls: [{ edgeId: 'through', distanceAlongMetres: 8, signalGroupId: 'pedestrian' }],
            signalGroups: [{ id: 'pedestrian', controlledEdgeIds: ['stripe'] }],
        }, () => green);
        const blocker = traffic.spawn('corner', 0.75, 'walk', 0.3);
        const walker = traffic.spawn('through', 0.29, 'walk', 0.5);
        assert(blocker && walker);
        tick(traffic, 5);
        green = true;
        tick(traffic, 9);
        assert(traffic.pose(walker).x + walker.halfLength < 0);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
        traffic.remove(blocker);
        for (let i = 0; i < 180 && !traffic.occupiedCrosswalks.has('stripe'); i++) traffic.update(1 / 60);
        assert(traffic.occupiedCrosswalks.has('stripe'));
        green = false;
        for (let f = 0; f < 360; f++) {
            traffic.update(1 / 60);
            const { x } = traffic.pose(walker);
            if (x > 0 && x < 4) assert(walker.speed > 0.05);
        }
        assert(traffic.pose(walker).x > 4.3);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });
});
