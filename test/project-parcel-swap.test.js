const assert = require('node:assert/strict');
const fs = require('node:fs');

describe('Project parcel lift prototype', () => {
    let ProjectParcelSwap, parcelLiftPose, ProjectBuilding, OverviewCollision, three;
    const pack = 'content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/';
    const read = name => JSON.parse(fs.readFileSync(pack + name, 'utf8'));
    const placements = read('building-placements.json').buildings;
    const models = read('building-catalog.json').models;
    const flag = '?debug=1&project-swap=1';

    before(async () => {
        ({ ProjectParcelSwap, parcelLiftPose } = await import('../node_modules/.city-tests/content/3dPortfolio/project-parcel-swap.mjs'));
        ({ ProjectBuilding } = await import('../node_modules/.city-tests/content/3dPortfolio/buildings.mjs'));
        ({ OverviewCollision } = await import('../node_modules/.city-tests/content/3dPortfolio/overview-collision.mjs'));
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
