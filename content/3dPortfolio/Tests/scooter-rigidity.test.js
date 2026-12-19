// Regression coverage for the v15 scooter geometry repair (ChatGPT-assisted).
const assert = require('node:assert/strict');

describe('Authored v15 scooter repair', () => {
    it('joins the deck to the steering neck while clearing the rear tire', async () => {
        const { repairAuthoredScooter } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/scooter-fit.mjs');
        const { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, Vector3 } = await import('three');
        const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
        const frameMaterial = new MeshBasicMaterial({ name: 'v15 / scooter frame' });
        const helmetMaterial = new MeshBasicMaterial({ name: 'v15 / scooter helmet' });
        const deck = new BoxGeometry(0.23, 0.04, 0.86).translate(0, 0.21, -0.12);
        const steering = new BoxGeometry(0.045, 1.18, 0.045).translate(0, 0.71, 0.52);
        const oldFrameGeometry = mergeGeometries([deck, steering]);
        const oldHelmetGeometry = new SphereGeometry(1, 24, 12).scale(0.105, 0.06, 0.135).translate(0, 1.916, 0.097);
        const original = new Group();
        original.add(new Mesh(oldFrameGeometry, frameMaterial), new Mesh(oldHelmetGeometry, helmetMaterial));
        const copy = original.clone();
        const [frame, helmet] = copy.children;
        repairAuthoredScooter(frame, helmet);
        copy.updateMatrixWorld(true);
        assert.equal(frame.geometry.index.count, 36);
        assert.equal(oldFrameGeometry.index.count, 72);
        assert.equal(frame.children.length, 1);
        assert(frame.children[0].material === frameMaterial);
        function hits(x, height, z) {
            return new Raycaster(new Vector3(x, height, z), new Vector3(0, -1, 0))
                .intersectObject(frame.children[0]);
        }
        for (const z of [0.32, 0.35, 0.4, 0.45, 0.49]) assert(hits(0, 0.34, z).length > 0);
        // A ray into the wheel space stops before the lower axle; the foot rests either side.
        assert(!hits(0, 0.24, -0.49).some(hit => hit.point.y > 0.17));
        for (const x of [-0.05, 0.05]) assert(hits(x, 0.24, -0.49).some(hit => hit.point.y > 0.22));
        assert.strictEqual(helmet.geometry, oldHelmetGeometry);
        assert(helmet.visible, "unknown vehicle asset is not changed");
    });


    it('uses a solid tread, disc and hub at both axles and preserves the original grip triangles', async () => {
        const { repairAuthoredScooter } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/scooter-fit.mjs');
        const { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } = await import('three');
        const rubberGeometry = new BufferGeometry();
        const pts = new Float32Array(2240 * 3);
        pts[1] = pts[4] = pts[7] = 1.3;
        rubberGeometry.setAttribute('position', new Float32BufferAttribute(pts, 3));
        rubberGeometry.setIndex([...Array(120).fill([0, 1, 2]).flat(), ...Array(1024).fill([3, 4, 5]).flat()]);
        const mat = name => new MeshBasicMaterial({ name });
        const source = new Group();
        source.add(new Mesh(rubberGeometry, mat('v15 / scooter rubber')), new Mesh(new BufferGeometry(), mat('v15 / scooter hardware')));
        const copy = source.clone();
        const head = new Mesh(new BufferGeometry(), mat('v15 / scooter helmet'));
        const originalHead = head.clone();
        repairAuthoredScooter(copy, head);
        copy.updateMatrixWorld(true);

        assert.equal(head.visible, false);
        assert.equal(originalHead.visible, true);
        assert.equal(rubberGeometry.index.count, 3432);
        assert.equal(copy.children[0].geometry.index.count, 360);
        const replacements = ['Scooter bearing', 'Scooter hub disc', 'Scooter tire'].map(n => copy.getObjectByName(n));
        assert(replacements.every(o => o?.isInstancedMesh && o.count === 2));
        for (const z of [-0.55, 0.55]) for (const side of [-1, 1]) {
            for (const [i, radius] of [0.016, 0.052, 0.101].entries()) {
                const ray = new Raycaster(new Vector3(side * 0.3, 0.12 + radius, z), new Vector3(-side, 0, 0));
                assert(ray.intersectObject(replacements[i]).length, 'solid wheel section');
            }
        }
    });
});
