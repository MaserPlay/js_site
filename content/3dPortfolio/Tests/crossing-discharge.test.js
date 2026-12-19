// Exercise the two conflicting flows, not just the signal colour (ChatGPT-assisted).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const target = 'edge.y55.crosswalk.E.1';
const json = name => JSON.parse(fs.readFileSync(pack+name+'.json','utf8'));
// Anonymized actor positions and pedestrian indications from one on-road queue.
const capture = [
    ["walk","trip:walk.portal.north-riverbank.1:walk.portal.south-riverbank.1",1457.192,0,0.317,0.3,0,1.591,[0,1.591],null],
    ["walk","trip:walk.portal.south-riverbank.2:walk.portal.north-riverbank.2",1317.86,0,0.29,0.3,3.142,1.255,[0,-1.255],null],
    ["walk","edge.avenue.pedestrian.inner.east",45.682,-1.185,0.28,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",24.049,0.535,0.323,0.3,0,0,[0,0],"edge.y55.crosswalk.E.1"],
    ["walk","edge.avenue.pedestrian.outer.west",50.306,-0.265,0.296,0.3,3.139,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",45.93,0.078,0.269,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",45.901,1.452,0.313,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",1.126,-0.12,0.286,0.3,0,0.025,[-0.025,0],null],
    ["walk","visit.exposition-garden",4.403,0.536,0.329,0.3,-3.131,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",46.604,1.356,0.302,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",45.133,0.656,0.276,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",22.529,0.546,0.319,0.3,0,0,[0,0],"edge.y55.crosswalk.E.1"],
    ["walk","edge.avenue.pedestrian.outer.west",49.049,0.173,0.292,0.3,3.139,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",46.54,-0.374,0.265,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",23.289,0.54,0.325,0.3,0,0,[0,0],"edge.y55.crosswalk.E.1"],
    ["walk","edge.avenue.pedestrian.inner.east",47.221,0.136,0.299,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",44.575,-1.193,0.272,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",2.611,0.461,0.315,0.3,-0.675,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.west",51.012,-0.251,0.288,0.3,3.139,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",45.062,-0.469,0.262,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",47.847,-0.434,0.305,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.west",50.038,0.587,0.278,0.3,3.139,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",1.909,0.544,0.321,0.3,0,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",47.281,-0.889,0.268,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",2.413,-0.196,0.311,0.3,1.041,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.west",0.964,-0.183,0.328,0.3,-0.238,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",46.646,-1.164,0.301,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.west",49.361,-1.263,0.274,0.3,3.139,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.west",51.666,0,0.317,0.3,3.139,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",46.571,0.709,0.291,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.east",21.769,-0.184,0.281,0.3,0,0,[0,0],"edge.y55.crosswalk.E.1"],
    ["walk","edge.avenue.pedestrian.inner.east",47.279,0.835,0.324,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.inner.east",47.85,0.439,0.297,0.3,-3.056,0,[0,0],null],
    ["walk","edge.avenue.pedestrian.outer.west",50.656,0.286,0.27,0.3,3.139,0,[0,0],null],
    ["walk","trip:itinerary:building-loop:target.02.goal:target.park.bench:target.02.goal",43.949,0.071,0.314,0.3,-2.995,0,[0,0],null],
    ["walk","trip:walk.portal.west-district-north.1:walk.portal.west-district-south.2",128.935,0,0.287,0.3,0,1.217,[0,1.217],null],
    ["scooter","edge.avenue.pedestrian.inner.east",48.693,0.002,0.34,0.69,-3.056,0,[0,0],null],
    ["scooter","edge.avenue.pedestrian.outer.west",48.261,-2.011,0.34,0.69,3.139,0,[0,0],null],
];
const phases = [[0,["edge.y55.crosswalk.E.0","edge.y55.crosswalk.E.1","edge.y55.crosswalk.W.0","edge.y55.crosswalk.W.1"]],[7.716,[]],[8.366,["edge.avenue.pedestrian.inner.bottom","edge.avenue.pedestrian.inner.top","edge.avenue.pedestrian.outer.bottom","edge.avenue.pedestrian.outer.top"]],[16.066,[]]];

describe('Keep the whole marked crossing clear', function () {
    this.timeout(90000);
    let city, roads, assets, RoadNetwork, JunctionController, StreetCrowd, readPortalTrips, readPortalVisits, readPedestrianItineraries;
    before(async function () {
        roads = json('road-network');
        assets = json('pedestrian-visit-trips');
        const names = ['city.meshopt.glb', 'north-gardens-v1/north-gardens.glb'];
        const files = names.map(name => fs.readFileSync(pack + name));
        if (files.some(b => b.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/'))) this.skip();
        const [crowd, network, signals, corridors, visits, itineraries, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
            import(area + 'street-crowd.mjs'), import(area + 'road_network.mjs'), import(area + 'road_controllers.mjs'),
            import(area + 'pedestrian-corridors.mjs'), import(area + 'pedestrian-visit-trips.mjs'),
            import(area + 'pedestrian-itineraries.mjs'), import('three/addons/loaders/GLTFLoader.js'),
            import('three/addons/libs/meshopt_decoder.module.js'),
        ]);
        ({ StreetCrowd } = crowd);
        ({ RoadNetwork } = network);
        ({ JunctionController } = signals);
        ({ readPortalTrips } = corridors);
        ({ readPortalVisits } = visits);
        ({ readPedestrianItineraries } = itineraries);
        const globals = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
            const [base, park] = await Promise.all(files.map(b => loader.parseAsync(
                b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')));
            city = base.scene;
            city.add(park.scene);
        } finally {
            for (const [k,v] of Object.entries(globals)) {
                if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
            }
        }
    });

    const crossingOf = (traffic, a) => a.crossing?.id ??
        (traffic.paths.get(a.edgeId).edge.kind === 'crosswalk' ? a.edgeId : undefined);

    function setup(canEnter, withSpawn) {
        const crowd = StreetCrowd.create(roads, city, canEnter), traffic = crowd.traffic;
        if (!withSpawn) traffic.agents.splice(0);
        crowd.portalTrips = readPortalTrips(json('pedestrian-corridors'),roads)
            .filter(({edge,crossings}) => traffic.addPortalTrip(edge, withSpawn ? undefined : crossings));
        crowd.portalVisits = readPortalVisits(assets,roads).filter(({edge,crossings,haltAt}) => traffic.addPortalTrip(edge,crossings,haltAt));
        crowd.itineraries = readPedestrianItineraries(assets,roads).filter(({edge,crossings,pauses}) => traffic.addPortalTrip(edge,crossings,pauses));
        // Keep the actual deterministic population and route selection; no
        // skeleton allocation or rendering is needed to exercise the traffic.
        if (withSpawn) {
            crowd.prototypes.push({});
            crowd.createView = function (agent, _prototype, _variation, tripCorridor) { this.views.push({ agent, tripCorridor }); };
            crowd.removeView = function (i) { this.traffic.remove(this.views[i].agent); this.views.splice(i,1); };
        }
        return crowd;
    }

    for (const dt of [1 / 30, .05, .1]) it('clears the four accumulated walkers and yields the side route, step=' + dt, () => {
        let green = new Set();
        const { traffic } = setup(id => green.has(id), false);
        const originallyOn = new Set();
        for (const [kind,edgeId,distance,offset,radius,halfLength,yaw,speed,[vx,vz],crossingId] of capture) {
            const p = traffic.paths.get(edgeId);
            assert.ok(p, 'captured path is still supported');
            const v = kind === 'walk' ? Math.min(1,Math.max(0,(radius-.26)/.07)) : edgeId.includes('west') ? .71 : .33;
            const a = {kind,edgeId,distance,offset,radius,halfLength,yaw,speed,vx,vz,side:v*2-1,
                pace:kind==='walk' ? .88+.88*v : 2.35+.6*v};
            if (crossingId) {
                const landing = traffic.zebraLandings.get(crossingId);
                a.crossing = p.crossings.find(c => c.id === crossingId) ??
                    (landing && {id:crossingId,start:edgeId===crossingId ? 0 : p.length,end:p.length,landing});
            }
            if (a.crossing?.id === target) originallyOn.add(a);
            if (!a.crossing && distance < halfLength && p.edge.kind === 'sidewalk') {
                const from = [...traffic.paths.values()].find(n => n.edge.kind==='crosswalk' && n.edge.to===p.edge.from);
                const land = from && traffic.zebraLandings.get(from.edge.id);
                if (land) traffic.clearing.set(a,{id:from.edge.id,landing:land});
            }
            const stops = traffic.portalStops.get(edgeId);
            if (stops?.length) traffic.stops.set(a,stops.filter(x=>x.at>distance+.02).map(x=>({at:x.at,remaining:x.seconds})));
            traffic.agents.push(a);
        }
        assert.equal(originallyOn.size,4);
        const previous = new Map(traffic.agents.map(a => [a,crossingOf(traffic,a)]));
        const previousPoses = new Map(traffic.agents.map(a => [a,traffic.pose(a)]));
        const finished = new Set();
        for(let t=dt;t<20.61;t+=dt){
            green = new Set(phases.findLast(([time])=>time<=t+1e-8)?.[1]??[]);
            traffic.update(dt);
            for (const a of traffic.agents) {
                const id=crossingOf(traffic,a), last=previous.get(a), pose=traffic.pose(a), formerPose=previousPoses.get(a);
                if(id && id!==last) assert(green.has(id),'no new admission on red');
                if (originallyOn.has(a) && id!==target && t<10) finished.add(a);
                if (originallyOn.has(a) && last===target) {
                    assert(Math.hypot(pose.x-formerPose.x,pose.z-formerPose.z)<.04+(a.pace+1.3)*dt,
                        'give way with ordinary steps instead of teleporting the affected walkers');
                }
                previous.set(a,id); previousPoses.set(a,pose);
            }
        }
        assert.equal(finished.size,4,'everyone already in this zebra must get out in the captured window');
    });

    const seeds = [[7,36,[.05,.05,.10,.0333,.0538,.05,.10]], [11,36,[.1]], [17,24,[.05]]];
    for (const [initial,count,steps] of seeds) it('drains the live neighbourhood with density '+count+' and seed '+initial, () => {
        const network = new RoadNetwork({...roads,signalHeads:roads.signalHeads.map(h=>({...h,lenses:[]}))});
        const signals = roads.junctions.filter(j=>j.id.startsWith('junction.avenue.')).map(j=>new JunctionController(j,network,new Map()));
        let accepting=true;
        const allow=id=>accepting&&signals.some(c=>c.canPedestrianEnter(id));
        const crowd=setup(allow,true), traffic=crowd.traffic;
        for (const c of signals) c.setOccupiedCrosswalks(traffic.occupiedCrosswalks,traffic.waitingCrosswalks);
        const random=Math.random;
        let seed=initial,entered=0,finished=0;
        const current=new Map(),still=new WeakMap();
        try {
            Math.random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
            for(let t=0,frame=0;t<281;frame++){
                const dt=steps[frame%steps.length]; t+=dt; accepting=t<260;
                if(frame%4===0) crowd.setPopulation(count);
                for(const c of signals)c.update(dt);
                traffic.update(dt);
                for(const a of traffic.agents){
                    const id=crossingOf(traffic,a), last=current.get(a);
                    if(id&&id!==last){assert(allow(id),'new passage on an allowed green only');entered++;}
                    if(last&&id!==last)finished++;
                    current.set(a,id);
                    const p=traffic.paths.get(a.edgeId);
                    const inside=!!id&&(p.edge.kind==='crosswalk' ?
                        a.distance>.45&&a.distance<p.length-.16 :
                        !!a.crossing&&a.distance>a.crossing.start+.30&&a.distance<a.crossing.end-.14);
                    const delay=inside&&a.speed<.13?(still.get(a)??0)+dt:0;
                    still.set(a,delay);
                    assert(delay<1.55,'no enduring obstruction in '+id+' at '+t.toFixed(2)+'s');
                }
            }
        } finally { Math.random=random; }
        assert(entered>=35,'the crossing flow is not frozen');
        assert.equal(finished,entered,'all admitted pedestrians finish');
    });
});
