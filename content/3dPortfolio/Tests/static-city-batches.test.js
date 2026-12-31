// Static-city batching tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let THREE, StaticCityBatches, cityStaticBatchTile;
before(async () => {
    THREE = await import('three');
    ({ StaticCityBatches, cityStaticBatchTile } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/static-city-batches.mjs'));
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
    it('preserves established desktop/mobile defaults and exposes controlled tile comparisons',()=>{
        assert.equal(cityStaticBatchTile('',false),24);
        assert.equal(cityStaticBatchTile('',true),48);
        assert.equal(cityStaticBatchTile('city-batch-tile=32',false),32);
        assert.equal(cityStaticBatchTile('city-batch-tile=48',false),48);
        assert.equal(cityStaticBatchTile('city-batch-tile=1000',false),24);
        const {city,plant}=fixture();
        const copies=[plant(0,0),plant(0,2),plant(0,25)];
        new StaticCityBatches(city,false,48);
        const batches=city.getObjectByName('Static vegetation batches').children;
        // Fixture is translated/rotated. The first two retain the exact transform and
        // the enlarged tile can combine a third copy formerly across a 24m boundary.
        assert.equal(batches.length,1);
        assert.equal(batches[0].count,3);
        assert(copies.every(m=>!m.visible));
    });
    it('skips wholly replaced primitive groups while retaining partial groups and their original nodes',()=>{
        const {city,plant,material}=fixture();
        const a=plant(0,0),b=plant(0,2),parent=a.parent;
        const partial=new THREE.Group();city.add(partial);
        const c=new THREE.Mesh(a.geometry,material),d=new THREE.Mesh(a.geometry,new THREE.MeshStandardMaterial());
        partial.add(c,d);
        new StaticCityBatches(city,false,48);
        assert.equal(parent.visible,false);
        assert.equal(partial.visible,true);
        assert.equal(c.visible,false);
        assert.equal(d.visible,true);
        assert.deepEqual(parent.children,[a,b]);
        let visited=[];city.traverse(o=>visited.push(o));assert(visited.includes(a)&&visited.includes(b));
        visited=[];city.traverseVisible(o=>visited.push(o));assert(!visited.includes(a)&&visited.includes(d));
    });
    it('combines mobile vegetation tint variants without changing source colors', () => {
        const { city, material, plant } = fixture();
        material.color.setHex(0x224466);
        const other = material.clone();
        other.color.setHex(0x446622);
        const distinct = other.clone();
        distinct.roughness = 0.1;
        const copies = [plant(0, 0), plant(0, 2, other)];
        const singleton = plant(0, 4, distinct);
        new StaticCityBatches(city, true);
        const batches = city.getObjectByName('Static vegetation batches').children;
        assert.equal(batches.length, 1);
        assert.equal(batches[0].count, 2);
        assert.equal(batches[0].material.color.getHex(), 0xffffff);
        const color = new THREE.Color();
        for (const [i, source] of copies.entries()) {
            batches[0].getColorAt(i, color);
            assert.equal(color.getHex(), source.material.color.getHex());
            assert.equal(source.visible, false);
        }
        assert.equal(singleton.visible, true);
    });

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
});
