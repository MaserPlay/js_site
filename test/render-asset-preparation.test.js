// Renderer scheduling tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Crowd render preparation', () => {
    it('compiles only the supplied roots with live lighting and uploads a shared texture once', async () => {
        const { Scene, PerspectiveCamera, Group, Mesh, MeshStandardMaterial, Texture } = await import('three');
        const { createRenderAssetPreparation } = await import('../node_modules/.city-tests/content/3dPortfolio/render-asset-preparation.mjs');
        const scene = new Scene(), camera = new PerspectiveCamera(), original = new Group();
        const a = new Texture(), b = new Texture();
        const amara = new Group(), daniel = new Group();
        amara.add(new Mesh(undefined, new MeshStandardMaterial({map: a, normalMap: b})));
        daniel.add(new Mesh(undefined, new MeshStandardMaterial({map: a})));
        original.add(amara, daniel);
        const log = [];
        const prep = createRenderAssetPreparation({
            async compileAsync(root, cameraArg, lighting) {
                assert.equal(cameraArg,camera);
                assert.equal(lighting,scene);
                log.push(root);
            },
            initTexture(texture) {log.push(texture);},
        }, camera, scene, async () => {log.push('frame');});
        await prep([amara, daniel, amara]);
        assert.deepEqual(log, ['frame', amara, 'frame', daniel, 'frame', a, 'frame', b]);
        assert.equal(amara.parent, original);
        assert.equal(daniel.parent, original);
        assert.equal(scene.children.length, 0);
        log.length = 0;
        await prep([daniel]);
        assert.deepEqual(log, ['frame', daniel]);
    });

    it('preserves execution order and lets later preparation run after a failure', async () => {
        const { Scene, PerspectiveCamera, Group } = await import('three');
        const { createRenderAssetPreparation } = await import('../node_modules/.city-tests/content/3dPortfolio/render-asset-preparation.mjs');
        const first = new Group(), second = new Group(), order = [];
        const prepare = createRenderAssetPreparation({
            async compileAsync(root) {
                order.push(root);
                if (root === first) throw new Error('unavailable');
            },
            initTexture() { assert.fail('No textures in this test'); },
        }, new PerspectiveCamera(), new Scene(), async () => {});
        await Promise.all([assert.rejects(prepare([first]), /unavailable/), prepare([second])]);
        assert.deepEqual(order, [first, second]);
    });
});
