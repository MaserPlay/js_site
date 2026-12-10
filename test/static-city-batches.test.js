// Static-city batching tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let THREE, StaticCityBatches;
before(async () => {
    THREE = await import('three');
    ({ StaticCityBatches } = await import('../node_modules/.city-tests/content/3dPortfolio/static-city-batches.mjs'));
});

function fixture() {
    const city = new THREE.Group();
    city.position.set(12, 4, 0);
    const parent = new THREE.Group();
    parent.rotation.y = Math.PI / 2;
    city.add(parent);
    const geometry = new THREE.BoxGeometry(2, 2, 2);
    const material = new THREE.MeshStandardMaterial();
    material.name = 'Test / road_trunk';
    function plant(x, z, mat = material) {
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.position.set(x, 0, z);
        parent.add(mesh);
        return mesh;
    }
    return { city, material, plant };
}

describe('Static city batches', () => {
    it('combines only compatible copies in each tile and preserves world transforms', () => {
        const { city, material, plant } = fixture();
        const copies = [plant(0, 0), plant(0, 2), plant(0, 45), plant(0, 47)];
        const extraMaterial = material.clone();
        const singleton = plant(0, 4, extraMaterial);
        const transparent = material.clone();
        transparent.transparent = true;
        const transparentPlants = [plant(0, 5, transparent), plant(0, 6, transparent)];
        const mirrored = plant(0, 7);
        mirrored.scale.x = -1;
        city.updateWorldMatrix(true, true);

        new StaticCityBatches(city);
        const meshes = city.getObjectByName('Static vegetation batches').children;
        assert.deepEqual(meshes.map(mesh => mesh.count), [2, 2]);
        assert(meshes.every(mesh => mesh.frustumCulled && mesh.boundingSphere));
        city.updateWorldMatrix(true, true);
        const matrix = new THREE.Matrix4();
        for (const [tile, mesh] of meshes.entries()) {
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, matrix);
                matrix.premultiply(mesh.matrixWorld);
                matrix.elements.forEach((value, j) => assert(Math.abs(value - copies[tile * 2 + i].matrixWorld.elements[j]) < 1e-5));
            }
        }
        assert(copies.every(mesh => !mesh.visible));
        assert([singleton, mirrored, ...transparentPlants].every(mesh => mesh.visible));
    });

    it('uses the nearest edge of the bounds in XZ and restores batches when the camera moves', () => {
        const { city, material, plant } = fixture();
        material.fog = false;
        plant(0, 0); plant(0, 2);
        const withFog = material.clone();
        withFog.fog = true;
        plant(0, 45, withFog); plant(0, 47, withFog);
        const batches = new StaticCityBatches(city);
        const [clear, fogged] = city.getObjectByName('Static vegetation batches').children;
        batches.updateFog(new THREE.Vector3(50, 900, 0), 6);
        assert.equal(fogged.visible, true); // the near edge is 6 m away, even if its center isn't
        batches.updateFog(new THREE.Vector3(49, 0, 0), 6);
        assert.equal(fogged.visible, true); // leave a metre of margin
        batches.updateFog(new THREE.Vector3(48, 0, 0), 6);
        assert.equal(fogged.visible, false);
        assert.equal(clear.visible, true);
        batches.updateFog(new THREE.Vector3(52, 0, 0));
        assert.equal(fogged.visible, true);
    });
});
