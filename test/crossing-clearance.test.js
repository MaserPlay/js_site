// Crossing landing regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let SidewalkTraffic;
before(async () => {
    ({ SidewalkTraffic } = await import('../node_modules/.city-tests/content/3dPortfolio/sidewalk-traffic.mjs'));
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
