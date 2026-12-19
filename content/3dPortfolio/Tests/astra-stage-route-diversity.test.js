// Stage1 route selection over the audited export, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const base = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const json = file => JSON.parse(fs.readFileSync(base + file + '.json'));
const stage = file => json('astra-stage1/' + file);

describe('Astra Stage1 walking variety', function () {
    this.timeout(30000);
    let roads, stageProfile, buildAstraWalks, StreetCrowd, SidewalkTraffic;
    before(async function () {
        roads = stage('road-network');
        const { readAstraStage1 } = await import(area + 'astra-stage1.mjs');
        stageProfile = readAstraStage1(roads, stage('priority-approaches'));
        ({ buildAstraWalks } = await import(area + 'astra-stage-routes.mjs'));
        ({ StreetCrowd } = await import(area + 'street-crowd.mjs'));
        ({ SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs'));
    });

    it('offers alternate courtyard paths in both directions and rejects disconnected geometry', () => {
        assert(stageProfile?.walks.length >= 16);
        const edges = new Map(roads.edges.map(edge => [edge.id, edge]));
        const used = new Set(stageProfile.walks.flatMap(route => route.path));
        assert([...used].some(id => id.includes('.access.')));
        assert([...used].some(id => id.includes('.73.')));
        assert([...used].some(id => id.includes('.south.')));
        for (const route of stageProfile.walks) {
            assert.equal(route.path.length, new Set(route.path).size);
            assert.equal(edges.get(route.path[0]).kind, 'sidewalk');
            const reversedStart = route.path.findIndex(id => id.startsWith('edge.walk.s1.') &&
                edges.get(id).from === edges.get(route.path[0]).from && id !== route.path[0]);
            assert.equal(reversedStart, -1, 'returns to this boundary only at the end of the circuit');
            for (const [i,id] of route.path.entries()) {
                const from = edges.get(id), to = edges.get(route.path[(i+1)%route.path.length]);
                assert(from.mode === 'pedestrian');
                assert(from.kind === 'sidewalk' || stageProfile.crossingIds.has(id));
                assert.equal(from.to,to.from);
                assert(Math.hypot(...from.points.at(-1).map((v,n) => v - to.points[0][n])) <= .05);
                assert(!id.includes('.y55.') && !id.includes('131'));
            }
        }
        const broken = structuredClone(roads);
        const bad = 'edge.walk.s1.E.access.0';
        broken.edges.find(edge => edge.id === bad).points.at(-1)[0] += 1;
        assert(buildAstraWalks(broken,stageProfile.crossingIds).every(route=>!route.path.includes(bad)));
        assert.equal(buildAstraWalks(roads,new Set()).length,0);
    });

    it('uses a route on each side at six walkers while keeping an ordinary visitor and through trip', async () => {
        const { Group } = await import('three');
        const { readPortalVisits } = await import(area + 'pedestrian-visit-trips.mjs');
        const { readPortalTrips } = await import(area + 'pedestrian-corridors.mjs');
        for (const [roll,eastward] of [[.35,1],[.70,-1]]) {
            const crowd = StreetCrowd.create(roads,new Group(),()=>true,undefined,stageProfile);
            crowd.portalVisits = readPortalVisits(json('pedestrian-visit-trips'),roads).filter(({edge,crossings,haltAt}) =>
                crowd.traffic.addPortalTrip(edge,crossings,haltAt));
            crowd.portalTrips = readPortalTrips(stage('pedestrian-corridors'),roads).filter(({edge}) => crowd.traffic.addPortalTrip(edge));
            crowd.prototypes.push({});
            crowd.createView = function (agent,_prototype,_variation,tripCorridor) {this.views.push({agent,tripCorridor});};
            const restore = Math.random;
            try {
                Math.random = () => roll;
                for (let i=0;i<8;i++) crowd.setPopulation(6);
            } finally { Math.random = restore; }
            assert.equal(crowd.views.length,6);
            assert.equal(crowd.views.filter(({agent}) => agent.edgeId.startsWith('edge.walk.s1.')).length,2);
            const [a,b] = crowd.views.slice(0,2).map(({agent}) => agent);
            const [e,w] = [a.edgeId,b.edgeId];
            assert([...crowd.traffic.explicitRoutes.get(a).keys()].some(id=>id.startsWith('edge.y0.crosswalk.E.')));
            assert([...crowd.traffic.explicitRoutes.get(b).keys()].some(id=>id.startsWith('edge.y85back.crosswalk.W.')));
            assert(stageProfile.walks.some(r => r.side==='E'&&r.direction===eastward&&r.path[0]===e));
            assert(stageProfile.walks.some(r => r.side==='W'&&r.direction===-eastward&&r.path[0]===w));
            assert(crowd.views.some(({tripCorridor})=>tripCorridor==='blender-visit'));
            assert(crowd.views.some(({tripCorridor})=>tripCorridor&&tripCorridor!=='blender-visit'));
        }
    });

    it('completes every surveyed out-and-back without teleporting or using a closed crossing', async function () {
        const bytes = fs.readFileSync(base + 'astra-stage1/city.meshopt.glb');
        if (bytes.toString('utf8',0,42).startsWith('version https://git-lfs.github.com/spec/')) this.skip();
        const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
        const {MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js');
        const {walkablePavement}=await import(area+'walkable-pavement.mjs');
        const oldSelf=globalThis.self, oldBitmap=globalThis.createImageBitmap;
        let city;
        try {
            globalThis.self=globalThis;
            globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
            const b=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
            city=(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b,'')).scene;
        } finally {
            if(oldSelf===undefined)delete globalThis.self;else globalThis.self=oldSelf;
            if(oldBitmap===undefined)delete globalThis.createImageBitmap;else globalThis.createImageBitmap=oldBitmap;
        }
        const paved = walkablePavement(city, roads.edges.filter(e=>e.mode==='pedestrian'&&e.kind==='sidewalk'));
        for (const {path} of stageProfile.walks) {
            let open=false;
            const traffic=new SidewalkTraffic(roads,id=>open&&stageProfile.crossingIds.has(id),paved,stageProfile.crossingIds);
            const agent=traffic.spawn(path[0],.3,'walk',.55);
            assert(agent&&traffic.setDirectedRoute(agent,path,true));
            for(let f=0;f<250;f++) traffic.update(.1);
            assert.equal(traffic.occupiedCrosswalks.size,0,'closed crossings never admit');
            open=true;
            const crossed=new Set();
            let complete=false;
            for(let f=0;f<3100;f++) {
                const previous=traffic.pose(agent), prior=agent.edgeId;
                traffic.update(.1);
                const next=traffic.pose(agent);
                assert(Math.hypot(next.x-previous.x,next.y-previous.y,next.z-previous.z)<.25,'no position jumps');
                if(stageProfile.crossingIds.has(agent.edgeId))crossed.add(agent.edgeId);
                if(prior===path.at(-1)&&agent.edgeId===path[0]){complete=true;break;}
            }
            assert(complete,path.join(' → '));
            for(const id of path.filter(id=>stageProfile.crossingIds.has(id)))assert(crossed.has(id),id);
            assert(traffic.agents.includes(agent),'route completion does not despawn a walker');
        }
    });
});
