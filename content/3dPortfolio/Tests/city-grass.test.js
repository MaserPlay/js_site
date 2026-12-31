// Astra lawn integration regressions, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Astra city grass', () => {
    it('reuses one grass material for tagged lawn meshes and preserves light, shadow and paving', async () => {
        const T = await import('three');
        const { applyCityGrass, isCityLawn } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-grass.mjs');
        const city = new T.Group(), g = new T.PlaneGeometry();
        const lawn = new T.MeshStandardMaterial({ name: 'Exposition / textured lawn / 2 metre tile', roughness: .9 });
        const path = new T.MeshStandardMaterial({ name: 'Cyber Road / park / road_path' });
        const soil = new T.MeshStandardMaterial({ name: 'Not an audited road / road_grass' });
        const untagged = lawn.clone(), unknown = lawn.clone();
        const map = new T.Texture();
        lawn.map = map;
        for (const m of [lawn, path, soil, unknown]) m.userData.city_v20_grass = true;
        unknown.name = 'Exposition / lawn blades';
        for (const name of ['green cycle loop','tree boulevard']) {
            const m = lawn.clone();
            m.name = 'Cyber Road / v12 • ' + name + ' / road_grass';
            assert.ok(isCityLawn(m));
        }
        const casts = new T.Mesh(g, lawn), copy = new T.InstancedMesh(g, lawn, 1);
        casts.castShadow = true;
        copy.receiveShadow = true;
        const other = [path, soil, untagged, unknown, [path, lawn]].map(m => new T.Mesh(g, m));
        const light = new T.DirectionalLight();
        light.castShadow = true;
        light.shadow.mapSize.set(512, 512);
        city.add(casts, copy, light, ...other);
        applyCityGrass(city);
        assert.notStrictEqual(casts.material, lawn);
        assert.equal(casts.material, copy.material);
        assert.equal(casts.material.map, map);
        assert.equal(casts.material.roughness, 1);
        assert.equal(lawn.roughness, .9);
        assert.equal(casts.geometry, g);
        assert.equal(casts.castShadow, true);
        assert.equal(copy.receiveShadow, true);
        assert.equal(light.castShadow, true);
        assert.deepEqual(light.shadow.mapSize.toArray(), [512, 512]);
        assert.deepEqual(other.map(m => m.material), [path, soil, untagged, unknown, [path, lawn]]);
        applyCityGrass(city);
        assert.equal(casts.material, copy.material);
        const shader = { ...T.ShaderLib.standard };
        casts.material.onBeforeCompile(shader);
        assert.match(shader.vertexShader, /lawnPoint=instanceMatrix\*lawnPoint/);
        assert.match(shader.vertexShader, /lawnXZ=\(modelMatrix\*lawnPoint\)\.xz/);
        assert.match(shader.fragmentShader, /textureLod\(map, vMapUv, 12\.\)/);
        assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= mix/);
        assert.match(shader.fragmentShader, /if\(tuftWeight>0\.\)tuft=lawnNoise/);
        assert.match(shader.fragmentShader, /if\(speckWeight>0\.\)speck=lawnNoise/);
        assert.match(shader.fragmentShader, /#include <lights_fragment_begin>/);
        assert.match(shader.fragmentShader, /#include <shadowmap_pars_fragment>/);
    });

    it('applies the lawn through the real city asset loader, not to project models', async () => {
        const T = await import('three');
        const { loadCityAssets } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-assets.mjs');
        const make = () => {
            const m = new T.Mesh(new T.PlaneGeometry(), new T.MeshStandardMaterial({ name: 'Exposition / textured lawn / 2 metre tile' }));
            m.material.userData.city_v20_grass = true;
            return m;
        };
        const cityLawn = make(), projectLawn = make();
        const cityBase = cityLawn.material, projectBase = projectLawn.material;
        const group = o => { const g = new T.Group(); g.add(o); return g; };
        const city = group(cityLawn), project = group(projectLawn);
        const assets = await loadCityAssets('pack', async url => ({
            scene: url.endsWith('/city.glb') ? city : url.endsWith('/project.glb') ? project : new T.Group(),
        }), {
            readJson: async url => url.endsWith('/building-catalog.json')
                ? { models: [{ id: 'example', technical_name: 'example', url: 'project.glb' }] } : {},
        });
        assert.equal(assets.cityModel.scene, city);
        assert.notStrictEqual(cityLawn.material, cityBase);
        assert.strictEqual(projectLawn.material, projectBase);
    });
});
