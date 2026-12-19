// Verify the approved Astra export and paired road priority. ChatGPT-assisted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/';
const parse = file => JSON.parse(fs.readFileSync(pack + file + '.json', 'utf8'));

describe('Astra stage 1 paired crossing package', () => {
    let readStage, RoadNetwork, JunctionController;
    before(async () => {
        ({ readAstraStage1: readStage } = await import(area + 'astra-stage1.mjs'));
        ({ RoadNetwork } = await import(area + 'road_network.mjs'));
        ({ JunctionController } = await import(area + 'road_controllers.mjs'));
    });

    it('selects the approved city on the ordinary URL and keeps an explicit legacy fallback', async () => {
        const { usesAstraStage1 } = await import(area + 'city-assets.mjs');
        assert.equal(usesAstraStage1(''), true);
        assert.equal(usesAstraStage1('?debug=1'), true);
        assert.equal(usesAstraStage1('?astra-stage1=1'), true);
        assert.equal(usesAstraStage1('?debug=1&astra-stage1=0'), false);
    });

    it('validates all eight directions and rejects misplaced routes or the wrong city', () => {
        const roads = parse('road-network');
        const sidecar = parse('priority-approaches');
        const ready = readStage(roads, sidecar);
        assert.equal(ready.crossingIds.size, 8);
        assert.equal(ready.circuits.length, 2);
        assert.equal(readStage({ ...roads, citySha256:'unmatched' }, sidecar), undefined);
        sidecar.crossings[0].pedestrianApproaches[0].exitIds = ['nonexistent'];
        assert.equal(readStage(roads, sidecar), undefined);
    });

    it('protects the chosen exit beyond a short apron instead of the first exported branch', async () => {
        const { SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs');
        const edge = (id, from, to, p, q, kind = 'sidewalk') =>
            ({ id, from, to, points: [p,q], kind, widthMetres: 1.6, mode: 'pedestrian' });
        const roads = { edges: [
            edge('zebra','a','b',[0,0,10],[4,0,10],'crosswalk'),
            edge('wrong','b','wrong-end',[4,0,10],[8,0,10]),
            edge('apron','b','c',[4,0,10],[4,0,10.45]),
            edge('chosen','c','exit',[4,0,10.45],[4,0,15]),
        ], controls: [], signalGroups: [] };
        const traffic = new SidewalkTraffic(roads, () => true, undefined, new Set(['zebra']));
        const walker = { kind:'walk', edgeId:'zebra', distance:2.55, offset:0,
            radius:.29, halfLength:.3, pace:1.3, side:.1, yaw:Math.PI/2, vx:0, vz:0, speed:0 };
        traffic.agents.push(walker);
        assert.equal(traffic.outgoing.get('b')[0].edge.id, 'wrong');
        assert(traffic.setDirectedRoute(walker,['zebra','apron','chosen']));
        traffic.positions.set(walker,traffic.pose(walker));
        traffic.prepareCrossingDischarge(1/30);
        const corridor = traffic.protectedCrossingLanes.find(row => row.entrant === walker)?.sections?.[1];
        assert(corridor);
        assert(Math.abs(corridor.curb.x - 4) < 1e-8);
        assert(Math.abs(corridor.curb.z - 11.15) < 1e-8);
        assert(Math.abs(corridor.pavement.x - 4) < 1e-8);
        assert(Math.abs(corridor.pavement.z - 12.5) < 1e-8);
    });

    it('does not pre-sample lateral pavement for an audited centerline-only route', async () => {
        const { SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs');
        const edge = (id, from, to, p, q) =>
            ({ id, from, to, points:[p,q], kind:'sidewalk', widthMetres:.9, mode:'pedestrian' });
        const roads = { edges:[
            edge('edge.walk.s1.test-a','a','b',[0,0,0],[0,0,25]),
            edge('edge.walk.s1.test-b','b','c',[0,0,25],[0,0,48]),
        ], controls:[], signalGroups:[] };
        let samples = 0;
        const surface = () => { samples++; return 0; };
        const legacy = new SidewalkTraffic(roads, () => true, surface);
        assert(legacy && samples > 100, 'ordinary sidewalk width is still measured');
        samples = 0;
        const stage = new SidewalkTraffic(roads, () => true, surface, new Set(['marked']));
        assert.equal(samples,0,'no lateral width scan for explicit walking routes');
        const walker = stage.spawn(roads.edges[0].id,.3,'walk',.7);
        assert(walker);
        assert(stage.setDirectedRoute(walker,roads.edges.map(row=>row.id)));
        for(let i=0;i<60;i++) stage.update(1/30);
        assert(stage.pose(walker).z > 7.5);
        assert.equal(stage.pose(walker).x,0);
        assert.equal(samples,0);
    });

    it('lets a turning car clear before the next walker and protects an occupied zebra', () => {
        const roads = parse('road-network');
        const network = new RoadNetwork({ ...roads, signalHeads: roads.signalHeads.map(h => ({ ...h, lenses: [] })) });
        const sidecar = parse('priority-approaches');
        const ready = readStage(roads, sidecar);
        for (const zebra of sidecar.crossings) for (const direction of zebra.pedestrianApproaches) {
            for (const turn of zebra.vehicleApproaches) {
                const j = roads.junctions.find(row => row.id === zebra.junctionId);
                const signal = new JunctionController(j, network, new Map(), undefined, ready.byJunction.get(j.id));
                const id = direction.edgeId;
                const actual = { edgeId:turn.incomingEdgeId, nextEdgeId:turn.movementEdgeId, laneQueue:{},
                    frontOverhangMetres:2.1, rearOverhangMetres:2.1, totalDistanceMetres:300,
                    distanceAlongEdgeMetres:network.getEdgeLength(turn.incomingEdgeId)-3.4 };
                assert(signal.canPedestrianEnter(id));
                signal.setOccupiedCrosswalks(new Set(),new Set([id]),new Set([id]));
                assert.equal(signal.getFeatures(actual,2).at(0)?.maxSpeedMps,0);
                assert(signal.canPedestrianEnter(id));
                signal.setOccupiedCrosswalks(new Set(),new Set(),new Set());
                assert.equal(signal.getFeatures(actual,2).length,0);
                assert(!signal.canPedestrianEnter(id));
                signal.setOccupiedCrosswalks(new Set(),new Set([id]),new Set([id]));
                assert.equal(signal.getFeatures(actual,2).length,0);
                actual.totalDistanceMetres+=network.getEdgeLength(actual.edgeId)+network.getEdgeLength(actual.nextEdgeId)+10;
                signal.update(.1);
                assert(signal.canPedestrianEnter(id));
                signal.setOccupiedCrosswalks(new Set([id]),new Set(),new Set());
                assert.equal(signal.getFeatures(actual,2).at(0)?.maxSpeedMps,0);
            }
        }
    });
});
