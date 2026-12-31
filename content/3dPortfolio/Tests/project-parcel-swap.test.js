const assert = require('node:assert/strict');
const fs = require('node:fs');

describe('Project parcel lift prototype', () => {
    let ProjectParcelSwap, parcelLiftPose, ProjectBuilding, OverviewCollision, three;
    const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
    const read = name => JSON.parse(fs.readFileSync(pack + name, 'utf8'));
    const placements = read('building-placements.json').buildings;
    const models = read('building-catalog.json').models;
    const flag = '?debug=1&project-swap=1';

    before(async () => {
        ({ ProjectParcelSwap, parcelLiftPose } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-swap.mjs'));
        ({ ProjectBuilding } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/buildings.mjs'));
        ({ OverviewCollision } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/overview-collision.mjs'));
        three = await import('three');
    });

    function sample() {
        const entered = [];
        const entries = ['Appai', 'ArcadeGames', 'EscapeFromLava'].map(id => {
            const data = models.find(m => m.technical_name === id);
            const slot = placements.find(p => p.modelId === data.id);
            const root = new three.Group();
            const shell = new three.Mesh(new three.BoxGeometry(12, 12, 14), new three.MeshBasicMaterial());
            shell.position.y = 6;
            root.add(shell);
            const building = new ProjectBuilding(data, root, () => ({
                cameraController: { enterBuilding(doorway, arrival, lookAt, name) {
                    entered.push({ doorway, arrival, lookAt, name }); return true;
                } },
            }));
            building.showProjectAt(slot);
            return { root, building, slot };
        });
        return { entries, projects: entries.map(e => e.building), entered };
    }

    it('requires both debug flags and the surveyed pair of matching slots', () => {
        const { projects } = sample();
        for (const url of ['', '?debug=1', '?project-swap=1', '?debug=0&project-swap=1']) {
            assert.equal(ProjectParcelSwap.create(url, projects, placements), undefined);
        }
        assert.equal(ProjectParcelSwap.create(flag, projects.slice(1), placements),undefined);
        const mismatched = placements.map(p => p.modelId === projects[0].modelId
            ? { ...p, quaternion: [0, 0, 0, 1] } : p);
        assert.equal(ProjectParcelSwap.create(flag, projects, mismatched),undefined);
        assert.ok(ProjectParcelSwap.create(flag, projects, placements));
    });

    it('carries both buildings along separate underground levels and keeps their routes', () => {
        const { entries: [a, b, lava], projects, entered } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const ray = new three.Ray(new three.Vector3(30, 2, a.slot.position[2]), new three.Vector3(-1, 0, 0));
        assert.ok(a.building.pickDistance(ray));
        assert.ok(lift.start(true));
        assert.equal(lift.start(true),false);
        assert.equal(a.building.pickDistance(ray),undefined);
        assert.equal(a.building.onClicked(ray),false);
        lift.advance(.3);
        assert.equal(a.root.position.z, a.slot.position[2]);
        assert.ok(a.root.position.y < a.slot.position[1]);
        const middleZ = (a.slot.position[2] + b.slot.position[2]) / 2;
        lift.advance(1.95);
        assert.ok(Math.abs(a.root.position.z - middleZ) < 1e-8);
        assert.ok(Math.abs(b.root.position.z - middleZ) < 1e-8);
        assert.ok(a.building.boudingBox.max.y < 0);
        assert.ok(b.building.boudingBox.max.y < a.building.boudingBox.min.y - .9);
        assert.ok(!a.building.boudingBox.intersectsBox(b.building.boudingBox));
        lift.advance(1.2);
        assert.equal(a.root.position.z,b.slot.position[2]);
        assert.ok(lift.advance(2));
        assert.equal(lift.active,false);
        assert.deepEqual(a.root.position.toArray(), b.slot.position);
        assert.deepEqual(b.root.position.toArray(), a.slot.position);
        assert.deepEqual(lava.root.position.toArray(), lava.slot.position);
        assert.ok(b.building.pickDistance(ray));
        assert.equal(a.building.pickDistance(ray),undefined);
        assert.ok(b.building.onClicked(ray));
        assert.equal(entered[0].name, b.building.modelId);
        assert.equal(b.building.technical_name,'ArcadeGames');
        assert.ok(Math.abs(entered[0].doorway.z - a.slot.position[2]) < .02);
        assert.ok(lift.start(false));
        assert.equal(lift.active,false);
        assert.deepEqual(a.root.position.toArray(),a.slot.position);
        assert.deepEqual(b.root.position.toArray(),b.slot.position);
    });

    it('keeps another closed room isolated even if the lift finishes while inside', () => {
        const { entries: [a, b, lava], projects } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        lift.start(true); lift.advance(.5);
        for (const project of projects) project.setClosedRoomVisibility(lava.building.modelId);
        assert.equal(a.root.visible,false);
        lift.advance(4);
        assert.deepEqual(a.root.position.toArray(),b.slot.position);
        assert.equal(a.root.visible,false);
        assert.equal(b.root.visible,false);
        assert.equal(lava.root.visible,true);
        for (const project of projects) project.setClosedRoomVisibility(undefined);
        assert.equal(a.root.visible,true);
        assert.equal(b.root.visible,true);
    });

    it('uses elapsed seconds, with matching final placements at 10, 30, 60 and 200 FPS', () => {
        for(const fps of [10, 30, 60, 200]) {
            const { entries: [a, b], projects } = sample();
            const lift = ProjectParcelSwap.create(flag, projects, placements);
            lift.start(true);
            const gap = Math.abs(b.slot.position[2] - a.slot.position[2]);
            let current = a.slot.position[2], steps = 0;
            for(let n=0; n<5*fps; n++) {
                lift.advance(1/fps);
                const next = a.root.position.z;
                if (next === current) continue;
                assert.ok(Math.abs(next - current) <= gap * .69 / fps + 1e-8, 'horizontal jump');
                assert.ok(a.building.boudingBox.max.y < 0, 'travel above grade');
                steps++;
                current = next;
            }
            assert.ok(steps >= 2*fps);
            assert.equal(lift.active,false);
            assert.deepEqual(a.root.position.toArray(),b.slot.position);
            assert.deepEqual(b.root.position.toArray(),a.slot.position);
        }
        assert.deepEqual(parcelLiftPose(1.15),{depth:1,travel:0,done:false});
        assert.ok(Math.abs(parcelLiftPose(2.25).travel - .5) < 1e-8);
    });

    it('carries a walking visitor and transfers them to the counterpart door route', async () => {
        const { StreetCrowd } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs');
        const { SidewalkTraffic } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs');
        const { ParcelSwapAccess } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-access.mjs');
        const { entries: [a, b], projects } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const net = read('road-network.json');
        const traffic = new SidewalkTraffic(net, () => true);
        let offsets;
        const crowd = { traffic, setParcelOffsets(fn) { offsets=fn; } };
        for (const [i,entry] of [a,b].entries()) {
            const z=entry.slot.position[2], y=entry.slot.position[1]+.3;
            const edge={id:'trip:visit:test:target.0'+(i+1)+'.goal:out'+i,from:'in'+i,to:'out'+i,
                points:[[7,y,z],[16,y,z],[7,y,z]],widthMetres:0,mode:'pedestrian',kind:'sidewalk'};
            assert.ok(traffic.addPortalTrip(edge, [], 9));
        }
        assert.ok(StreetCrowd);
        const board=traffic.spawn('trip:visit:test:target.01.goal:out0',.41,'walk',.4);
        const waiting=traffic.spawn('trip:visit:test:target.01.goal:out0',.12,'walk',.4);
        assert.ok(board && waiting);
        const before=traffic.pose(board), scene=new three.Scene();
        const access=new ParcelSwapAccess(lift,crowd,scene);
        assert.ok(access.prepare());
        assert.ok(lift.start(true));
        const oldDistance = board.distance;
        lift.advance(2.25);
        for(let i=0;i<80;i++) traffic.update(.05);
        assert.equal(board.distance,oldDistance);
        assert.ok(traffic.pose(waiting).x<a.building.boudingBox.min.x+.2);
        assert.ok(offsets(board).y < -5);
        assert.ok(Math.abs(offsets(board).z) > 2);
        assert.equal(offsets(waiting),undefined);
        assert.ok(lift.advance(3));
        access.finish();
        assert.equal(offsets,undefined);
        const arrival=traffic.pose(board);
        assert.ok(board.edgeId.includes('target.02.goal'));
        assert.ok(Math.abs(arrival.z - b.slot.position[2]) < .2);
        assert.ok(Math.abs(arrival.x - before.x) < .15);
        assert.equal(scene.getObjectByName('City parcel lift shafts').visible,false);
    });

    it('clears the fixed shaft edges on both trips, even when the larger shell changes lots', async () => {
        const { ParcelSwapAccess } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-access.mjs');
        const { projects, entries:[a] } = sample();
        const larger = new three.Mesh(new three.BoxGeometry(15, 13, 16), new three.MeshBasicMaterial());
        larger.position.set(.1,6.5,-.35);
        a.root.add(larger);
        a.building.showProjectAt(a.slot);
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const scene = new three.Scene();
        const crowd = { traffic:{agents:[],setParcelGate(){}}, setParcelOffsets(){} };
        const access = new ParcelSwapAccess(lift,crowd,scene);
        const shaft = scene.getObjectByName('City parcel lift shafts');
        const backing = shaft.getObjectByName('City parcel tunnel backing');
        assert.ok(backing);
        const walls = shaft.children.filter(wall => wall !== backing).map(wall => new three.Box3().setFromObject(wall));
        const tunnel = new three.Box3().setFromObject(backing);
        const topView = tunnel.getCenter(new three.Vector3());
        topView.y = tunnel.max.y + 1;
        const hits = new three.Raycaster(topView, new three.Vector3(0, -1, 0)).intersectObject(backing);
        assert.ok(hits.length && Math.abs(hits[0].point.y - tunnel.min.y) < 1e-5, 'no roof or horizontal divider above the floor');
        const lowestWall = Math.min(...walls.map(wall => wall.min.y));
        assert.ok(walls.length > 0);
        for (const fps of [10, 200]) {
            assert.ok(access.prepare());
            assert.ok(lift.start(true));
            let previous = a.root.position.z;
            for(let i=0;i<fps*5;i++){
                lift.advance(1/fps);
                const now = a.root.position.z;
                for(const project of lift.projects) {
                    const box = project.boudingBox;
                    assert.ok(walls.every(wall=>!wall.intersectsBox(box)), 'shell cuts a shaft wall');
                    assert.ok(box.min.y > tunnel.min.y + .5, 'clearance above tunnel floor');
                    assert.ok(box.min.x > tunnel.min.x && box.max.x < tunnel.max.x &&
                        box.min.z > tunnel.min.z && box.max.z < tunnel.max.z, 'inside the tunnel perimeter');
                }
                if (now !== previous) for(const project of lift.projects)
                    assert.ok(project.boudingBox.max.y <= lowestWall - .59, 'roof does not clear the lining on the trip');
                previous = now;
            }
            assert.equal(lift.active,false);
            access.finish();
        }
    });

    it('retracts only the two inner shaft gates before sideways travel and restores them after', async () => {
        const { ParcelSwapAccess } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-access.mjs');
        const { projects } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const scene = new three.Scene();
        const access = new ParcelSwapAccess(lift, { traffic:{ agents:[], setParcelGate(){} }, setParcelOffsets(){} }, scene);
        const shaft = scene.getObjectByName('City parcel lift shafts');
        const gates = shaft.children.filter(node => node.name === 'City parcel divider gate');
        const walls = shaft.children.filter(node => !gates.includes(node));
        const getYs = objects => objects.map(node => node.position.y);
        assert.equal(gates.length,4); // two structures and their matching rims
        const base = getYs(gates), fixed = getYs(walls);
        for (const hz of [10, 60, 200]) {
            assert.ok(access.prepare());
            assert.ok(lift.start(true));
            const initial = lift.projects.map(p => p.exteriorRoot.position.z);
            let sidewaysSteps=0;
            for (let frame=0; frame<5*hz; frame++) {
                lift.advance(1/hz);
                const z = lift.projects[0].exteriorRoot.position.z;
                if (z <= Math.min(...initial)+.001 || z >= Math.max(...initial)-.001) continue;
                sidewaysSteps++;
                const lowestBuilding = Math.min(...lift.projects.map(p => p.boudingBox.min.y));
                assert.ok(gates.every(g => new three.Box3().setFromObject(g).max.y <= lowestBuilding-.59));
                assert.deepEqual(getYs(walls), fixed);
            }
            assert.ok(sidewaysSteps > hz);
            assert.deepEqual(getYs(gates),base);
            access.finish();
        }
    });

    it('opens only the overhanging promenade and closes it again after a swap', async () => {
        const { ParcelSwapAccess } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-access.mjs');
        const { projects } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const scene = new three.Scene();
        const common = new three.MeshStandardMaterial();
        const slab = new three.Mesh(new three.PlaneGeometry(30, 30), common);
        const road = new three.Mesh(slab.geometry, common);
        slab.name = 'mesh_v10_project_promenades002';
        slab.castShadow = true;
        scene.add(slab, road);
        const access = new ParcelSwapAccess(lift, { traffic:{ agents:[], setParcelGate(){} }, setParcelOffsets(){} }, scene);
        assert.equal(road.material, common);
        assert.notEqual(slab.material, common);
        const compile = material => {
            const shader = { uniforms:{}, vertexShader:'#include <project_vertex>',
                fragmentShader:'void main() {\n#include <clipping_planes_fragment>\n}' };
            material.onBeforeCompile(shader);
            assert.match(shader.vertexShader, /modelMatrix \* vec4\(transformed/);
            assert.match(shader.fragmentShader, /insideParcelHatch\(cityParcelHatchEast\)\)\) discard/);
            return shader.uniforms;
        };
        const color = compile(slab.material), depth = compile(slab.customDepthMaterial);
        assert.equal(color.cityParcelHatchesOpen.value, false);
        assert.equal(depth.cityParcelHatchesOpen, color.cityParcelHatchesOpen);
        const [shaft] = lift.shafts;
        assert.deepEqual(color.cityParcelHatchWest.value.toArray(),[shaft.minX,shaft.minZ,shaft.maxX,shaft.maxZ]);
        assert.ok(access.prepare());
        assert.equal(color.cityParcelHatchesOpen.value, true);
        access.finish();
        assert.equal(color.cityParcelHatchesOpen.value, false);
    });

    it('opens the baked inner divider only inside the passage and along the runtime gate stroke', async () => {
        const { ParcelSwapAccess } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-access.mjs');
        const { projects } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const scene = new three.Scene();
        const baked = new three.Mesh(new three.BoxGeometry(15, 20, .14),new three.MeshBasicMaterial());
        baked.name = 'mesh_Static_shaft_and_guide_frames_1';
        scene.add(baked);
        const access = new ParcelSwapAccess(lift, { traffic:{ agents:[], setParcelGate(){} }, setParcelOffsets(){} }, scene);
        const shader = { uniforms:{}, vertexShader:'#include <project_vertex>',
            fragmentShader:'void main() {\n#include <clipping_planes_fragment>\n}' };
        baked.material.onBeforeCompile(shader);
        const { cityParcelDividerOpen:open, cityParcelDividerPassage:passage, cityParcelDividerGateEdge:edge } = shader.uniforms;
        assert.match(shader.fragmentShader, /insideParcelHatch\(cityParcelDividerPassage\) && vCityParcelWorld\.y > cityParcelDividerGateEdge/);
        assert.equal(open.value,false);
        const [north,south] = lift.shafts;
        assert.equal(passage.value.y,north.maxZ-.22);
        assert.equal(passage.value.w,south.minZ+.22);
        assert.ok(access.prepare());
        lift.start(true); lift.advance(2);
        assert.equal(open.value,true);
        assert.ok(edge.value < Math.min(...projects.slice(0,2).map(p=>p.boudingBox.min.y)));
        lift.advance(3);
        access.finish();
        assert.equal(open.value,false);
    });


    it('adds a depth gradient before fog only to moving project materials and does not add a clipping plane', async () => {
        const { createParcelDepthShading } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-surface.mjs');
        const { projects, entries } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const mesh = entries[0].root.children[0];
        const unaffected = entries[2].root.children[0].material;
        const shade = createParcelDepthShading(lift.shafts);
        shade(entries[0].root);
        const material = mesh.material;
        shade(entries[0].root);
        assert.equal(mesh.material,material);
        assert.equal(entries[2].root.children[0].material,unaffected);
        const shader = {uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <fog_fragment>'};
        material.onBeforeCompile(shader);
        assert.match(shader.fragmentShader, /float cityParcelDepth[\s\S]+gl_FragColor.rgb = mix[\s\S]+#include <fog_fragment>/);
        assert.match(shader.fragmentShader, /smoothstep\(0.0, 3.6, cityParcelDepth\)/);
        assert.ok(!shader.fragmentShader.includes('discard;'));
    });

    it('resolves the camera against moving world bounds instead of the original lot box', () => {
        const { entries: [a], projects } = sample();
        const lift = ProjectParcelSwap.create(flag, projects, placements);
        const collision = new OverviewCollision(new three.Group(), projects, lift.projects);
        const center = new three.Vector3(a.slot.position[0],3,a.slot.position[2]);
        const target = center.clone().add(new three.Vector3(-16,0,0));
        const result = new three.Vector3();
        collision.resolve(center,target,result);
        assert.ok(center.distanceTo(result) > 1);
        lift.start(true); lift.advance(1.25);
        collision.resolve(center,target,result);
        assert.deepEqual(result.toArray(),center.toArray());
        lift.advance(4);
        collision.resolve(center,target,result);
        assert.ok(center.distanceTo(result) > 1);
    });
});
