// ChatGPT-assisted regressions for FPS-driven quality and shadow changes.
const assert = require('node:assert/strict');

describe('City graphics quality', () => {
    let T, api, Shadow;
    before(async () => {
        T = await import('three');
        api = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-quality.mjs');
        ({CityShadowMap: Shadow} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-shadows.mjs'));
    });

    function run(subject, start, duration, fps, automatic = true, target = 60) {
        const tiers = [];
        for (let t = start, end = start + duration; t < end; t += 1000 / fps) {
            if (subject.sample(t, true, automatic, target)) tiers.push(subject.tier);
        }
        return tiers;
    }

    it('preserves desktop resolution until it has tried cheaper shadows and then no shadows', () => {
        for (const [dpr,scale] of [[1,1],[1.5,1.5],[3,2]]) {
            const [full,cheap,off,scaled] = [0,1,2,3].map(tier => api.cityGraphicsForTier(api.defaultCityGraphics,tier,dpr));
            assert.deepEqual([full.scale, full.shadowHz, full.shadowSize, full.shadowRange], [scale,60,2048,55]);
            assert.deepEqual([cheap.scale, cheap.shadowHz, cheap.shadowSize, cheap.shadowRange], [scale,10,1024,38]);
            assert.equal(off.scale, scale);
            assert.equal(off.shadows, false);
            assert.equal(scaled.scale, .85);
        }
        assert.deepEqual(run(new api.CityQualityGovernor(),0,18000,47),[1,2,3,4]);
    });

    it('uses adaptive desktop refraction by default with explicit rollback and comparison switches',()=>{
        assert.equal(api.cityDesktopGlassExperiment(''),'adaptive');
        assert.equal(api.cityDesktopGlassExperiment('city-glass=cheap'),'force');
        assert.equal(api.cityDesktopGlassExperiment('city-desktop-glass=1'),'adaptive');
        assert.equal(api.cityDesktopGlassExperiment('city-desktop-glass=0'),undefined);
    });
    it('aims for 60 FPS in desktop visitor Auto and 30 on mobile, honoring debug overrides',()=>{
        assert.equal(api.cityQualityTarget(false),60);
        assert.equal(api.cityQualityTarget(true),30);
        assert.equal(api.cityQualityTarget(false,'30'),30);
        assert.equal(api.cityQualityTarget(true,'60'),60);
    });
    it('starts mobile Auto below native DPR and reduces the cost of glass, lights and shadows', () => {
        const tiers = [0, 1, 2, 3, 4].map(tier => api.cityGraphicsForTier(
            {...api.defaultCityGraphics}, tier, 3, true));
        assert.deepEqual(tiers.map(g => g.scale), [.9, .9, .9, .65, .5]);
        assert.deepEqual(tiers.map(g => g.transmissionScale), [.5, .5, .5, .4, .4]);
        assert.deepEqual(tiers.map(g => g.streetLightLimit), [4, 4, 4, 4, 4]);
        assert.equal(tiers[0].shadowSize, 512);
        assert.equal(tiers[2].shadows, false);
    });

    it('adapts under 30 FPS promptly on mobile without degrading a stable 30 FPS', () => {
        const slow = new api.CityQualityGovernor(true);
        assert.deepEqual(run(slow, 0, 12000, 24, true, 30), [1, 2, 3, 4]);
        const steady = new api.CityQualityGovernor(true);
        assert.deepEqual(run(steady, 0, 10000, 30, true, 30), []);
    });

    it('skips to no shadows under severe pressure, then lowers resolution only if necessary', () => {
        for (const fps of [10, 30]) {
            const g = new api.CityQualityGovernor();
            assert.deepEqual(run(g, 0, 22000, fps), [2, 3, 4]);
            assert.ok(Math.abs(g.stats.fps - fps) < .1);
        }
    });

    it('does not degrade at a stable 60 or 200 FPS, nor at target 30 on a 30 FPS panel', () => {
        for (const [fps, goal] of [[60,60],[200,60],[30,30]]) {
            const g = new api.CityQualityGovernor();
            assert.deepEqual(run(g, 0, 18000, fps, true, goal), []);
            assert.equal(g.tier, 0);
        }
    });

    it('ignores a single stall for quality decisions but reports its duration', () => {
        const g = new api.CityQualityGovernor();
        run(g, 0, 900, 60);
        assert.equal(g.sample(3300, true, true, 60), false);
        assert.ok(g.stats.maxMs > 2200);
        assert.deepEqual(run(g, 3317, 10000, 60), []);
    });

    it('drops no tiers in Manual; time spent in the background is not a frame', () => {
        const g = new api.CityQualityGovernor();
        assert.deepEqual(run(g, 0, 12000, 10, false), []);
        g.sample(13000, false, true, 60);
        assert.deepEqual(run(g, 40000, 5000, 60), []);
        assert.ok(g.stats.maxMs < 18);
    });

    it('waits for stable recovery instead of immediately raising quality', () => {
        const g = new api.CityQualityGovernor();
        assert.deepEqual(run(g, 0, 4600, 47), [1]);
        assert.deepEqual(run(g, 4600, 18000, 60), []);
        assert.deepEqual(run(g, 22600, 12000, 60), [0]);
    });

    it('backs off after a quality recovery trial causes another slowdown', () => {
        const g = new api.CityQualityGovernor();
        assert.deepEqual(run(g, 0, 5000, 47), [1]);
        assert.deepEqual(run(g, 5000, 26000, 60), [0]);
        assert.deepEqual(run(g, 31000, 5000, 47), [1]);
        assert.deepEqual(run(g, 36000, 40000, 60), []);
        assert.deepEqual(run(g, 76000, 19000, 60), [0]);
    });

    it('does not change light intensity choices when Auto lowers the shadows', () => {
        const current = { ...api.defaultCityGraphics, street: .35, ambient: 1.4 };
        const preset = api.cityGraphicsForTier(current, 4);
        assert.equal(preset.street, .35);
        assert.equal(preset.ambient, 1.4);
        assert.equal(preset.shadows, false);
        assert.equal(api.cityGraphicsForTier({...current, shadows: false}, 0).shadows, false);
    });

    it('balances night lighting against the actual shadow map and explains automatic reductions',()=>{
        const opts={...api.defaultCityGraphics};
        const lights=api.cityNightLightLevels(opts);
        assert.ok(Math.abs(lights.ambient-.36)<1e-8);
        assert.ok(Math.abs(lights.moon-.68)<1e-8);
        assert.deepEqual(api.cityNightLightLevels({...opts,shadows:false}),{ambient:.55,moon:.36});
        assert.deepEqual(api.cityNightLightLevels({...opts,shadowStrength:0}),{ambient:.55,moon:.36});
        const adjusted=api.cityNightLightLevels({...opts,moon:1.5,ambient:.5});
        assert.ok(Math.abs(adjusted.moon-1.02)<1e-8);
        assert.ok(Math.abs(adjusted.ambient-.18)<1e-8);
        assert.equal(api.cityShadowStatus(opts,true,true),'Тени: включены');
        assert.match(api.cityShadowStatus({...opts,shadows:false},true,true),/автоматически/);
        assert.equal(api.cityShadowStatus({...opts,shadows:false},false,false),'Shadows: off');
    });

    it('changes shadow map cadence, coverage and resolution without changing shader cast flags', () => {
        const scene = new T.Scene();
        const moon = new T.DirectionalLight();
        scene.add(moon);
        const shadows = new Shadow(scene, moon);
        moon.shadow.map = new T.WebGLRenderTarget(1024, 1024);
        try {
            shadows.setQuality({...api.defaultCityGraphics, shadows: false, shadowSize: 512, shadowRange: 24});
            assert.equal(moon.castShadow, true);
            assert.equal(moon.shadow.intensity, 0);
            assert.equal(moon.shadow.needsUpdate, false);
            assert.equal(moon.shadow.mapSize.x, 512);
            assert.equal(moon.shadow.camera.right, 24);
            const now = performance.now() + 1000;
            shadows.update(new T.Vector3(), now);
            assert.equal(moon.shadow.needsUpdate, false);
            shadows.setQuality({...api.defaultCityGraphics, shadowHz: 5});
            assert.equal(moon.shadow.needsUpdate, true);
            shadows.update(new T.Vector3(), now);
            moon.shadow.needsUpdate = false;
            shadows.update(new T.Vector3(), now + 100);
            assert.equal(moon.shadow.needsUpdate, false);
            shadows.update(new T.Vector3(), now + 205);
            assert.equal(moon.shadow.needsUpdate, true);
        } finally {
            moon.shadow.map.dispose();
        }
    });
});
