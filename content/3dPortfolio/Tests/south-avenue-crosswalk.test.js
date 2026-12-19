// ChatGPT-assisted reproduction of the south avenue queues at 3x simulation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const exportPath = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const inner = 'edge.avenue.pedestrian.inner.bottom';
const outer = 'edge.avenue.pedestrian.outer.bottom';
const south = [inner, outer];

// Anonymized actors and signal changes from the recorded 23.6 simulation seconds.
// Rows: kind, path, distance, offset, radius, length, heading, speed, velocity.
const actors = [
    ["walk","trip:walk.portal.south-riverbank.1:walk.portal.north-riverbank.1",1133.591,0,0.317,0.3,3.142,1.591,[0,-1.591]],
    ["walk","edge.avenue.pedestrian.outer.west",2.931,0.23,0.29,0.3,2.467,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",49.41,-1.238,0.263,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.east",0.972,-0.214,0.28,0.3,2.875,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",50.673,-0.323,0.323,0.3,-0.003,0,[0,0]],
    ["walk","trip:walk.portal.south-riverbank.2:walk.portal.north-riverbank.2",149.21,0,0.296,0.3,3.142,1.334,[0,-1.334]],
    ["walk","trip:walk.portal.west-district-north.1:walk.portal.west-district-south.2",111.621,0,0.269,0.3,-0.644,0.998,[-0.599,0.799]],
    ["walk","edge.avenue.pedestrian.inner.west",46.559,1.379,0.313,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",51.027,0.249,0.286,0.3,-0.003,0,[0,0]],
    ["walk","visit.east-promenade",3.813,-0.536,0.329,0.3,-1.856,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",46.214,-0.575,0.302,0.3,1.073,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",47.88,-0.438,0.276,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",13.407,-1.134,0.292,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",39.691,-0.396,0.265,0.3,0.044,0.95,[0.042,0.949]],
    ["walk","edge.avenue.pedestrian.outer.east",14.337,0.385,0.325,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",47.348,-0.836,0.272,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.west",2.297,0.55,0.315,0.3,3.142,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",50.373,0.5,0.288,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",14.149,-0.053,0.262,0.3,0,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",46.909,0.251,0.305,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",49.339,0.187,0.278,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.west",2.351,-0.213,0.321,0.3,-2.137,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",47.662,0.215,0.268,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.west",1.3,0.047,0.311,0.3,-1.571,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",13.955,-0.72,0.284,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",46.354,0.683,0.328,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",47.369,0.791,0.301,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",48.791,-0.226,0.317,0.3,-0.453,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",45.315,0.283,0.291,0.3,0,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",51.68,0,0.307,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",12.676,-1.709,0.281,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",45.803,1.441,0.324,0.3,0,0,[0,0]],
    ["walk","edge.avenue.pedestrian.inner.west",46.749,-1.168,0.297,0.3,0.085,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",50.037,-0.039,0.27,0.3,-0.003,0,[0,0]],
    ["walk","edge.avenue.pedestrian.outer.east",14.48,-0.286,0.314,0.3,-0.003,0,[0,0]],
    ["walk","trip:itinerary:through-two:walk.portal.east-street.2:target.01.goal:target.park.south:walk.portal.east-street.1",113.685,0,0.287,0.3,-2.018,1.125,[-1.014,-0.487]],
    ["scooter","edge.avenue.pedestrian.inner.west",48.693,0.002,0.34,0.69,0.085,0,[0,0]],
    ["scooter","edge.avenue.pedestrian.outer.east",48.263,-2.01,0.34,0.69,0.042,0,[0,0]],
];
const recordedSignals = new Set([inner, outer, 'edge.avenue.pedestrian.inner.top', 'edge.avenue.pedestrian.outer.top']);
const eastWest = new Set(['E.0', 'E.1', 'W.0', 'W.1'].map(id => 'edge.y55.crosswalk.' + id));
const captured = t => t < 3.9 - 1e-8 ? recordedSignals : t < 21.4 - 1e-8 ? new Set() : eastWest;

// The capture ends at 23.6 s. Later cycles deliberately use a synthetic
// schedule, separate from the observed green window and logged results.
const scenario = (t, stagger = 0) => {
    if (t <= 23.6) return captured(t);
    const allowed = new Set();
    if ((t - 3.9 + 24) % 24 < 3.9 + stagger) for (const id of recordedSignals) allowed.add(id);
    if ((t - 21.4 + 24) % 24 < 5) for (const id of eastWest) allowed.add(id);
    return allowed;
};

describe('South avenue receiving queues', function () {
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
    function replay({ end, signals, include = () => true, step = .05 }) {
        let allowed = signals(0);
        const traffic = createTraffic(id => allowed.has(id));
        for (const [i, [kind,edgeId,distance,offset,radius,halfLength,yaw,speed,[vx,vz]]] of actors.entries()) {
            if (!include(i)) continue;
            const path = traffic.paths.get(edgeId);
            assert(path, 'captured path exists in authored graph: ' + edgeId);
            const v = kind === 'walk' ? Math.min(1, Math.max(0, (radius - .26) / .07))
                : edgeId.includes('west') ? .71 : .33;
            const agent = { id:i,kind,edgeId,distance,offset,radius,halfLength,yaw,speed,vx,vz,side:v*2-1,
                pace:kind === 'walk' ? .88+.88*v : 2.35+.6*v };
            const stops = traffic.portalStops.get(edgeId);
            if (stops?.length) traffic.stops.set(agent, stops.filter(s=>s.at > distance + .02)
                .map(s=>({ at:s.at, remaining:s.seconds })));
            traffic.agents.push(agent);
        }
        const active = new Map(), admitted = [], clear = [];
        const stopped = new Map();
        for (let frame=1; frame <= Math.round(end / step); frame++) {
            const t=frame*step;
            allowed=signals(t);
            traffic.update(step);
            for (const a of traffic.agents) {
                const crossing = a.crossing?.id ?? a.edgeId;
                const current = south.includes(crossing) ? crossing : undefined;
                const previous = active.get(a);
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
    it('replays the recorded green without waiting for the next cycle', function () {
        const { admitted, clear } = replay({ end:23.6, signals:captured });
        assert(admitted.some(a=>a.actor === 29 && a.current === outer && a.t < 3.9),
            'the recorded east queue leader must start on its first green');
        assert(clear.some(a=>a.actor === 29 && a.crossing === outer), 'the head fully clears');
    });
    for (const step of [1 / 60, 1 / 40, 1 / 30, .05, .1]) it('drains both directions in a multi-cycle continuation at dt=' + step, function () {
        const { admitted, clear } = replay({ end:65, step, signals:t=>scenario(t,4.1) });
        assert.equal(clear.length, admitted.length, 'all admitted actors finish before the end of the run');
        for (const [actor,crossing] of [[29,outer],[36,inner]]) {
            assert(admitted.some(a=>a.actor === actor && a.current === crossing));
            assert(clear.some(a=>a.actor === actor && a.crossing === crossing));
        }
    });
    it('lets both sides clear in a thinner, staggered queue at a different timestep', function () {
        const { clear } = replay({ end:65, step:.1, include:i=>![4,7,10,11,15,17,22,25].includes(i),
            signals:t=>scenario(t,4.1) });
        for (const dir of south) assert(clear.some(a=>a.crossing === dir), 'drains: ' + dir);
    });
    it('keeps the complete queue out when no green permits entry', function () {
        assert.equal(replay({ end:8, signals:()=>new Set() }).admitted.length,0);
    });
});
