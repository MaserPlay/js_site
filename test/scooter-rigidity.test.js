// Regression coverage for the v15 scooter geometry repair (ChatGPT-assisted).
const assert = require('node:assert/strict');

describe('Authored v15 scooter repair', () => {
    it('joins the deck to the steering neck while clearing the rear tire', async () => {
        const { repairAuthoredScooter } = await import('../node_modules/.city-tests/content/3dPortfolio/scooter-fit.mjs');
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
        repairAuthoredScooter(frame, helmet, 6);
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
        assert.notStrictEqual(helmet.geometry, oldHelmetGeometry);
        oldHelmetGeometry.computeBoundingBox();
        assert(Math.abs(oldHelmetGeometry.boundingBox.min.y - 1.856) < 0.001);
        assert(helmet.geometry.boundingBox.min.y < 1.83);
        assert(helmet.geometry.boundingBox.max.y < 1.98);
    });
});
