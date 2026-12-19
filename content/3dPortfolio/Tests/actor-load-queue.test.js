// Isolated actor preparation regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Large actor assets', () => {
    it('yields and starts the next actor only after the current one finishes, even after failure', async () => {
        const { createActorLoadQueue } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/actor-load-queue.mjs');
        const log = [];
        const schedule = createActorLoadQueue(async () => { log.push('frame'); });
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        const first = schedule(async () => {
            log.push('walker');
            await gate;
            throw new Error('incomplete GLB');
        });
        const second = schedule(async () => { log.push('scooter'); return 'ready'; });
        const rejected = assert.rejects(first, /incomplete GLB/);
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(log, ['frame', 'walker']);
        release();
        await rejected;
        assert.equal(await second, 'ready');
        assert.deepEqual(log, ['frame', 'walker', 'frame', 'scooter']);
    });

    it('prunes hidden appearances and shares one skeleton per walker without sharing bones between walkers', async () => {
        const T = await import('three');
        const { clonePedestrianRig } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/pedestrian-rig.mjs');
        const root = new T.Group(), hip = new T.Bone(), ankle = new T.Bone();
        hip.add(ankle);
        root.add(hip);
        const meshes = [];
        const originalSkeleton = new T.Skeleton([hip, ankle]);
        for (const id of ['daniel', 'amara']) {
            const branch = new T.Group();
            branch.userData.web_variant_id = id;
            root.add(branch);
            for (let i = 0; i < 2; i++) {
                const mesh = new T.SkinnedMesh();
                mesh.bind(originalSkeleton, new T.Matrix4());
                branch.add(mesh);
                meshes.push(mesh);
            }
        }
        const template = clonePedestrianRig(root, 'amara');
        const a = clonePedestrianRig(template).getObjectsByProperty('isSkinnedMesh', true);
        const b = clonePedestrianRig(template).getObjectsByProperty('isSkinnedMesh', true);
        assert.equal(root.getObjectsByProperty('isSkinnedMesh', true).length, 4);
        assert.equal(a.length, 2);
        assert.equal(a[0].skeleton, a[1].skeleton);
        assert.notEqual(a[0].skeleton, b[0].skeleton);
        assert.notEqual(a[0].skeleton.bones[0], b[0].skeleton.bones[0]);
        assert.notEqual(a[0].skeleton.bones[0], hip);
        assert.equal(a[0].geometry, meshes[2].geometry);
        assert.equal(a[1].material, meshes[3].material);
    });
});
