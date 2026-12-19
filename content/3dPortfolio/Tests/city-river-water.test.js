// River material regression checks, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('City river water', () => {
    it('reuses the exported river geometry and leaves other materials alone', async () => {
        const THREE = await import('three');
        const { applyCityRiverWater } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-river-water.mjs');
        const city = new THREE.Group();
        const source = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, transmission: 0.38 });
        source.name = 'Cyber River / River axes temporary / river_water';
        const unrelated = new THREE.MeshStandardMaterial({ name: 'river_bank' });
        const geometry = new THREE.BoxGeometry(28, 0.05, 50);
        const a = new THREE.Mesh(geometry, source);
        const b = new THREE.Mesh(geometry, source);
        a.position.x = b.position.x = -72;
        const bank = new THREE.Mesh(geometry, unrelated);
        city.add(a, b, bank);

        applyCityRiverWater(city);
        assert.strictEqual(a.geometry, geometry);
        assert.strictEqual(bank.material, unrelated);
        assert.strictEqual(a.material, b.material);
        assert.strictEqual(a.material.side, THREE.DoubleSide);
        assert.equal(a.material.transparent, false);
        assert.equal(a.material.fog, true);
        assert.equal(a.material.glslVersion, THREE.GLSL3);
        assert.deepEqual(a.material.uniforms.riverAcrossX.value.toArray(), [-72, 14]);
        assert.match(a.material.fragmentShader, /out vec4 riverColor;/);
        for (const binding of ['vRiverWorld', 'vRiverEye', 'riverTime', 'riverAcrossX', 'riverColor']) {
            assert.match(a.material.fragmentShader, new RegExp('\\b' + binding + '\\b'));
        }
        assert.doesNotMatch(a.material.fragmentShader, /\bsurfaceHash\b|\bsurfaceField\b/);
        assert.doesNotMatch(a.material.fragmentShader, /#version/);
        assert.match(a.material.fragmentShader, /#include <fog_fragment>/);
        a.material.onBeforeRender();
        assert.ok(a.material.uniforms.riverTime.value >= 0);
        assert.equal(a.material.uniformsNeedUpdate, true);

        const installed = a.material;
        applyCityRiverWater(city);
        assert.strictEqual(a.material, installed);
    });
});
