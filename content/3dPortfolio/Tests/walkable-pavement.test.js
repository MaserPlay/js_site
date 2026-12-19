// Raised sidewalk regression, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Paved surfaces at a raised project entrance', () => {
    it('does not use a lower tile underneath the solid promenade deck', async () => {
        const THREE = await import('three');
        const { walkablePavement } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/walkable-pavement.mjs');
        const city = new THREE.Group();
        const plane = (name, x, y, width) => {
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 10), new THREE.MeshBasicMaterial());
            mesh.material.name = 'pedestrian stone';
            mesh.name = name;
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.set(x, y, 0);
            city.add(mesh);
        };
        plane('Tiles', 0, 0, 12);
        plane('FS_mesh_project_promenades002', -2, 0.82, 2);
        plane('Normal bridge', 2, 0.82, 2);
        const surface = walkablePavement(city, [{ points: [[0, 0, -5], [0, 0, 5]] }]);

        assert.equal(surface(-2, 0, 0), undefined, 'cannot enter the deck through its wall');
        assert.equal(surface(0, 0, 0), 0, 'sidewalk beside it remains available');
        assert(Math.abs(surface(-2, 0, 0.7) - 0.82) < 1e-8, 'ramp connects to the top');
        assert.equal(surface(2, 0, 0), 0, 'does not block a lower level at other bridges');
    });
});
