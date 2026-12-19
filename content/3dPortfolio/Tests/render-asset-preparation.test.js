// Renderer scheduling tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Crowd render preparation', () => {
    it('compiles only the supplied roots with live lighting and uploads a shared texture once', async () => {
        const { Scene, PerspectiveCamera, Group, Mesh, MeshStandardMaterial, Texture } = await import('three');
        const { createRenderAssetPreparation } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/render-asset-preparation.mjs');
        const scene = new Scene(), camera = new PerspectiveCamera(), original = new Group();
        const a = new Texture(), b = new Texture();
        const amara = new Group(), daniel = new Group();
        amara.add(new Mesh(undefined, new MeshStandardMaterial({map: a, normalMap: b})));
        daniel.add(new Mesh(undefined, new MeshStandardMaterial({map: a})));
        original.add(amara, daniel);
        const log = [];
        const prep = createRenderAssetPreparation({
            extensions: {has: () => false},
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
        const { createRenderAssetPreparation } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/render-asset-preparation.mjs');
        const first = new Group(), second = new Group(), order = [];
        const prepare = createRenderAssetPreparation({
            extensions: {has: () => false},
            async compileAsync(root) {
                order.push(root);
                if (root === first) throw new Error('unavailable');
            },
            initTexture() { assert.fail('No textures in this test'); },
        }, new PerspectiveCamera(), new Scene(), async () => {});
        await Promise.all([assert.rejects(prepare([first]), /unavailable/), prepare([second])]);
        assert.deepEqual(order, [first, second]);
    });
    it('uses the scene glass passes only on KHR and restores renderer state between frames', async () => {
        const { Scene, PerspectiveCamera, Group, Mesh, MeshPhysicalMaterial, WebGLRenderTarget,
            ACESFilmicToneMapping, NoToneMapping, DoubleSide } = await import('three');
        const { createRenderAssetPreparation } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/render-asset-preparation.mjs');
        const scene = new Scene(), camera = new PerspectiveCamera(), actor = new Group();
        const glass = new MeshPhysicalMaterial({transmission: 0.3, side: DoubleSide});
        const mesh = new Mesh(undefined, glass);
        actor.add(mesh);
        const initial = new WebGLRenderTarget(1,1);
        let target = initial, face = 2, mip = 1, temporary, disposed = false;
        const calls = [];
        const renderer = {
            extensions: {has: name => name === 'KHR_parallel_shader_compile'},
            toneMapping: ACESFilmicToneMapping,
            getRenderTarget: () => target,
            getActiveCubeFace: () => face,
            getActiveMipmapLevel: () => mip,
            setRenderTarget(value, nextFace = 0, nextMip = 0) {target=value; face=nextFace; mip=nextMip;},
            initTexture() {assert.fail('No textures to upload');},
            compileAsync(root, cameraArg, liveScene) {
                assert.equal(liveScene,scene);
                assert.equal(cameraArg,camera);
                const objects = [];
                root.traverse(o => objects.push(o));
                calls.push([root===actor, objects.includes(mesh), this.toneMapping, glass.side]);
                if (target !== initial && !temporary) {
                    temporary = target;
                    temporary.addEventListener('dispose', () => {disposed=true;});
                }
                return Promise.resolve().then(() => { checkState(); return root; });
            }
        };
        function checkState() {
            assert.equal(target,initial);
            assert.equal(face,2);
            assert.equal(mip,1);
            assert.equal(renderer.toneMapping,ACESFilmicToneMapping);
            assert.equal(glass.side,DoubleSide);
        }
        const prep = createRenderAssetPreparation(renderer,camera,scene,async () => checkState());
        await prep([actor]);
        assert.deepEqual(calls, [
            [true,true,ACESFilmicToneMapping,DoubleSide],
            [true,true,NoToneMapping,DoubleSide]
        ]);
        assert.ok(disposed);
        checkState();

        glass.transmission=0;
        calls.length=0;
        await prep([actor]); // no actual glass in scene or incoming root
        assert.deepEqual(calls, [[true,true,ACESFilmicToneMapping,DoubleSide]]);
        // The ordinary actor still needs a linear variant if the glass belongs
        // to the city rather than to this actor.
        glass.transmission=0;
        scene.add(new Mesh(undefined,new MeshPhysicalMaterial({transmission: 0.3})));
        const compile = renderer.compileAsync;
        renderer.compileAsync = function (...args) {
            if (target !== initial) throw new Error('linear compile failed');
            return compile.apply(this,args);
        };
        await assert.rejects(prep([actor]), /linear compile failed/);
        checkState();
        renderer.compileAsync = compile;
        calls.length=0;
        await prep([actor]);
        assert.deepEqual(calls, [
            [true,true,ACESFilmicToneMapping,DoubleSide],
            [true,true,NoToneMapping,DoubleSide]
        ]);
        checkState();
    });
});
