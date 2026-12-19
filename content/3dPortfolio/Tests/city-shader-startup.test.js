// GPU startup preflight: exact passes and no leaked renderer state. ChatGPT-assisted.
const assert = require('node:assert/strict');

describe('City shader startup preflight', () => {
    let T, warm, CityShadowMap;
    before(async () => {
        T = await import('three');
        ({prepareCityPrograms: warm} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-shader-startup.mjs'));
        ({CityShadowMap} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-shadows.mjs'));
    });

    function sample(parallel = true, multisample = false) {
        const scene = new T.Scene();
        const glass = new T.MeshPhysicalMaterial({transmission:.6, side:T.DoubleSide});
        const opaque = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
        const surface = new T.Mesh(new T.BoxGeometry(), glass);
        const camera = new T.PerspectiveCamera();
        scene.add(opaque,surface);
        const moon = new T.DirectionalLight();
        scene.add(moon);
        new CityShadowMap(scene,moon);
        const passes = [];
        const oldTarget = new T.WebGLRenderTarget(60,60);
        let target = oldTarget;
        const renderer = {
            shadowMap: {enabled:false}, toneMapping:T.ACESFilmicToneMapping,
            extensions: {has(name) {return name === 'KHR_parallel_shader_compile' ? parallel : multisample;}},
            getRenderTarget: () => target,
            getActiveCubeFace: () => 2,
            getActiveMipmapLevel: () => 3,
            setRenderTarget(obj) {target=obj;},
            compileAsync(root, _camera, reference) {
                const unique = [];
                root.traverse(o=>{if(o.isMesh)unique.push(o);});
                passes.push({main:target===oldTarget,toneMapping:this.toneMapping,
                    side:glass.side, unique, reference, shadows:this.shadowMap.enabled});
                return Promise.resolve(root);
            },
        };
        return {scene, glass, opaque, surface, camera, passes, renderer, oldTarget};
    }

    it('prepares the shadows, screen, glass buffer and accurate back faces before the first full draw', async () => {
        const {scene,glass,opaque,surface,camera,passes,renderer,oldTarget} = sample();
        let yields = 0;
        await warm(renderer,scene,camera, async()=>{ yields++; });
        assert.equal(yields,3);
        assert.equal(passes.length,3);
        assert.deepEqual(passes.map(p=>[p.main,p.side,p.shadows]),[
            [true,T.DoubleSide,true],[false,T.DoubleSide,true],[false,T.BackSide,true]
        ]);
        assert.deepEqual(passes[2].unique,[surface]);
        assert.equal(passes[2].toneMapping,T.NoToneMapping);
        assert.equal(passes[2].reference,scene);
        assert(opaque.castShadow);
        assert.equal(glass.side,T.DoubleSide);
        assert.equal(renderer.getRenderTarget(),oldTarget);
        assert.equal(renderer.toneMapping,T.ACESFilmicToneMapping);
    });

    it('does not warm unsupported WebGL or the redundant multisampled back-face pass', async () => {
        for (const [parallel,multi,expected] of [[false,false,0],[true,true,2]]) {
            const {scene,camera,passes,renderer} = sample(parallel,multi);
            await warm(renderer,scene,camera,async()=>{});
            assert.equal(passes.length,expected);
        }
    });

    it('restores material and render target if preflight throws', async () => {
        const {scene,glass,camera,passes,renderer,oldTarget} = sample();
        const call = renderer.compileAsync;
        renderer.compileAsync = function (...args) {
            void call.apply(this,args);
            if(passes.at(-1).side===T.BackSide) throw Error('test compile error');
            return Promise.resolve(args[0]);
        };
        await assert.rejects(warm(renderer,scene,camera,async()=>{}),/test compile error/);
        assert.equal(glass.side,T.DoubleSide);
        assert.equal(renderer.getRenderTarget(),oldTarget);
        assert.equal(renderer.toneMapping,T.ACESFilmicToneMapping);
    });
});
