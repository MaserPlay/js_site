// Finite Blender visits exercise the real road network (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');

const dir = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const read = name => JSON.parse(fs.readFileSync(dir + name + '.json', 'utf8'));
const roads = read('road-network');
const pack = read('pedestrian-visit-trips');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';

describe('Blender pedestrian visits', function () {
    this.timeout(15000);
    let SidewalkTraffic, readPortalVisits, RoadNetwork, JunctionController;
    before(async () => {
        ({ SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs'));
        ({ readPortalVisits } = await import(area + 'pedestrian-visit-trips.mjs'));
        ({ RoadNetwork } = await import(area + 'road_network.mjs'));
        ({ JunctionController } = await import(area + 'road_controllers.mjs'));
    });

    it('reads the matching pack and rejects a fabricated portal, broken leg or wrong city', () => {
        const routes = readPortalVisits(pack, roads);
        assert.equal(routes.length, 34);
        assert.equal(new Set(routes.map(r => r.target)).size, 17);
        assert.equal(new Set(routes.map(r => r.edge.from)).size, 2);
        assert(routes.every(r => r.edge.from !== r.edge.to));
        assert(routes.some(r => r.initialFraction !== undefined));
        assert.deepEqual(readPortalVisits(pack, {...roads, citySha256: 'wrong'}), []);
        const [first, ...rest] = pack.visits;
        assert.deepEqual(readPortalVisits({...pack, visits: [{...first, exit: first.entrance}, ...rest]}, roads), []);
        assert.deepEqual(readPortalVisits({...pack, visits: [{...first, inbound: [999999, ...first.inbound]}, ...rest]}, roads), []);
        const route = routes[0];
        const traffic = new SidewalkTraffic(roads, () => true);
        assert.equal(traffic.addPortalTrip(route.edge, [{...route.crossings[0], id: 'not-a-zebra'}], route.haltAt), false);
        assert(traffic.addPortalTrip(route.edge, route.crossings, route.haltAt));
        assert.equal(traffic.spawn(route.edge.id, 0, 'scooter', 0.5), undefined);
    });

    it('completes every real directed walk, stops at the destination, and uses the city signals', () => {
        const dt = 0.12;
        const xyz = p => [p.x, p.y, p.z];
        for (const trip of readPortalVisits(pack, roads)) {
            const model = new RoadNetwork({ ...roads, signalHeads: roads.signalHeads.map(head => ({ ...head, lenses: [] })) });
            const controllers = roads.junctions.filter(j => j.id.startsWith('junction.avenue.'))
                .map(j => new JunctionController(j, model, new Map()));
            const green = id => controllers.some(controller => controller.canPedestrianEnter(id));
            const traffic = new SidewalkTraffic(roads, green);
            for (const c of controllers) c.setOccupiedCrosswalks(traffic.occupiedCrosswalks);
            assert(traffic.addPortalTrip(trip.edge, trip.crossings, trip.haltAt), trip.edge.id);
            const actor = traffic.spawn(trip.edge.id, 0, 'walk', 0.73);
            assert(actor);
            assert.deepEqual(xyz(traffic.pose(actor)), trip.edge.points[0]);
            const crossingsEntered = [];
            let metres = 0;
            const target = trip.edge.points.find((p, i, points) => {
                if (i) metres += Math.hypot(...p.map((v, j) => v - points[i - 1][j]));
                return Math.abs(metres - trip.haltAt) < 1e-6;
            });
            let last, stopped = 0, previous = xyz(traffic.pose(actor));
            for (let tick = 0; tick < 8000 && !traffic.finishedPortalTrip(actor); tick++) {
                for (const c of controllers) c.update(dt);
                traffic.update(dt);
                const pose = xyz(traffic.pose(actor)), next = actor.crossing?.id;
                assert(Math.hypot(...pose.map((v, i) => v - previous[i])) < actor.pace * dt + 0.014,
                    'a route seam must not teleport the actor');
                if (next && next !== last) {
                    assert(green(next), 'never enter on red');
                    assert(traffic.occupiedCrosswalks.has(next), 'vehicle controller can see the occupied zebras');
                    crossingsEntered.push(next);
                }
                if (actor.speed === 0 && Math.hypot(...pose.map((v, i) => v - target[i])) < 0.02) stopped += dt;
                previous = pose;
                last = next;
            }
            assert(traffic.finishedPortalTrip(actor), trip.edge.id + ' at distance ' + actor.distance);
            assert(stopped >= 1.0 && stopped <= 1.5, 'the actor pauses once at the actual destination');
            assert.deepEqual(crossingsEntered, trip.crossings.map(({ id }) => id));
            assert.deepEqual(previous.map(x => +x.toFixed(6)), trip.edge.points.at(-1).map(x => +x.toFixed(6)));
            assert.equal(traffic.occupiedCrosswalks.size, 0);
        }
    });

    it('waits before a real Y55 zebra and keeps moving if the light turns red on it', () => {
        const trip = readPortalVisits(pack, roads).find(route => route.crossings.length === 1);
        const span = trip.crossings[0];
        let green = false;
        const traffic = new SidewalkTraffic(roads, id => id === span.id && green);
        assert(traffic.addPortalTrip(trip.edge, trip.crossings, trip.haltAt));
        const length = trip.edge.points.slice(1).reduce((s, p, i) =>
            s + Math.hypot(...p.map((v, dim) => v - trip.edge.points[i][dim])), 0);
        const actor = traffic.spawn(trip.edge.id, (span.start - 4) / length, 'walk', 0.73);
        for (let i = 0; i < 160; i++) traffic.update(0.06);
        assert.equal(actor.crossing, undefined);
        assert(span.start - actor.distance > actor.halfLength);
        assert(span.start - actor.distance < actor.halfLength + 0.21);
        assert.equal(actor.speed, 0);
        green = true;
        for (let i = 0; i < 25; i++) traffic.update(0.06);
        assert(actor.distance > span.start && actor.distance < span.end);
        assert(traffic.occupiedCrosswalks.has(span.id));
        green = false;
        for (let i = 0; i < 150; i++) traffic.update(0.06);
        assert(actor.distance > span.end + actor.halfLength);
        assert(!traffic.occupiedCrosswalks.has(span.id));
    });

    it('loads visits with the crowd and starts visitors only at audited ends', async () => {
        const { StreetCrowd } = await import(area + 'street-crowd.mjs');
        const T = await import('three');
        const crowd = StreetCrowd.create(roads, new T.Group(), () => false);
        const originalFetch = globalThis.fetch;
        const urls = [];
        try {
            globalThis.fetch = async url => {
                urls.push(url);
                if (url.endsWith('/pedestrian-visit-trips.json')) return Response.json(pack);
                if (url.endsWith('/pedestrian-corridors.json')) return Response.json(read('pedestrian-corridors'));
                return Response.json({ models: [] });
            };
            await crowd.loadPedestrians('https://route-check.invalid');
            assert(urls.some(url => url.endsWith('/pedestrian-visit-trips.json')));
            assert.equal(crowd.portalVisits.length, 34);
            assert.equal(crowd.portalTrips.length, 6);
            crowd.prototypes.push({
                model: { meshNodeId: 'test', forwardAxis: '+Z', animations: {} },
                source: new T.Group(), walk: new T.AnimationClip('Walk', 1, []),
                idle: new T.AnimationClip('Idle', 1, []),
            });
            for (let i = 0; i < 5; i++) crowd.setPopulation(6);
            const first = crowd.views.filter(view => view.agent.edgeId.startsWith('trip:itinerary:building-loop:'));
            assert.equal(first.length, 1);
            assert.equal(first[0].agent.distance, 0, 'first visitor actually emerges from a nearby surveyed interior');
            assert.equal(first[0].agent.edgeId, 'trip:itinerary:building-loop:target.01.goal:target.02.goal:target.01.goal',
                'use the short AppAi–Arcade Games outing before sending someone across the busiest zebra');
            crowd.setPopulation(0);
            for (let i = 0; i < 5; i++) crowd.setPopulation(6);
            const next = crowd.views.filter(view => view.agent.edgeId.startsWith('trip:itinerary:'));
            assert.equal(next.length, 1);
            assert.equal(next[0].agent.distance, 0);
            assert.equal(crowd.views.length, 6);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });
});
