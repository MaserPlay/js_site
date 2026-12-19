// Regression coverage of revision-specific Blender pose data (ChatGPT-assisted).
const assert = require('node:assert/strict');

describe('Baked scooter leg pose', () => {
    it('validates every source mesh up front and moves vertices on the copy only', async () => {
        const { applyScooterPoseParts, scooterPositionHash } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/scooter-rider-pose.mjs');
        const { BufferGeometry, Float32BufferAttribute, Group, Mesh } = await import('three');
        const originalGeometry = new BufferGeometry();
        const originalPosition = new Float32BufferAttribute([0, 0, 0, 0, 0.75, 0, 0.1, 0.8, 0], 3);
        originalGeometry.setAttribute('position', originalPosition);
        originalGeometry.computeVertexNormals();
        const positionBytes = Buffer.alloc(8);
        positionBytes.writeUInt16LE(1, 0);
        positionBytes.writeInt16LE(0, 2);
        positionBytes.writeInt16LE(7500, 4);
        positionBytes.writeInt16LE(1800, 6);
        const entry = { name: 'leg', count: 3, hash: scooterPositionHash(originalPosition), data: positionBytes.toString('base64') };
        const leg = new Mesh(originalGeometry);
        leg.name = entry.name;
        const copy = leg.clone(), person = new Group();
        person.add(copy);

        assert.equal(applyScooterPoseParts(person, [entry, { ...entry, name: 'absent' }]), false);
        assert.equal(applyScooterPoseParts(person, [{ ...entry, hash: entry.hash ^ 1 }]), false);
        assert.equal(applyScooterPoseParts(person, [{ ...entry, data: 'invalid!' }]), false);
        assert.strictEqual(copy.geometry, originalGeometry);
        const secondBytes = Buffer.from(positionBytes);
        secondBytes.writeUInt16LE(2, 0);
        secondBytes.writeInt16LE(1000, 2);
        secondBytes.writeInt16LE(8000, 4);
        secondBytes.writeInt16LE(-2300, 6);
        const second = { ...entry, data: secondBytes.toString('base64') };
        assert.equal(applyScooterPoseParts(person, [entry, second]), true);
        assert.notStrictEqual(copy.geometry, originalGeometry);
        const result = copy.geometry.getAttribute('position');
        assert.equal(originalPosition.getZ(1), 0);
        assert.equal(result.getZ(0), 0);
        assert(Math.abs(result.getZ(1) - 0.18) < 1e-6);
        assert(Math.abs(result.getZ(2) + 0.23) < 1e-6);
    });
});
