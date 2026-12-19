// Directed, real portal routes and runtime lifecycle checks (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const out = process.env.CITY_CORRIDOR_TEST_OUT || '.city-tests';
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles';
const read = file => JSON.parse(fs.readFileSync(pack + '/' + file, 'utf8'));
const roads = read('road-network.json');
const asset = read('pedestrian-corridors.json');

describe('Audited portal corridors', function () {
    this.timeout(15000);
    let SidewalkTraffic, StreetCrowd, readPortalTrips, randomPortalTrip, three;
    before(async () => {
        const path = '../../../node_modules/' + out + '/content/3dPortfolio/Public/';
        ({ SidewalkTraffic } = await import(path + 'sidewalk-traffic.mjs'));
        ({ StreetCrowd } = await import(path + 'street-crowd.mjs'));
        ({ readPortalTrips, randomPortalTrip } = await import(path + 'pedestrian-corridors.mjs'));
        three = await import('three');
    });

    it('only uses reachable, reciprocal portals and excludes the unrelated east endpoints', () => {
        assert.equal(asset.citySha256, roads.citySha256);
        const trips = readPortalTrips(asset, roads);
        assert.equal(trips.length, 6);
        assert.equal(new Set(trips.map(trip => trip.corridor)).size, 3);
        assert(!trips.some(trip => trip.edge.from.includes('east-street') || trip.edge.to.includes('east-street')));
        const occupied = new Set();
        for (let i = 0; i !== 3; i++) {
            const trip = randomPortalTrip(trips, occupied, () => 0.9);
            assert(!occupied.has(trip.corridor));
            occupied.add(trip.corridor);
        }
        assert.equal(randomPortalTrip(trips, occupied), undefined);
        assert.deepEqual(readPortalTrips(asset, {...roads, exportId: 'different-city'}), []);
        assert.deepEqual(readPortalTrips({...asset, corridors: [{...asset.corridors[0], reverse: [[0, 0, 0],[1, 0, 0]]}]}, roads), []);
        assert.deepEqual(readPortalTrips({...asset, citySha256: 'different-geometry'}, roads), []);
    });

    it('walks each real route in both directions without teleporting or needing an unverified zebra', () => {
        for (const { edge } of readPortalTrips(asset, roads)) {
            const traffic = new SidewalkTraffic(roads, () => { assert.fail('Portal-only sidewalk entered a zebra'); });
            assert(traffic.addPortalTrip(edge));
            const agent = traffic.spawn(edge.id, 0, 'walk', 0.72);
            const first = traffic.pose(agent);
            assert.deepEqual([first.x, first.y, first.z], edge.points[0]);
            let maximum = 0;
            let previous = first;
            for (let i = 0; i < 14500 && !traffic.finishedPortalTrip(agent); i++) {
                traffic.update(0.12);
                const pose = traffic.pose(agent);
                maximum = Math.max(maximum, Math.hypot(pose.x - previous.x, pose.y - previous.y, pose.z - previous.z));
                assert.equal(agent.offset, 0);
                previous = pose;
            }
            assert(traffic.finishedPortalTrip(agent), edge.id);
            assert(maximum <= agent.pace * 0.12 + 0.001, 'No position jump at a surveyed path seam');
            assert.deepEqual([previous.x, previous.y, previous.z].map(x => +x.toFixed(5)),
                edge.points.at(-1).map(x => +x.toFixed(5)));
        }
    });

    it('runs three corridors with 36 active pedestrians on the real road network and renews at an entrance', () => {
        let clock = 0;
        const crowd = StreetCrowd.create(roads, new three.Group(), () => clock % 40 < 20);
        const trips = readPortalTrips(asset, roads);
        crowd.portalTrips = trips.filter(({edge}) => crowd.traffic.addPortalTrip(edge));
        crowd.prototypes.push({ model: { meshNodeId: 'test', forwardAxis: '+Z', animations: {} },
            source: new three.Group(), walk: new three.AnimationClip('walk', 1, []),
            idle: new three.AnimationClip('idle', 1, []) });
        const camera = new three.PerspectiveCamera();
        const completed = new Set();
        const observed = new Set();
        let cityInitialProgress = 0;
        const longWest = 'west-district';
        // At T=250 all long river routes still have their initial walker, but the
        // west-district route has completed and a replacement has started at its real portal.
        for (let i = 0; i < 2100; i++) {
            const before = new Set(crowd.views.map(view => view.agent));
            for (const agent of before) {
                if (crowd.traffic.finishedPortalTrip(agent)) completed.add(agent);
            }
            crowd.setPopulation(36);
            const visitors = crowd.views.filter(view => view.tripCorridor);
            assert.equal(new Set(visitors.map(view => view.tripCorridor)).size, visitors.length);
            for (const { agent, tripCorridor } of visitors) {
                if (before.has(agent)) continue;
                if (tripCorridor.includes(longWest)) observed.add(agent);
                const { x, y, z } = crowd.traffic.pose(agent);
                const trip = trips.find(trip => trip.edge.id === agent.edgeId);
                if (i < 3 && trip.initialFraction !== undefined) {
                    assert(Math.abs(z + 65) < 8 && x < -40 && x > -100);
                    assert(agent.distance > 0 && y > 0);
                } else {
                    assert.deepEqual([x, y, z], trip.edge.points[0]);
                }
            }
            crowd.update(0.12, camera, 1);
            clock += 0.12;
            if (i === 400) {
                assert.equal(crowd.views.length, 36);
                assert.equal(visitors.length, 3);
                cityInitialProgress = crowd.views.filter(view => !view.tripCorridor && view.agent.speed > 0.2).length;
            }
        }
        assert(cityInitialProgress > 6, 'The same simulation keeps the central crowd moving');
        assert.equal(crowd.views.length, 36);
        assert(completed.size > 0);
        assert(observed.size > 1, 'An actual completed west trip was replaced at a portal');
        crowd.setPopulation(1);
        assert.equal(crowd.views.length, 1);
        assert.equal(crowd.views[0].tripCorridor, undefined);
        crowd.setPopulation(36);
        for (const { agent, tripCorridor } of crowd.views.slice(1)) {
            if (tripCorridor) assert.equal(agent.distance, 0, 'Slider cannot re-seed the middle of a corridor');
        }
    });
});

