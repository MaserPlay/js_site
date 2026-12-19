// Anonymized regression for the tightly packed lower avenue at two observed moments (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const exportPath = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const inner = 'edge.avenue.pedestrian.inner.bottom';
const outer = 'edge.avenue.pedestrian.outer.bottom';
const south = [inner, outer];

// Positions and pedestrian phases only. No browser, user, or camera information.
const fixtures = [
    {
        end: 45.749,
        phases: [[0,[]],[12.8,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.inner.top","edge.avenue.pedestrian.outer.bottom","edge.avenue.pedestrian.outer.top"]],[13.1,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.inner.top","edge.avenue.pedestrian.outer.bottom","edge.avenue.pedestrian.outer.top","edge.y55.crosswalk.E.0","edge.y55.crosswalk.E.1","edge.y55.crosswalk.W.0","edge.y55.crosswalk.W.1"]],[20.699,["edge.y55.crosswalk.E.0","edge.y55.crosswalk.E.1","edge.y55.crosswalk.W.0","edge.y55.crosswalk.W.1"]],[24.299,[]],[40.649,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.outer.bottom"]],[42.849,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.outer.bottom","edge.y55.crosswalk.N.0","edge.y55.crosswalk.N.1","edge.y55.crosswalk.S.0","edge.y55.crosswalk.S.1"]]],
        actors: [
            ["walk","trip:walk.portal.south-riverbank.1:walk.portal.north-riverbank.1",1043.499,0,0.317,0.3,3.142,1.591,[0,-1.591],null],
            ["walk","trip:walk.portal.south-riverbank.2:walk.portal.north-riverbank.2",1007.866,0,0.29,0.3,3.142,1.255,[0,-1.255],null],
            ["walk","trip:walk.portal.west-district-north.1:walk.portal.west-district-south.2",103.237,0,0.263,0.3,0,0.919,[0,0.919],null],
            ["walk","edge.avenue.pedestrian.inner.west",5.351,-0.438,0.28,0.3,-0.099,1.132,[-0.112,1.127],null],
            ["walk","edge.avenue.pedestrian.outer.east",51.074,0.502,0.323,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",47.83,-2.069,0.296,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.528,-1.196,0.269,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.76,0.49,0.313,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.078,-0.778,0.329,0.3,1.571,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",2.209,0.072,0.276,0.3,0,1.078,[0,1.078],null],
            ["walk","edge.avenue.pedestrian.outer.east",51.776,0.424,0.319,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",47.246,0.173,0.292,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",45.691,-0.225,0.265,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.142,0.062,0.325,0.3,0.992,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",2.982,-0.38,0.272,0.3,-0.649,1.291,[-0.78,1.028],null],
            ["walk","edge.avenue.pedestrian.outer.east",50.693,-0.097,0.315,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",49.323,-0.246,0.288,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",14.149,-0.053,0.262,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.773,1.228,0.305,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",49.712,0.313,0.321,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.east",48.479,0.247,0.268,0.3,-3.056,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",50.028,-0.329,0.311,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.375,-0.76,0.328,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",10.183,0.258,0.301,0.3,-0.118,1.405,[-0.166,1.395],null],
            ["walk","edge.avenue.pedestrian.outer.east",50.369,0.551,0.274,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.777,-0.664,0.317,0.3,-0.643,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.689,-0.6,0.291,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",15.431,-0.041,0.281,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.064,0.611,0.324,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.96,-0.384,0.297,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.833,0.195,0.27,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.501,-1.86,0.314,0.3,0.637,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.east",49.154,0.078,0.26,0.3,-3.056,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",51.397,-0.143,0.303,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.094,1.445,0.32,0.3,1.009,0,[0,0],null],
            ["walk","trip:itinerary:through-two:walk.portal.east-street.2:target.03.goal:target.05.goal:walk.portal.east-street.1",47.579,0,0.293,0.3,-1.571,1.297,[-1.297,0],null],
            ["scooter","edge.avenue.pedestrian.inner.west",48.693,0.124,0.34,0.69,0.085,0,[0,0],null],
            ["scooter","edge.avenue.pedestrian.outer.east",49.209,-1.31,0.34,0.69,-0.003,0,[0,0],null],
        ],
    },
    {
        end: 23.7,
        phases: [[0,["edge.y55.crosswalk.E.0","edge.y55.crosswalk.E.1","edge.y55.crosswalk.W.0","edge.y55.crosswalk.W.1"]],[2.25,[]],[18.6,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.outer.bottom"]],[20.8,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.outer.bottom","edge.y55.crosswalk.N.0","edge.y55.crosswalk.N.1","edge.y55.crosswalk.S.0","edge.y55.crosswalk.S.1"]]],
        actors: [
            ["walk","trip:walk.portal.south-riverbank.1:walk.portal.north-riverbank.1",1078.581,0,0.317,0.3,3.142,1.591,[0,-1.591],null],
            ["walk","trip:walk.portal.south-riverbank.2:walk.portal.north-riverbank.2",1035.536,0,0.29,0.3,3.142,1.255,[0,-1.255],null],
            ["walk","trip:walk.portal.west-district-north.1:walk.portal.west-district-south.2",123.496,0,0.263,0.3,0,0.919,[0,0.919],null],
            ["walk","edge.avenue.pedestrian.inner.west",20.774,-0.185,0.28,0.3,0,0.9,[0,0.9],"edge.y55.crosswalk.W.1"],
            ["walk","edge.avenue.pedestrian.outer.east",51.074,0.502,0.323,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.026,-2.069,0.296,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.528,-1.196,0.269,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.76,0.49,0.313,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.245,-1.168,0.329,0.3,-0.978,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",20.014,-0.189,0.276,0.3,0,0.9,[0,0.9],"edge.y55.crosswalk.W.1"],
            ["walk","edge.avenue.pedestrian.outer.east",51.776,0.424,0.319,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",47.509,-0.334,0.292,0.3,-1.571,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",45.691,-0.225,0.265,0.3,0,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.167,0.14,0.325,0.3,1.571,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",19.254,-0.193,0.272,0.3,0,0.9,[0,0.9],"edge.y55.crosswalk.W.1"],
            ["walk","edge.avenue.pedestrian.outer.east",50.693,-0.097,0.315,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",49.358,-0.285,0.288,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",22.294,-0.203,0.262,0.3,0,0.9,[0,0.9],"edge.y55.crosswalk.W.1"],
            ["walk","edge.avenue.pedestrian.inner.west",46.773,1.228,0.305,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",49.712,0.313,0.321,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.top",7.26,0,0.268,0.3,-1.571,0.881,[-0.881,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",50.051,-0.407,0.311,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.375,-0.76,0.328,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",21.534,0.564,0.301,0.3,0,0.9,[0,0.9],"edge.y55.crosswalk.W.1"],
            ["walk","edge.avenue.pedestrian.outer.east",50.369,0.551,0.274,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.74,-0.625,0.317,0.3,-1.018,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.689,-0.6,0.291,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",25.73,-0.109,0.281,0.3,0,1.138,[0,1.138],"edge.y55.crosswalk.E.1"],
            ["walk","edge.avenue.pedestrian.inner.west",47.064,0.611,0.324,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",47.96,-0.384,0.297,0.3,0.085,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.923,0.195,0.27,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",48.649,-1.751,0.314,0.3,0.637,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.top",8.02,0,0.26,0.3,-1.571,0.881,[-0.881,0],null],
            ["walk","edge.avenue.pedestrian.outer.east",51.397,-0.143,0.303,0.3,-0.003,0,[0,0],null],
            ["walk","edge.avenue.pedestrian.inner.west",46.094,1.445,0.32,0.3,1.009,0,[0,0],null],
            ["walk","trip:itinerary:through-two:walk.portal.east-street.2:target.03.goal:target.05.goal:walk.portal.east-street.1",76.173,0,0.293,0.3,-1.571,1.297,[-1.297,0],null],
            ["scooter","edge.avenue.pedestrian.inner.west",48.693,0.124,0.34,0.69,0.085,0,[0,0],null],
            ["scooter","edge.avenue.pedestrian.outer.east",49.345,-1.209,0.34,0.69,-0.003,0,[0,0],null],
        ],
    },
];

function schedule(fixture, continuation) {
    return t => {
        if (t <= fixture.end) return new Set(fixture.phases.findLast(([at]) => at <= t + 1e-8)?.[1] ?? []);
        if (!continuation || t > 66) return new Set();
        const ids = [];
        if ((t - 4 + 28) % 28 < 7.9) ids.push(inner, outer, 'edge.avenue.pedestrian.inner.top', 'edge.avenue.pedestrian.outer.top');
        if ((t - 21.4 + 24) % 24 < 5) for (const side of ['E','W']) for (const dir of [0,1]) ids.push('edge.y55.crosswalk.'+side+'.'+dir);
        return new Set(ids);
    };
}

describe('Dense queues release the lower avenue crossing', function () {
    this.timeout(90000);
    let createTraffic;
    before(async function () {
        const files = ['city.meshopt.glb', 'north-gardens-v1/north-gardens.glb'].map(f => fs.readFileSync(exportPath + f));
        if (files.some(b => b.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/'))) this.skip();
        const json = name => JSON.parse(fs.readFileSync(exportPath + name + '.json'));
        const roads = json('road-network');
        const [{ StreetCrowd }, { readPortalTrips }, { readPortalVisits }, { readPedestrianItineraries },
            { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
            import(area + 'street-crowd.mjs'), import(area + 'pedestrian-corridors.mjs'),
            import(area + 'pedestrian-visit-trips.mjs'), import(area + 'pedestrian-itineraries.mjs'),
            import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
        ]);
        const globals = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
        let city;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
            const [gltf, park] = await Promise.all(files.map(b => loader.parseAsync(
                b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')));
            city = gltf.scene;
            city.add(park.scene);
        } finally {
            for (const [k,v] of Object.entries(globals)) {
                if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
            }
        }
        const tripData = json('pedestrian-visit-trips');
        createTraffic = mayCross => {
            const { traffic } = StreetCrowd.create(roads, city, mayCross);
            traffic.agents.splice(0);
            for (const {edge,crossings} of readPortalTrips(json('pedestrian-corridors'),roads)) traffic.addPortalTrip(edge,crossings);
            for (const {edge,crossings,haltAt} of readPortalVisits(tripData,roads)) traffic.addPortalTrip(edge,crossings,haltAt);
            for (const {edge,crossings,pauses} of readPedestrianItineraries(tripData,roads)) traffic.addPortalTrip(edge,crossings,pauses);
            return traffic;
        };
    });
    function replay({ end, signals, actors, include = () => true, step = .05 }) {
        let allowed = signals(0);
        const traffic = createTraffic(id => allowed.has(id));
        for (const [i, [kind,edgeId,distance,offset,radius,halfLength,yaw,speed,[vx,vz],crossingId]] of actors.entries()) {
            if (!include(i)) continue;
            const path = traffic.paths.get(edgeId);
            assert(path, 'captured path exists in authored graph: ' + edgeId);
            const v = kind === 'walk' ? Math.min(1, Math.max(0, (radius - .26) / .07))
                : edgeId.includes('west') ? .71 : .33;
            const agent = { id:i,kind,edgeId,distance,offset,radius,halfLength,yaw,speed,vx,vz,side:v*2-1,
                pace:kind === 'walk' ? .88+.88*v : 2.35+.6*v };
            if (crossingId) {
                const landing = traffic.zebraLandings.get(crossingId);
                agent.crossing = path.crossings.find(c => c.id === crossingId) ??
                    (landing && { id: crossingId, start: edgeId === crossingId ? 0 : path.length, end: path.length, landing });
            }
            if (!agent.crossing && distance < halfLength && path.edge.kind === 'sidewalk') {
                const previous = [...traffic.paths.values()].find(p => p.edge.kind === 'crosswalk' && p.edge.to === path.edge.from);
                const landing = previous && traffic.zebraLandings.get(previous.edge.id);
                if (landing) traffic.clearing.set(agent, { id: previous.edge.id, landing });
            }
            const stops = traffic.portalStops.get(edgeId);
            if (stops?.length) traffic.stops.set(agent, stops.filter(s=>s.at > distance + .02)
                .map(s=>({ at:s.at, remaining:s.seconds })));
            traffic.agents.push(agent);
        }
        const active = new Map(), admitted = [], clear = [];
        const stopped = new Map();
        const prior = new Map(traffic.agents.map(a => [a, { id:a.edgeId, s:a.distance, pose:traffic.pose(a) }]));
        for (let frame=1; frame <= Math.round(end / step); frame++) {
            const t=frame*step;
            allowed=signals(t);
            traffic.update(step);
            for (const a of traffic.agents) {
                const crossing = a.crossing?.id ?? a.edgeId;
                const current = south.includes(crossing) ? crossing : undefined;
                const previous = active.get(a);
                const prev = prior.get(a), path = traffic.paths.get(a.edgeId), position = traffic.pose(a);
                const next = traffic.outgoing.get(path.edge.to)?.[0];
                if (!current && prev.id === a.edgeId && south.includes(next?.edge.id) &&
                    path.length - a.distance < 5.7 && a.distance - prev.s < .26 * step) {
                    assert(Math.cos(a.yaw - next.pose(0).yaw) > .98, 'waiting bodies face the approaching crossing');
                }
                if (current && a.edgeId === current && prev.id !== current) {
                    assert(Math.hypot(position.x - prev.pose.x, position.z - prev.pose.z) < (a.pace + 1.25) * step + .028,
                        'the curb handover must not snap sideways');
                }
                prior.set(a, { id:a.edgeId, s:a.distance, pose:position });
                if (current && previous !== current) {
                    assert(allowed.has(current), 'no admission on red: ' + current);
                    admitted.push({ current, t, actor:a.id });
                }
                if (!current && previous) clear.push({ crossing:previous, actor:a.id, t });
                const zebra = traffic.paths.get(crossing);
                if (current && a.edgeId === crossing && a.distance > .9 && a.distance < zebra.length - .15) {
                    const wait = a.speed < .12 ? (stopped.get(a) ?? 0) + step : 0;
                    stopped.set(a, wait);
                    assert(wait <= .24, 'no sustained stop through the exit turn: ' + crossing + ' actor=' + a.id + ' t=' + t.toFixed(2));
                } else stopped.delete(a);
                active.set(a,current);
            }
        }
        return { admitted, clear };
    }

    const firstGreen = [12.8, 18.6];
    for (const [i, fixture] of fixtures.entries()) {
        for (const step of [.05, .1]) it('releases both sides and clears the captured surge: capture ' + (i + 1) + ' at dt=' + step, () => {
            const { admitted, clear } = replay({ end: fixture.end + 19, signals: schedule(fixture, false), actors: fixture.actors, step });
            const starts = admitted.filter(a => a.t < firstGreen[i] + (i ? 5 : 7.8) + .11);
            for (const dir of south) assert.ok(starts.some(a => a.current === dir), 'both directions use the first observed green: ' + dir);
            assert.ok(starts.length >= 5, 'the green releases a group, not a single lead');
            assert.equal(clear.length, admitted.length, 'already admitted actors finish even after the light changes');
        });
    }
    it('keeps releasing the latest packed queue over subsequent cycles at a finer step', () => {
        const f = fixtures[1];
        const { admitted, clear } = replay({ end: 91, signals: schedule(f, true), actors: f.actors, step: .025 });
        assert.ok(admitted.some(a => a.t > f.end), 'the queue continues to drain after the recorded green');
        assert.equal(clear.length, admitted.length);
    });
    it('keeps both groups off the road throughout red after replaying the packed start', () => {
        assert.equal(replay({ end: 12, signals: () => new Set(), actors: fixtures[1].actors }).admitted.length, 0);
    });
});
