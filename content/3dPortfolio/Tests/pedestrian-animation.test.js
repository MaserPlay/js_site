// Pedestrian stop animation regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Planted pedestrian stop', () => {
    it('holds the lower foot in world XZ while the pose blends, then releases the offset', async () => {
        const { PlantedStop } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/planted-stop.mjs');
        const { Group, Bone, Vector3 } = await import('three');
        const root = new Group();
        const basis = new Group();
        const left = new Bone();
        const right = new Bone();
        root.add(basis);
        basis.add(left, right);
        root.position.set(6, 0.8, -49);
        root.rotation.y = Math.PI / 3;
        left.position.set(-0.2, 0.11, 0.16);
        right.position.set(0.2, 0.2, -0.15);
        const point = foot => foot.getWorldPosition(new Vector3());
        const anchor = point(left);
        const stop = new PlantedStop(root, basis, left, right);

        stop.begin();
        for (let frame = 1; frame <= 20; ++frame) {
            left.position.x = -0.2 + 0.12 * frame / 20;
            left.position.z = 0.16 - 0.26 * frame / 20;
            stop.update(1 / 60, false);
            const current = point(left);
            assert(Math.hypot(current.x - anchor.x, current.z - anchor.z) < 1e-8);
            assert.equal(basis.position.y, 0);
        }

        const offset = basis.position.length();
        assert(offset > 0.2 && offset < 0.36);
        stop.update(1 / 60, true);
        assert(basis.position.length() < offset);
        for (let i = 0; i < 60; ++i) stop.update(1 / 60, true);
        assert.deepEqual(basis.position.toArray(), [0, 0, 0]);
        assert.deepEqual(root.position.toArray(), [6, 0.8, -49]);
    });

    it('keeps two visual torso offsets from closing a gap protected by street traffic', async () => {
        const { footAnchorBudget, PlantedStop } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/planted-stop.mjs');
        const { Group, Bone, Vector3 } = await import('three');
        const person = (x, drift) => {
            const root = new Group(), basis = new Group(), left = new Bone(), right = new Bone();
            root.position.x = x;
            right.position.y = 0.2;
            root.add(basis);
            basis.add(left, right);
            const stop = new PlantedStop(root, basis, left, right);
            stop.begin();
            left.position.x = drift;
            return { root, basis, stop, bodyRadius: 0.34 };
        };
        const a = person(0, -0.24), b = person(0.74, 0.24);
        const world = actor => actor.basis.getWorldPosition(new Vector3());
        for (const actor of [a, b]) actor.stop.update(1 / 30, false);
        assert(world(a).distanceTo(world(b)) < 0.3, 'the original anchor pulls both actors together');
        for (const actor of [a, b]) actor.stop.update(1 / 30, false, footAnchorBudget(actor, [a, b]));
        assert(world(a).distanceTo(world(b)) >= 0.7 - 1e-9);
        assert.equal(a.root.position.x, 0);
        assert.equal(b.root.position.x, 0.74);
        b.root.position.y = 1.5;
        assert.equal(footAnchorBudget(a, [a, b]), 0.36, 'another level must not release the planted foot');
    });

    it('lifts the free foot without changing bone lengths or leaving an altered base pose', async () => {
        const { PlantedStop, plantedBlendSeconds } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/planted-stop.mjs');
        const { Group, Bone, Vector3, Quaternion } = await import('three');
        const root = new Group();
        const basis = new Group();
        const support = new Bone();
        const thigh = new Bone();
        const shin = new Bone();
        const swing = new Bone();
        root.add(basis);
        basis.add(support, thigh);
        thigh.add(shin);
        shin.add(swing);
        thigh.position.set(0.1, 0.9, 0);
        shin.position.set(0, -0.37, 0.14);
        swing.position.set(0, -0.37, -0.14);
        const point = bone => bone.getWorldPosition(new Vector3());
        const ankle = point(swing);
        const rotation = swing.getWorldQuaternion(new Quaternion());
        const stop = new PlantedStop(root, basis, support, swing);
        stop.begin();
        stop.update(plantedBlendSeconds / 2, false);
        const raised = point(swing);
        assert(Math.abs(raised.y - ankle.y - 0.085) < 1e-6);
        assert(Math.hypot(raised.x - ankle.x, raised.z - ankle.z) < 1e-6);
        assert(Math.abs(point(shin).distanceTo(point(thigh)) - shin.position.length()) < 1e-6);
        assert(Math.abs(raised.distanceTo(point(shin)) - swing.position.length()) < 1e-6);
        assert(swing.getWorldQuaternion(new Quaternion()).angleTo(rotation) < 1e-6);
        stop.beforeAnimation();
        assert(point(swing).distanceTo(ankle) < 1e-6);
    });
});
