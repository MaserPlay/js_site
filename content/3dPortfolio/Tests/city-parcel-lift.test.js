const assert = require('node:assert/strict');
const fs = require('node:fs');

describe('Seven project city lift', () => {
    const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
    const read = name => JSON.parse(fs.readFileSync(pack + name, 'utf8'));
    let T, CityParcelLift, compareCityLots, assignCityProjects, ProjectBuilding, SidewalkTraffic, readPortalVisits;

    before(async () => {
        T = await import('three');
        ({ CityParcelLift, compareCityLots, assignCityProjects } =
            await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-parcel-lift.mjs'));
        ({ ProjectBuilding } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/buildings.mjs'));
        ({ SidewalkTraffic } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs'));
        ({ readPortalVisits } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/pedestrian-visit-trips.mjs'));
    });

    function sample(connect = true, liveTraffic) {
        const placements = read('building-placements.json').buildings;
        const city = new T.Group();
        const glb = fs.readFileSync(pack + 'city.glb');
        const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
        const shafts = gltf.nodes.filter(n => n.name?.startsWith('Lift guard')).map((n, i) => {
            const [x,y,z] = n.translation;
            const side = gltf.accessors[gltf.meshes[n.mesh].primitives[0].attributes.POSITION].max[0] * 2;
            const mesh = new T.Mesh(new T.BoxGeometry(side, 1.2, side));
            mesh.name = 'Lift_guard_' + i;
            mesh.position.set(x,y+.6,z);
            city.add(mesh);
            return { x, z, half:side/2 };
        }).sort(compareCityLots);
        const projects = read('building-catalog.json').models.map((data,i) => {
            const root = new T.Group();
            const shell = new T.Mesh(new T.BoxGeometry(i===3 ? 17.4 : 12, 4+i, 14), new T.MeshBasicMaterial());
            shell.position.set(i===0 ? -4 : 0,(4+i)/2,0);
            root.add(shell);
            const p = new ProjectBuilding(data, root, () => { throw new Error('test has no camera'); });
            p.showProjectAt(placements.find(lot=>lot.modelId===p.modelId));
            return p;
        });
        const lift = CityParcelLift.create(projects,placements,city);
        assert.equal(lift.projects.length,7);
        let gate, offsets;
        const traffic = liveTraffic ?? {agents:[], setParcelGate(fn){gate=fn;}, renderPose(agent){return agent.pose;},
            canBoardParcel(agent){return agent.canBoard;}};
        if (connect) lift.connect({traffic,setParcelOffsets(fn){offsets=fn;}},city);
        return { city, shafts, projects, lift, traffic, gate:()=>gate, offset:agent=>offsets?.(agent) };
    }

    it('places the default order before animation, without opening shafts', () => {
        const {city, shafts, projects, lift}=sample(false);
        const cafe = projects.find(p=>!p.technical_name);
        const cafePosition = cafe.exteriorRoot.position.clone();
        const order=['quickvox','FenesyyySupport','ArcadeGames','EscapeFromLava','Appai','FlaskSite','Chtgptforpers'];
        const before=lift.projects.map(p=>p.exteriorRoot.position.toArray());
        assert.equal(lift.placeInitial(undefined),false);
        assert.equal(lift.placeInitial(order.slice(1)),false);
        assert.deepEqual(lift.projects.map(p=>p.exteriorRoot.position.toArray()),before);
        assert.equal(lift.placeInitial(order),true);
        assert.equal(lift.active,false);
        assert.equal(lift.start(true),false);
        assert.equal(lift.advance(1),false);
        assert.equal(city.children.filter(m=>m.name==='City lift gradient lining').length,0);
        for (const [i,id] of order.entries()) {
            const h=shafts[i], p=lift.projects.find(project=>project.technical_name.toLowerCase()===id.toLowerCase());
            const pos=p.exteriorRoot.position;
            assert.ok(Math.abs(pos.x-h.x)<h.half && Math.abs(pos.z-h.z)<h.half);
        }
        assert.ok(cafe.exteriorRoot.position.equals(cafePosition));
    });

    it('uses original lift depth fog for every pending lot and closes each aperture after its rise',async()=>{
        const {city,lift,gate}=sample();
        const project=lift.projects[0], other=lift.projects[1], final=project.boudingBox.clone();
        let offset=0;project.setEmergenceOffset=y=>{offset=y;};
        lift.waitForStartup(project);lift.waitForStartup(other);
        assert.equal(lift.startupActive,true);assert.equal(lift.active,false);
        assert.equal(city.children.filter(m=>m.name==='Closed project lift platform').length,0);
        assert.equal(city.children.filter(m=>m.name==='City lift gradient lining'&&m.visible).length,2);
        const emerging=lift.emergeStartup(project);
        assert(offset< -5);assert(project.boudingBox.equals(final));
        assert.equal(city.children.filter(m=>m.name==='Closed project lift platform').length,0);
        assert.equal(city.children.filter(m=>m.name==='City lift gradient lining'&&m.visible).length,2);
        const start=offset;lift.advanceStartup(5);assert(offset>start&&offset<0,'slow frame never skips entire rise');
        for(let i=0;i<12;i++)lift.advanceStartup(.15);
        await emerging;assert.equal(offset,0);assert(project.boudingBox.equals(final));
        assert.equal(city.children.filter(m=>m.name==='City lift gradient lining'&&m.visible).length,1);
        assert(lift.startupActive);lift.finishStartup(other);assert(!lift.startupActive);assert.equal(gate(),undefined);
        assert.equal(city.children.filter(m=>m.name==='City lift gradient lining'&&m.visible).length,0);
    });

    it('sorts all seven real lots and changes x/z only after the building has gone below grade', () => {
        const { city, shafts, projects, lift, gate }=sample();
        const cafe=projects.find(p=>!p.technical_name);
        const origin=cafe.exteriorRoot.position.clone();
        const authored=lift.projects.slice().sort((a,b)=>{
            const point=p=>({x:p.exteriorRoot.position.x,z:p.exteriorRoot.position.z});
            return compareCityLots(point(a),point(b));
        });
        const ordered=authored.slice(1).concat(authored[0]);
        const ids=ordered.map(p=>p.technical_name);
        const xz=lift.projects.map(p=>[p.exteriorRoot.position.x,p.exteriorRoot.position.z]);
        assert.equal(lift.plan(ids),true);
        assert.equal(lift.prepare(),true);
        assert.equal(lift.start(true),true);
        assert.equal(city.children.filter(m=>m.visible && m.name==='City lift gradient lining').length,7);
        lift.advance(.5);
        assert.deepEqual(lift.projects.map(p=>[p.exteriorRoot.position.x,p.exteriorRoot.position.z]),xz);
        lift.advance(.65);
        for (const project of lift.projects) assert.ok(project.boudingBox.max.y < -3.9);
        assert.equal(lift.advance(2),true);
        assert.equal(lift.active,false);
        assert.equal(gate(),undefined);
        for (const [i, project] of ordered.entries()) {
            const h=shafts[i], b=project.boudingBox;
            assert.ok(b.min.x >= h.x-h.half && b.max.x <= h.x+h.half);
            assert.ok(b.min.z >= h.z-h.half && b.max.z <= h.z+h.half);
        }
        assert.ok(cafe.exteriorRoot.position.equals(origin));
        assert.equal(city.children.filter(m=>m.visible && m.name==='City lift gradient lining').length,0);
        assert.equal(lift.plan(ids),false);
        assert.equal(lift.plan(authored.map(p=>p.technical_name)),true);
        assert.equal(lift.prepare(),true);
        assert.equal(lift.start(false),true);
        assert.deepEqual(lift.projects.map(p=>[p.exteriorRoot.position.x,p.exteriorRoot.position.z]),xz);
    });

    it('does not open over an unsafe occupant, but a walker at the lip does not hold up the lift', () => {
        const {lift,traffic,gate,shafts}=sample();
        const order=lift.projects.map(p=>p.technical_name).reverse();
        lift.plan(order);
        const h=shafts[0], here={x:h.x,z:h.z,y:.35}, out={...here,x:here.x+12};
        const walker={pose:here,radius:.3};
        traffic.agents=[walker];
        assert.equal(lift.needsTrafficClearance,false,'ordinary economy frames remain frozen');
        assert.equal(lift.prepare(),false);
        assert.equal(lift.needsTrafficClearance,true,'a waiting economy lift resumes hidden simulation');
        assert.equal(gate()(walker,here,out),false);
        assert.equal(gate()(walker,out,here),true);
        const edge = {...here, x:h.x+h.half-.02};
        const outward = {...edge, x:edge.x+.15};
        assert.equal(gate()(walker,edge,outward),false,'a registered walker can clear the lip');
        assert.equal(gate()({radius:.3},edge,edge),true,'no new spawns in the lip');
        walker.pose=outward;
        assert.equal(lift.needsTrafficClearance,true);
        assert.equal(lift.prepare(),true);
        lift.cancel();
        assert.equal(lift.needsTrafficClearance,false,'cancellation freezes traffic again');
        assert.equal(lift.prepare(),true);
        assert.equal(lift.start(true),true);
        assert.equal(lift.needsTrafficClearance,true,'simulation continues while the lift travels');
        assert.equal(lift.advance(10),true);
        assert.equal(lift.needsTrafficClearance,false,'settlement freezes traffic again');
        assert.equal(gate(),undefined);
    });


    it('carries agents immediately and reconnects each of the seven real lots to a safe route', () => {
        const network = read('road-network.json');
        const routes = readPortalVisits(read('pedestrian-visit-trips.json'), network);
        const traffic = new SidewalkTraffic(network, () => false);
        for (const route of routes) traffic.addPortalTrip(route.edge, route.crossings, route.haltAt);
        const { lift, offset } = sample(true, traffic);
        const authored = lift.projects.slice().sort((a,b)=>compareCityLots(a.exteriorRoot.position,b.exteriorRoot.position));
        const home = authored.findIndex(project => project.modelId === 'building.avenue.01');
        assert.notEqual(home, -1);
        const route = routes.find(r=>r.target==='target.01.goal' && traffic.spawn(r.edge.id, 0, 'walk', .5));
        assert.ok(route);
        const first = traffic.agents[0];
        for (let dest = 0; dest < authored.length; dest++) {
            if (dest === home) continue;
            first.edgeId = route.edge.id;
            first.distance = route.haltAt;
            first.offset = 0;
            const initial = traffic.renderPose(first);
            const order = authored.map(p=>p.technical_name);
            [order[home],order[dest]]=[order[dest],order[home]];
            assert.ok(lift.plan(order));
            assert.ok(lift.prepare(), 'no waiting for lot ' + dest);
            assert.ok(lift.start(true));
            lift.advance(.5);
            const down = offset(first);
            assert.ok(down && down.y < -1 && down.x === 0 && down.z === 0);
            traffic.update(.12);
            assert.equal(first.distance,route.haltAt,'the rider is not walking on the old floor');
            lift.advance(1.2);
            const deep = offset(first);
            assert.ok(deep.y < down.y);
            assert.ok(Math.hypot(deep.x,deep.z)>4);
            const onPavement = deep.hidden;
            lift.advance(1.15);
            assert.equal(offset(first),undefined);
            assert.equal(lift.active,false);
            const after = traffic.pose(first);
            assert.ok(Math.abs(after.y)<1.5 && Math.hypot(initial.x-after.x,initial.z-after.z)>4);
            if (!onPavement) assert.ok(first.edgeId.startsWith('trip:visit:'));
            assert.ok(!first.crossing);
            const resume = first.distance;
            traffic.update(.12);
            assert.ok(first.distance>resume,'the rider resumes a real route after landing');
            traffic.remove(first);
            assert.ok(lift.plan(authored.map(p=>p.technical_name)));
            assert.ok(lift.prepare());
            assert.ok(lift.start(false));
            traffic.agents.push(first);
        }
        traffic.remove(first);
    });

    it('darkens the authored courtyard and cuts only active lift apertures', async () => {
        const { installCityLiftFog } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-surface.mjs');
        const city=new T.Group();
        const deck=new T.Mesh(new T.PlaneGeometry(6,6),new T.MeshStandardMaterial());
        deck.name='FS_mesh_•_v20_courtyard_partition001_1';
        const terrain=new T.Mesh(deck.geometry,deck.material);
        terrain.name='Exposition_•_ground_with_open_river_channel';
        const road=new T.Mesh(deck.geometry,deck.material);
        city.add(deck,terrain,road);
        const first={x:17,z:-18.8,y:.08,halfX:8.7,halfZ:8.7};
        const rear={...first,z:-37};
        const open=installCityLiftFog(city,[first,rear]);
        assert.notEqual(deck.material,road.material);
        assert.equal(deck.material,terrain.material);
        const shader={uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <clipping_planes_fragment>\n#include <fog_fragment>'};
        deck.material.onBeforeCompile(shader);
        assert.match(shader.fragmentShader,/cityLiftJoin0x1/);
        assert.match(shader.fragmentShader,/clamp\(gl_FragColor.rgb, vec3\(0.27, 0.3, 0.35\), vec3\(0.27, 0.3, 0.35\) \+ vec3\(0.10\)\)/);
        assert.match(shader.fragmentShader,/smoothstep\(0.2, 6.4, shaftDepth\)/);
        assert.ok(shader.fragmentShader.indexOf("shaftDepth") < shader.fragmentShader.indexOf("#include <fog_fragment>"));
        assert.ok(shader.fragmentShader.lastIndexOf("gl_FragColor.rgb = mix(") < shader.fragmentShader.indexOf("#include <fog_fragment>"), "shaft wall and join gradients are fogged last");
        assert.equal(shader.fragmentShader.split("#include <fog_fragment>").length,2, "fog applied exactly once");
        assert.match(shader.fragmentShader,/cityLiftOpen0 && cityLiftOpen1/);
        assert.equal(shader.uniforms.cityLiftOpen0.value,false);
        open([first,rear]);
        assert.equal(shader.uniforms.cityLiftOpen0.value,true);
        assert.equal(shader.uniforms.cityLiftOpen1.value,true);
        open([]);
        assert.equal(shader.uniforms.cityLiftOpen1.value,false);
    });

    it('uses open, unlit shaft geometry with an even depth falloff and no bright floor seam', async () => {
        const { createParcelShaftBacking } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-surface.mjs');
        const shaft = createParcelShaftBacking(18, 14, 12);
        assert.equal(shaft.geometry.groups.length, 2, 'same draw group count as the original backing');
        assert.equal(shaft.material[0].vertexColors, true);
        assert.equal(shaft.material[0].fog, true, "lining participates in the shared horizontal city fog");
        assert.equal(shaft.material[0].toneMapped, false);
        assert.equal(shaft.material[0].side, T.BackSide);
        const {position, normal, color} = shaft.geometry.attributes;
        const sample = (x, z) => Array.from({length:position.count}, (_, i) => i)
            .filter(i => normal.getX(i) === x && normal.getZ(i) === z && normal.getY(i) === 0)
            .map(i => ({ y:position.getY(i), c:new T.Color().fromBufferAttribute(color, i) }))
            .sort((a,b) => b.y-a.y);
        const ink = new T.Color().setRGB(.035, .041, .05, T.SRGBColorSpace);
        const equalInk = c => c.distanceTo ? c.distanceTo(ink) < 1e-6 :
            Math.abs(c.r-ink.r)+Math.abs(c.g-ink.g)+Math.abs(c.b-ink.b) < 1e-6;
        const east = sample(1,0), north = sample(0,1);
        const rim=east[0].c.clone().convertLinearToSRGB();
        assert.ok(rim.r > .22 && rim.r < .30 && rim.g > .25 && rim.g < .33 && rim.b > .30 && rim.b < .38, "rim stays in gray pavement range rather than white");
        assert.ok(east.find(v=>v.y<=5.0).c.r > ink.r + .012, "light remains legible halfway down the shaft");
        assert.notEqual(east[0].c.r, north[0].c.r, 'subtle differences make corners legible');
        for (let i=1; i<east.length; i++) assert.ok(east[i].c.r <= east[i-1].c.r);
        for (const vertex of east.filter(v => 7.23-v.y >= 6.4)) assert.ok(equalInk(vertex.c));
        for (let i=0;i<position.count;i++) if(normal.getY(i)<-.5)
            assert.ok(equalInk(new T.Color().fromBufferAttribute(color,i)), 'floor and wall share the same dark ink');
        // Only the floor should intersect a straight-down ray through the shaft.
        shaft.updateMatrixWorld(true);
        const ray = new T.Raycaster(new T.Vector3(.2,10,.2), new T.Vector3(0,-1,0));
        const hits = ray.intersectObject(shaft);
        assert.equal(hits.length,1);
        assert.equal(hits[0].point.y,-7);
    });

    it('composites the real Three basic and standard shaders through the same anchored fog',async()=>{
        const {createParcelShaftBacking,installCityLiftFog,createParcelDepthShading}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-surface.mjs');
        const {installCityFog}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog.mjs');
        assert.equal(installCityFog(),true);
        assert.match(T.ShaderChunk.fog_fragment,/length\(vCityFogOffsetXZ\)/);
        assert.match(T.ShaderChunk.fog_fragment,/gl_FragColor.rgb = mix/);
        const lining=createParcelShaftBacking(18,14,12);assert(lining.material[0].fog);
        assert(T.ShaderLib.basic.fragmentShader.indexOf('#include <colorspace_fragment>')<T.ShaderLib.basic.fragmentShader.indexOf('#include <fog_fragment>'));
        const city=new T.Group(),wall=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());wall.name='Static_shaft_and_guide_frames';city.add(wall);
        const open=installCityLiftFog(city,[{x:0,z:0,y:0,halfX:9,halfZ:6}]);open([{x:0,z:0,y:0,halfX:9,halfZ:6}]);
        const shader={vertexShader:T.ShaderLib.standard.vertexShader,fragmentShader:T.ShaderLib.standard.fragmentShader,uniforms:{}};
        wall.material.onBeforeCompile(shader);const color=shader.fragmentShader.indexOf('#include <colorspace_fragment>'),gradient=shader.fragmentShader.indexOf('float shaftDepth'),fog=shader.fragmentShader.indexOf('#include <fog_fragment>');
        assert(color>=0&&gradient>color&&fog>gradient,'wall gradient between colorspace and shared fog');
        const building=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());createParcelDepthShading([{rimY:0}])(building);
        const moving={vertexShader:T.ShaderLib.standard.vertexShader,fragmentShader:T.ShaderLib.standard.fragmentShader,uniforms:{}};building.material.onBeforeCompile(moving);
        assert(moving.fragmentShader.indexOf('#include <colorspace_fragment>')<moving.fragmentShader.indexOf('float cityParcelDepth'));
        assert(moving.fragmentShader.indexOf('float cityParcelDepth')<moving.fragmentShader.indexOf('#include <fog_fragment>'));
    });

    it('rejects incomplete ordering without dropping a building', () => {
        const p=['a','b','c'];
        assert.deepEqual(assignCityProjects(['x','b','b','a','c'],p,s=>s),['b','a','c']);
        assert.throws(()=>assignCityProjects(['c','a'],p,s=>s),/missing/);
    });
});
