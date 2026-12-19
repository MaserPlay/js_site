// Real route and movement coverage, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const exportPath = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const json = name => JSON.parse(fs.readFileSync(exportPath + name + '.json', 'utf8'));
const roads = json('road-network');
const pack = json('pedestrian-visit-trips');
const endpoint = (segments, refs, first) => first ? segments[refs[0]].points[0] : segments[refs.at(-1)].points.at(-1);

describe('Audited city pedestrian itineraries', function () {
    this.timeout(15000);
    let SidewalkTraffic, RoadNetwork, JunctionController, choosePedestrianItinerary, readPedestrianItineraries;
    before(async () => {
        ({ SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs'));
        ({ RoadNetwork } = await import(area + 'road_network.mjs'));
        ({ JunctionController } = await import(area + 'road_controllers.mjs'));
        ({ choosePedestrianItinerary, readPedestrianItineraries } = await import(area + 'pedestrian-itineraries.mjs'));
    });

    it('uses only surveyed portals and interiors, with a choice of four kinds of trip', () => {
        const routes = readPedestrianItineraries(pack, roads);
        const portals = new Map(), interiors = new Map();
        for (const { entrance, exit, target, inbound, onward } of pack.visits) {
            portals.set(entrance, endpoint(pack.segments, inbound, true));
            portals.set(exit, endpoint(pack.segments, onward, false));
            if (/target\.0[12357]\.goal/.test(target)) interiors.set(target, endpoint(pack.segments, inbound, false));
        }
        const terminal = id => portals.get(id) ?? interiors.get(id);
        const traffic = new SidewalkTraffic(roads, () => true);
        assert.equal(new Set(routes.map(r => r.kind)).size, 4);
        assert(routes.some(r => r.pauses.length === 2 && r.waypoints.includes('target.park.bench')));
        for (const route of routes) {
            assert.deepEqual(route.edge.points[0], terminal(route.edge.from), route.edge.id);
            assert.deepEqual(route.edge.points.at(-1), terminal(route.edge.to), route.edge.id);
            assert(!route.waypoints.some(p => /^target\.0[468]\./.test(p)), route.edge.id);
            if (route.kind === 'building-loop') assert.equal(route.edge.from, route.edge.to);
            if (route.kind === 'through-two') assert.notEqual(route.edge.from, route.edge.to);
            assert(traffic.addPortalTrip(route.edge, route.crossings, route.pauses), route.edge.id);
            assert.equal(traffic.spawn(route.edge.id, 0, 'scooter', 0.7), undefined);
        }
        assert.equal(choosePedestrianItinerary(routes, () => 0).kind, 'building-loop');
        assert.equal(choosePedestrianItinerary(routes, () => 0.999).kind, 'edge-to-building');
        assert.deepEqual(readPedestrianItineraries(pack, { ...roads, citySha256: 'wrong' }), []);
    });

    it('advances from a wide-to-centerline pavement sample before a green zebra', () => {
        const route = readPedestrianItineraries(pack, roads).find(r =>
            r.kind === 'building-loop' && r.edge.from === 'target.02.goal' && r.waypoints[1] === 'target.03.goal');
        assert(route);
        const zebra = route.crossings[0].id;
        const traffic = new SidewalkTraffic(roads, id => id === zebra);
        assert(traffic.addPortalTrip(route.edge, route.crossings, route.pauses));
        const footpath = traffic.paths.get(route.edge.id);
        // Same narrowing rows and lateral offset as the ArcadeGames→Lava jam,
        // without loading the complete city GLB into this unit test.
        footpath.widthAt = row => row < 147 ? [-1.44, 1.44] : [0, 0];
        const start = 71.992;
        const agent = traffic.spawn(route.edge.id, start / footpath.length, 'walk', 0.19);
        assert(agent);
        agent.offset = footpath.bounds(start, agent.radius)[0];
        const after = footpath.bounds(start + .04, agent.radius)[0];
        assert(after - agent.offset < .078, 'four centimetres forward must not require a discontinuous sidestep');
        let crossed = false;
        for (let i = 0; i < 220; ++i) {
            traffic.update(.1);
            if (agent.crossing?.id === zebra) crossed = true;
        }
        assert(crossed);
        assert(agent.distance > footpath.crossings[0].end + agent.halfLength);
    });

    it('walks an outing home and a two-stop exit without teleporting or entering on red', () => {
        const routes = readPedestrianItineraries(pack, roads);
        const examples = [
            routes.find(r => r.kind === 'building-loop' && r.pauses.length === 2 &&
                r.waypoints.some(p => p.startsWith('target.park.'))),
            routes.find(r => r.kind === 'through-two' && r.crossings.length > 0),
        ];
        for (const route of examples) {
            assert(route);
            const roadModel = new RoadNetwork({ ...roads, signalHeads: roads.signalHeads.map(h => ({ ...h, lenses: [] })) });
            const controllers = roads.junctions.filter(j => j.id.startsWith('junction.avenue.'))
                .map(j => new JunctionController(j, roadModel, new Map()));
            const green = id => controllers.some(c => c.canPedestrianEnter(id));
            const traffic = new SidewalkTraffic(roads, green);
            for (const c of controllers) c.setOccupiedCrosswalks(traffic.occupiedCrosswalks);
            assert(traffic.addPortalTrip(route.edge, route.crossings, route.pauses));
            const agent = traffic.spawn(route.edge.id, 0, 'walk', 0.73);
            assert(agent);
            const xyz = ({ x, y, z }) => [x, y, z];
            const gap = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
            let metres = 0, stopCursor = 0;
            const stops = [];
            for (const [i, point] of route.edge.points.entries()) {
                if (i) metres += gap(route.edge.points[i - 1], point);
                if (Math.abs(metres - (route.pauses[stopCursor]?.at ?? Infinity)) < 1e-6) {
                    stops.push({ point, time: 0 });
                    stopCursor++;
                }
            }
            assert.equal(stops.length, 2);
            let previous = xyz(traffic.pose(agent)), crossing;
            const entered = [], dt = .12;
            for (let frame = 0; frame < 11000 && !traffic.finishedPortalTrip(agent); frame++) {
                for (const c of controllers) c.update(dt);
                traffic.update(dt);
                const next = xyz(traffic.pose(agent));
                assert(gap(previous, next) < agent.pace * dt + .014, route.edge.id);
                if (agent.crossing?.id && agent.crossing.id !== crossing) {
                    assert(green(agent.crossing.id));
                    assert(traffic.occupiedCrosswalks.has(agent.crossing.id));
                    entered.push(agent.crossing.id);
                }
                crossing = agent.crossing?.id;
                if (agent.speed === 0) for (const stop of stops) if (gap(stop.point, next) < .02) stop.time += dt;
                previous = next;
            }
            assert(traffic.finishedPortalTrip(agent), route.edge.id);
            assert.deepEqual(entered, route.crossings.map(c => c.id));
            assert(gap(previous, route.edge.points.at(-1)) < .01);
            for (const [i, stop] of stops.entries()) assert(stop.time >= route.pauses[i].seconds - .02, route.edge.id);
        }
    });
});
