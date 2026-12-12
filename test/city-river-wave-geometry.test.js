// Vertical river geometry regression tests, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');

describe('City river wave geometry', () => {
    it('subdivides only water strips, preserves UVs and joins equally sampled banks', async () => {
        const T = await import('three');
        const { applyCityRiverWater } = await import('../node_modules/.city-tests/content/3dPortfolio/city-river-water.mjs');
        const original = new T.BufferGeometry();
        original.setAttribute('position', new T.Float32BufferAttribute([
            0,0,5, 28,0,5, 28,0,0, 0,0,0,
            0,0,0, 28,0,0, 28,0,-1, 0,0,-1,
        ], 3));
        original.setAttribute('uv', new T.Float32BufferAttribute([
            0,0, 1,0, 1,0.5, 0,0.5,
            0,0.5, 1,0.5, 1,1, 0,1,
        ], 2));
        original.setIndex([0,1,2,0,2,3, 4,5,6,4,6,7]);
        const city = new T.Group();
        const water = new T.Mesh(original, new T.MeshPhysicalMaterial({ name: 'River / river_water' }));
        const bank = new T.Mesh(original, new T.MeshStandardMaterial({ name: 'River / river_bank' }));
        city.add(water, bank);
        applyCityRiverWater(city);
        assert.notStrictEqual(water.geometry, original);
        assert.strictEqual(bank.geometry, original);
        assert.equal(original.getAttribute('position').count, 8);
        assert.equal(water.geometry.index.count, (16 + 8) * 6);
        const position = water.geometry.getAttribute('position');
        const across = water.geometry.getAttribute('riverBankCoordinate');
        const uv = water.geometry.getAttribute('uv');
        assert.equal(position.count, 45);
        for (let col = 0; col < 9; col++) {
            const a = 18 + col;
            const b = 27 + col;
            assert.equal(position.getX(a), position.getX(b));
            assert.equal(position.getZ(a), position.getZ(b));
            assert.equal(across.getX(a), across.getX(b));
            assert.equal(uv.getX(a), col / 8);
            assert.equal(uv.getY(a), 0.5);
        }
        assert.deepEqual([across.getX(0), across.getX(4), across.getX(8)], [-1, 0, 1]);
        assert.equal(water.geometry.boundingBox.max.y, 0.24);
        assert.equal(water.geometry.boundingBox.min.y, -0.24);
        assert.equal(water.material.defines.RIVER_VERTICAL_WAVES, 1);
        assert.match(water.material.vertexShader, /world\.y \+= riverLift/);
        assert.match(water.material.vertexShader, /sho?re \* farFade/);
        assert.match(water.material.vertexShader, /downstream = world\.z - riverTime/);
    });

    it('fits the actual v13 river mesh within the vertex and triangle budget', async () => {
        const T = await import('three');
        const { subdivideRiverStrips } =
            await import('../node_modules/.city-tests/content/3dPortfolio/river-wave-geometry.mjs');
        const fd = fs.openSync('content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/city.glb', 'r');
        try {
            const read = (size, offset) => {
                const data = Buffer.alloc(size);
                assert.equal(fs.readSync(fd, data, 0, size, offset), size);
                return data;
            };
            const jsonSize = read(4, 12).readUInt32LE();
            const glb = JSON.parse(read(jsonSize, 20).toString('utf8'));
            const water = glb.meshes.flatMap(m => m.primitives)
                .find(p => glb.materials[p.material]?.name.endsWith('/ river_water'));
            assert.ok(water);
            const binaryOffset = 28 + jsonSize;
            const fromAccessor = (id, TypedArray, expectedType) => {
                const accessor = glb.accessors[id];
                const view = glb.bufferViews[accessor.bufferView];
                assert.equal(accessor.type, expectedType);
                assert.equal(view.byteStride, undefined);
                assert.equal(accessor.byteOffset ?? 0, 0);
                const raw = read(view.byteLength, binaryOffset + view.byteOffset);
                return new TypedArray(raw.buffer, raw.byteOffset, raw.byteLength / TypedArray.BYTES_PER_ELEMENT);
            };
            const source = new T.BufferGeometry();
            source.setAttribute('position', new T.BufferAttribute(fromAccessor(water.attributes.POSITION, Float32Array, 'VEC3'), 3));
            source.setIndex(new T.BufferAttribute(fromAccessor(water.indices, Uint16Array, 'SCALAR'), 1));
            const result = subdivideRiverStrips(source, new T.Matrix4());
            assert.ok(result);
            assert.ok(result.getAttribute('position').count < 15000);
            assert.ok(result.index.count / 3 < 17000);
            assert.ok(result.index.count > source.index.count);
            const originalPositions = source.getAttribute('position');
            const finalPositions = result.getAttribute('position');
            const before = new T.Box3().setFromBufferAttribute(originalPositions);
            const after = new T.Box3().setFromBufferAttribute(finalPositions);
            assert.deepEqual(after.min.toArray(), before.min.toArray());
            assert.deepEqual(after.max.toArray(), before.max.toArray());
            console.log('v13 river geometry: ' + originalPositions.count + ' to ' + finalPositions.count +
                ' vertices; ' + source.index.count / 3 + ' to ' + result.index.count / 3 + ' triangles');
        } finally {
            fs.closeSync(fd);
        }
    });
});
