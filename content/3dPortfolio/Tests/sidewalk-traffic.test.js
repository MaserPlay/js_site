// Pedestrian behavior regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');

let SidewalkTraffic, JunctionController, RoadNetwork, rigHeadingCorrection, PedestrianGait, scooterPrototypes, THREE;
before(async () => {
    ({ SidewalkTraffic } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs'));
    ({ JunctionController } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/road_controllers.mjs'));
    ({ RoadNetwork } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/road_network.mjs'));
    ({ rigHeadingCorrection, PedestrianGait } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs'));
    ({ scooterPrototypes } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/scooter-models.mjs'));
    THREE = await import('three');
});

const makeEdge = (id, from, to, a, b, kind = 'sidewalk', widthMetres = 2.4) => ({
    id, from, to, points: [a, b], widthMetres, kind, mode: 'pedestrian',
});
const sidewalk = makeEdge('street', 'a', 'b', [0, 0, 0], [0, 0, 10]);
const crossing = makeEdge('cross', 'b', 'c', [0, 0, 10], [4, 0, 10], 'crosswalk');
const exit = makeEdge('exit', 'c', 'd', [4, 0, 10], [4, 0, 17]);
const input = (edges, controls = [], signalGroups = []) => ({ edges, controls, signalGroups });
const tick = (traffic, seconds) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) traffic.update(0.1);
};

describe('Pedestrian model heading', () => {
    it('matches the published model heading without applying the legacy turn', () => {
        const path = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/pedestrian-catalog.json';
        const catalog = JSON.parse(fs.readFileSync(path, 'utf8'));
        assert(catalog.models.length > 0);
        for (const model of catalog.models) {
            assert.equal(model.forwardAxis, '+Z');
            assert.equal(rigHeadingCorrection(model.forwardAxis), 0);
        }
        const up = new THREE.Vector3(0, 1, 0);
        const forward = new THREE.Vector3(0, 0, 1);
        for (const [axis, source] of [['-Z', [0, 0, -1]], ['+X', [1, 0, 0]], ['-X', [-1, 0, 0]]]) {
            const corrected = new THREE.Vector3(...source).applyAxisAngle(up, rigHeadingCorrection(axis));
            assert(corrected.distanceTo(forward) < 1e-6);
        }
    });
});

describe('Pedestrian animation state', () => {
    it('does not alternate between Walk and Idle on single-frame avoidance steps', () => {
        const gait = new PedestrianGait();
        for (let i = 0; i < 30; i++) {
            assert.equal(gait.update(0.7, 1 / 60), false);
            assert.equal(gait.update(0, 1 / 60), false);
        }
        for (let i = 0; i < 5; i++) gait.update(1.3, 1 / 60);
        assert.equal(gait.update(0, 0), true);
        for (let i = 0; i < 18; i++) {
            assert.equal(gait.update(0, 1 / 60), true);
            assert.equal(gait.update(0.52, 1 / 60), true);
        }
        for (let i = 0; i < 8; i++) gait.update(0, 1 / 60);
        assert.equal(gait.update(0, 1 / 60), false);
    });
});

describe('Authored scooter models', () => {
    it('reuses the rider pose, helmet and vehicle without their world placement', () => {
        const city = new THREE.Group();
        const make = (name, x) => {
            const object = new THREE.Group();
            object.name = 'RIDER_v15_\u2022_scooter_6_\u2022_' + name;
            object.position.set(x, 0, 100);
            city.add(object);
            return object;
        };
        const vehicle = make('vehicle', 200);
        const person = make('person', 200.25);
        make('helmet', 200.25);
        const [model] = scooterPrototypes(city);
        assert.equal(model.children.length, 3);
        assert.deepEqual(model.children[0].position.toArray(), [0, 0, 0]);
        assert.deepEqual(model.children[1].position.toArray(), [0.25, 0, 0]);
        assert.equal(vehicle.parent, city);
        assert.equal(person.parent, city);
    });
});

describe('Sidewalk traffic', () => {
    it('never enters on red and finishes a crossing if green ends halfway through', () => {
        let green = false;
        const traffic = new SidewalkTraffic(input([sidewalk, crossing, exit]), id => id === 'cross' && green);
        const agent = traffic.spawn('street', 0.8, 'walk', 0.5);
        tick(traffic, 5);
        assert.equal(agent.edgeId, 'street');
        assert(agent.distance < 10 && agent.distance > 8);
        assert(Math.abs(agent.speed) < 0.001);
        assert.equal(traffic.occupiedCrosswalks.size, 0);

        green = true;
        tick(traffic, 2);
        assert.equal(agent.edgeId, 'cross');
        assert(traffic.occupiedCrosswalks.has('cross'));

        green = false;
        tick(traffic, 5);
        assert.equal(agent.edgeId, 'exit');
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });

    it('respects a signal halfway along the authored sidewalk', () => {
        const network = JSON.parse(fs.readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
        const id = 'edge.avenue.pedestrian.inner.east';
        let green = false;
        const traffic = new SidewalkTraffic(network, edge => green && edge === 'edge.y55.crosswalk.E.0');
        const agent = traffic.spawn(id, 0.39, 'scooter', 0.4);
        tick(traffic, 8);
        assert.equal(agent.edgeId, id);
        assert(agent.distance > 23 && agent.distance < 24.55);
        assert(traffic.pose(agent).z > -49.8);

        green = true;
        tick(traffic, 1.6);
        assert(traffic.occupiedCrosswalks.has('edge.y55.crosswalk.E.0'));
        green = false;
        tick(traffic, 5);
        assert(traffic.pose(agent).z < -60.2);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });

    it('faces straight through the mapped Y55 zebra even with a crowd on its approach', () => {
        const network = JSON.parse(fs.readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
        const paths = network.edges.filter(e => e.mode === 'pedestrian' && e.kind === 'sidewalk');
        const fractions = [0.19, 0.77, 0.33, 0.92, 0.44, 0.60, 0.07, 0.53, 0.84, 0.26, 0.12, 0.68, 0.39, 0.97, 0.48];
        let green = false;
        const traffic = new SidewalkTraffic(network, () => green);
        for (let i = 0; i < paths.length * fractions.length && traffic.agents.length < 18; i++) {
            traffic.spawn(paths[i % paths.length].id, fractions[Math.floor(i / paths.length)],
                'walk', (0.19 + i * 0.61803398875) % 1);
        }
        let crossingSteps = 0;
        for (let frame = 0; frame < 60 * 22; frame++) {
            green = frame >= 11 * 60;
            traffic.update(1 / 60);
            for (const agent of traffic.agents) {
                if (agent.edgeId !== 'edge.avenue.pedestrian.inner.east' || agent.speed < 0.12) continue;
                const p = traffic.pose(agent);
                if (p.z > -51 || p.z < -59) continue;
                assert(Math.abs(Math.sin(p.yaw)) < 0.06, `yaw ${p.yaw} at ${p.z}`);
                crossingSteps++;
            }
        }
        assert(crossingSteps > 60);
    });

    it('holds a settled red-light pose even as more walkers approach', () => {
        const traffic = new SidewalkTraffic(input([sidewalk, crossing, exit]), () => false);
        const lead = traffic.spawn('street', 0.8, 'walk', 0.36);
        tick(traffic, 5);
        const waiting = traffic.pose(lead);
        assert.equal(lead.speed, 0);
        const follower = traffic.spawn('street', 0.75, 'walk', 0.91);
        assert(follower);
        for (let i = 0; i < 180; i++) {
            traffic.update(1 / 60);
            assert.deepEqual(traffic.pose(lead), waiting);
            assert.equal(lead.speed, 0);
        }
    });

    it('walks an optional paved detour, rejoins the sidewalk, and rejects a disconnected destination', () => {
        const path = makeEdge('street', 'a', 'b', [0, 0, 0], [0, 0, 25], 'sidewalk', 2);
        const traffic = new SidewalkTraffic(input([path]), () => false, (x, z) =>
            Math.abs(x) < 1 || (x > 0 && x < 5 && z > 2.5 && z < 11) ? 0 : undefined);
        assert.equal(traffic.addDestination({ id: 'grass', sidewalkId: 'street',
            waypoints: [[0, 0, 3], [-3, 0, 5], [0, 0, 8]] }), false);
        assert.equal(traffic.addDestination({ id: 'plaza', sidewalkId: 'street',
            waypoints: [[0, 0, 3], [3, 0, 5], [3, 0, 6], [0, 0, 8]] }), true);
        const walker = traffic.spawn('street', 0.04, 'walk', 0.31);
        let furthestX = 0;
        for (let i = 0; i < 145; ++i) {
            traffic.update(0.1);
            furthestX = Math.max(furthestX, traffic.pose(walker).x);
        }
        assert(furthestX > 2.25, furthestX);
        assert.equal(walker.edgeId, 'street');
        assert(walker.distance > 8);
        assert.equal(traffic.occupiedCrosswalks.size, 0);
    });

    it('actually overtakes a slower walker on the paved surface even when the route width is one metre', () => {
        const path = makeEdge('street', 'a', 'b', [0, 0, 0], [0, 0, 28], 'sidewalk', 1);
        const traffic = new SidewalkTraffic(input([path]), () => false, (x, z) =>
            Math.abs(x) < 1.3 && z >= 0 && z <= 28 ? 0 : undefined);
        const slow = traffic.spawn('street', 0.26, 'walk', 0.12);
        const quick = traffic.spawn('street', 0.20, 'walk', 0.89);
        for (let frame = 0; frame < 110; frame++) {
            traffic.update(0.1);
            for (const agent of [slow, quick]) assert(Math.abs(traffic.pose(agent).x) + agent.radius <= 1.3);
        }
        assert(quick.distance > slow.distance + 1, [slow.distance, quick.distance]);
        assert(quick.speed > slow.speed + 0.3);
    });

    it('spreads across the red-light approach and preserves clearance when letting people through', () => {
        let green = false;
        const traffic = new SidewalkTraffic(input([sidewalk, crossing, exit]), () => green);
        const first = traffic.spawn('street', 0.77, 'walk', 0.11);
        const second = traffic.spawn('street', 0.56, 'walk', 0.84);
        const third = traffic.spawn('street', 0.31, 'walk', 0.5);
        tick(traffic, 9);
        assert([first, second, third].every(agent => agent.edgeId === 'street'));
        assert.equal(traffic.occupiedCrosswalks.size, 0);
        const waiting = [first, second, third].map(agent => traffic.pose(agent));
        const grouped = waiting.some((p, i) => waiting.slice(i + 1).some(q =>
            Math.abs(p.z - q.z) < 0.65 && Math.abs(p.x - q.x) > 0.55));
        assert(grouped, JSON.stringify(waiting));
        green = true;
        tick(traffic, 15);
        assert([first, second, third].every(agent => agent.edgeId === 'exit'));
    });

    it('varies position and pace within the authored width and leaves traffic paused at zero delta', () => {
        const traffic = new SidewalkTraffic(input([sidewalk]), () => false);
        const walker = traffic.spawn('street', 0.15, 'walk', 0.15);
        const scooter = traffic.spawn('street', 0.35, 'scooter', 0.85);
        const a = traffic.pose(walker), b = traffic.pose(scooter);
        assert(a.x < 0 && b.x > 0);
        assert(Math.abs(a.x) + walker.radius <= sidewalk.widthMetres / 2);
        assert(Math.abs(b.x) + scooter.radius <= sidewalk.widthMetres / 2);
        traffic.update(0);
        assert.deepEqual(traffic.pose(scooter), b);
        tick(traffic, 1);
        assert(scooter.speed > walker.speed);
        assert(traffic.pose(scooter).z > b.z);
    });
});

describe('Pedestrian signals and vehicle conflicts', () => {
    it('checks the actual pedestrian lamp and keeps conflicting vehicles behind the stop line', () => {
        const vehicleApproach = { ...sidewalk, id: 'vehicleApproach', mode: 'vehicle', kind: 'lane' };
        const vehicleMovement = { ...crossing, id: 'vehicleMovement', mode: 'vehicle', kind: 'lane' };
        const junction = { id: 'j', movementEdgeIds: ['vehicleMovement', 'cross'], control: 'signals',
            conflicts: [['vehicleMovement', 'cross']] };
        const group = (id, edge) => ({ id, junctionId: 'j', headIds: [id], controlledEdgeIds: [edge] });
        const network = new RoadNetwork({
            edges: [vehicleApproach, vehicleMovement, crossing], controls: [],
            signalGroups: [group('cars', 'vehicleMovement'), group('people', 'cross')],
            signalHeads: [{ id: 'cars', kind: 'vehicle', lenses: [] }, { id: 'people', kind: 'pedestrian', lenses: [] }],
        });
        const controller = new JunctionController(junction, network, new Map());
        const vehicle = { edgeId: 'vehicleApproach', nextEdgeId: 'vehicleMovement',
            frontOverhangMetres: 0.5, rearOverhangMetres: 0.5, laneQueue: {}, totalDistanceMetres: 9,
            distanceAlongEdgeMetres: 9 };
        assert.equal(controller.canPedestrianEnter('cross'), false);
        const green = { allowEntry: true, lamps: { red: 'off', amber: 'off', green: 'on' } };
        assert.deepEqual(controller.getFeatures(vehicle, 1), []); // reserves the crossing for this vehicle
        controller.setSignalOverride(new Map([['people', green]]));
        assert.equal(controller.canPedestrianEnter('cross'), false);
        const rearClearsMovement = network.getEdgeLength('vehicleApproach') +
            network.getEdgeLength('vehicleMovement') + vehicle.rearOverhangMetres;
        vehicle.totalDistanceMetres = rearClearsMovement - 0.02;
        assert.equal(controller.canPedestrianEnter('cross'), false, 'the rear is still on the crossing');
        vehicle.totalDistanceMetres = rearClearsMovement + 0.06;
        assert.equal(controller.canPedestrianEnter('cross'), false, 'the rear still lacks pedestrian clearance');
        vehicle.totalDistanceMetres = rearClearsMovement + 0.17;
        controller.update(0);
        assert.equal(controller.canPedestrianEnter('cross'), true, 'a cleared vehicle must not consume the whole green');
        controller.releaseVehicle(vehicle);
        vehicle.totalDistanceMetres = 9;

        const activeCrossings = new Set(['cross']);
        controller.setOccupiedCrosswalks(activeCrossings);
        controller.setSignalOverride(new Map([['cars', green]]));
        assert.equal(controller.getFeatures(vehicle, 1)[0].maxSpeedMps, 0);
        activeCrossings.clear();
        assert.deepEqual(controller.getFeatures(vehicle, 1), []);
    });
});
