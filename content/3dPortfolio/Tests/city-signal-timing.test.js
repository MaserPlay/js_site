// City-specific signal timing regression developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const out = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';

it('extends pedestrian green only at the surveyed busy Y55 junction', async () => {
    const { RoadNetwork } = await import(out + 'road_network.mjs');
    const { JunctionController } = await import(out + 'road_controllers.mjs');
    const road = JSON.parse(fs.readFileSync(
        'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
    const network = new RoadNetwork({ ...road, signalHeads: road.signalHeads.map(h => ({ ...h, lenses: [] })) });
    const windowFor = (junctionId, edgeId, override) => {
        const c = new JunctionController(road.junctions.find(j => j.id === junctionId), network, new Map(), override);
        let longest = 0, current = 0;
        for (let i = 0; i < 250; i++) {
            const state = c.readPedestrianDiagnostic(edgeId);
            assert(state);
            if (state.lamp === 'on') { current += .25; longest = Math.max(longest, current); }
            else current = 0;
            c.update(.25);
        }
        return longest;
    };
    assert.equal(windowFor('junction.avenue.55.walking', 'edge.y55.crosswalk.E.0'), 11);
    assert.equal(windowFor('junction.avenue.crossing.24', 'edge.avenue.pedestrian.outer.bottom'), 8);
    assert.equal(windowFor('junction.avenue.55.walking', 'edge.y55.crosswalk.E.0',
        { vehicleGreen: 14, pedestrianGreen: 8, amber: 3, allRed: 1.5 }), 8);
});

it('pairs only parallel walk and vehicle greens at Y55, then waits through amber and all-red', async () => {
    const { RoadNetwork } = await import(out + 'road_network.mjs');
    const { JunctionController } = await import(out + 'road_controllers.mjs');
    const road = JSON.parse(fs.readFileSync(
        'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
    const network = new RoadNetwork({ ...road, signalHeads: road.signalHeads.map(h => ({ ...h, lenses: [] })) });
    const ctrl = new JunctionController(road.junctions.find(j => j.id === 'junction.avenue.55.walking'), network, new Map());
    const lamp = side => ctrl.readPedestrianDiagnostic('edge.y55.crosswalk.' + side + '.0').lamp;
    const mayDrive = group => ctrl.getSignalState('group.y55.vehicle.' + group).allowEntry;
    assert.deepEqual(['N','S','E','W'].map(lamp), ['off','off','on','on']);
    assert.equal(mayDrive('main'), true);
    assert.equal(mayDrive('side'), false);
    ctrl.update(11);
    assert.deepEqual(['N','S','E','W'].map(lamp), ['off','off','off','off']);
    assert.equal(mayDrive('main'), true);
    ctrl.update(11);
    assert.equal(ctrl.getSignalState('group.y55.vehicle.main').lamps.amber, 'on');
    ctrl.update(3);
    assert.equal(ctrl.getSignalState('group.y55.vehicle.main').lamps.red, 'on');
    assert.equal(ctrl.getSignalState('group.y55.vehicle.side').lamps.red, 'on');
    ctrl.update(1.5);
    assert.deepEqual(['N','S','E','W'].map(lamp), ['on','on','off','off']);
    assert.equal(mayDrive('main'), false);
    assert.equal(mayDrive('side'), true);
});

it('keeps Y55 straight-through traffic moving but makes turns yield before and during a walk', async () => {
    const { RoadNetwork } = await import(out + 'road_network.mjs');
    const { JunctionController } = await import(out + 'road_controllers.mjs');
    const road = JSON.parse(fs.readFileSync(
        'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
    const network = new RoadNetwork({ ...road, signalHeads: road.signalHeads.map(h => ({ ...h, lenses: [] })) });
    const ctrl = new JunctionController(road.junctions.find(j => j.id === 'junction.avenue.55.walking'), network, new Map());
    const zebra = 'edge.y55.crosswalk.E.0';
    const car = nextEdgeId => ({ edgeId: 'edge.avenue.vehicle.north.2', nextEdgeId, laneQueue: {},
        distanceAlongEdgeMetres: 5, totalDistanceMetres: 5, frontOverhangMetres: 2, rearOverhangMetres: 2 });
    const straight = car('edge.city.junction.y55.S.N');
    const turning = car('edge.city.junction.y55.S.E');
    assert.deepEqual(ctrl.getFeatures(turning,1), [], 'an empty green crossing does not hold a turning car');
    ctrl.setOccupiedCrosswalks(new Set(), new Set([zebra]));
    assert.equal(ctrl.canPedestrianEnter(zebra), true);
    assert.deepEqual(ctrl.getFeatures(straight,1), []);
    assert.equal(ctrl.getFeatures(turning,1)[0].maxSpeedMps, 0, 'yield to people waiting to enter');
    ctrl.setOccupiedCrosswalks(new Set([zebra]), new Set());
    ctrl.update(11.25);
    assert.equal(ctrl.canPedestrianEnter(zebra), false, 'no late entries');
    assert.equal(ctrl.getFeatures(turning,1)[0].maxSpeedMps, 0, 'a walker already on the zebra can still finish');
    assert.deepEqual(ctrl.getFeatures(straight,1), []);
});
