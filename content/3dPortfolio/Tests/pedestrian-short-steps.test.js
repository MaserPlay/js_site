// Actual metres, not per-frame movement: queue regression developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Short steps at a pedestrian signal', () => {
    let SidewalkTraffic;
    before(async () => {
        ({ SidewalkTraffic } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs'));
    });
    function fixture() {
        const edge = (id, from, to, p, q, kind = 'sidewalk') =>
            ({ id, from, to, points: [p,q], widthMetres: 1.6, kind, mode: 'pedestrian' });
        const roads = { edges: [
            edge('approach','a','b',[0,0,0],[0,0,10]),
            edge('zebra','b','c',[0,0,10],[4,0,10],'crosswalk'),
            edge('exit','c','d',[4,0,10],[4,0,22]),
        ], controls: [], signalGroups: [] };
        let open = false;
        const traffic = new SidewalkTraffic(roads, id => id === 'zebra' && open, () => 0);
        return { traffic, green: () => { open = true; } };
    }

    it('does not make the waiting walker twitch to move another 8 cm, but moves on green', () => {
        for (const fps of [10,30,60,200]) {
            const { traffic, green } = fixture();
            const walker = traffic.spawn('approach', .8, 'walk', .5);
            assert(walker);
            const stop = 10 - (walker.halfLength + .09 + (walker.side + 1) * .05);
            walker.distance = stop - .08;
            walker.diagnosticMotion = 'waiting-at-crossing';
            const original = traffic.pose(walker);
            for (let frame=0; frame<fps; frame++) traffic.update(1/fps);
            assert.deepEqual(traffic.pose(walker), {...original,yaw: walker.yaw});
            green();
            for (let frame=0; frame<fps; frame++) traffic.update(1/fps);
            assert.equal(walker.edgeId, 'zebra');
        }
    });

    it('slows a moving walker at a red curb rather than treating every short step as stationary', () => {
        for (const fps of [10,30,60,200]) {
            const { traffic } = fixture();
            const walker = traffic.spawn('approach', .77, 'walk', .5);
            assert(walker);
            let earlier = false, later = false;
            const start = walker.distance;
            for (let frame=0; frame<fps*5; frame++) {
                traffic.update(1/fps);
                const toCurb = 10 - walker.distance;
                if (toCurb > .96 && walker.speed > 1.1) earlier = true;
                if (toCurb < .60 && walker.speed > .06 && walker.speed < .72) later = true;
            }
            assert(earlier && later, 'walking pace must fall with remaining distance');
            assert(walker.distance - start > 1.75);
            assert.equal(walker.speed, 0);
            assert(!traffic.occupiedCrosswalks.size);
        }
    });

    it('never spawns before the start of a shorter-than-footstep landing', () => {
        const traffic = new SidewalkTraffic({
            edges: [{ id:'tiny', from:'a', to:'b', points:[[0,0,0],[0,0,.4]],
                kind:'sidewalk', mode:'pedestrian', widthMetres:1.6 }],
            controls: [], signalGroups: [],
        }, () => true);
        const walker = traffic.spawn('tiny', .7, 'walk', .5);
        assert(walker);
        assert.equal(walker.distance, 0);
        const inside = traffic.pose(walker);
        for (let frame=0; frame<10; frame++) traffic.update(.01);
        assert(walker.distance >= 0);
        assert(traffic.pose(walker).z >= inside.z);
    });

});
