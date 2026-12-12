// River strip subdivision for the flat Blender export, developed with ChatGPT assistance.
import * as THREE from 'three';

const acrossSteps = 8; // Same count for each row so adjoining strips cannot crack.
const maximumAlongSteps = 2;
const maximumStrips = 1024;
export const maxRiverLift = 0.24; // Sum of the vertex shader's maximum wave amplitudes, in metres.
export const riverBankAttribute = 'riverBankCoordinate';

/** Add an interior grid to the exported upstream/downstream quad strips only. */
export function subdivideRiverStrips(source: THREE.BufferGeometry, world: THREE.Matrix4): THREE.BufferGeometry | undefined {
    const oldIndex = source.index;
    const position = source.getAttribute('position');
    const attributes = Object.entries(source.attributes);
    if (!oldIndex || !position || position.itemSize !== 3 || source.getAttribute(riverBankAttribute) ||
        source.groups.length || Object.keys(source.morphAttributes).length ||
        source.drawRange.start !== 0 || source.drawRange.count < oldIndex.count ||
        oldIndex.count % 6 || !oldIndex.count || oldIndex.count / 6 > maximumStrips ||
        attributes.some(([, a]) => a.count !== position.count || a.itemSize > 4)) return;

    const corners = Array.from({ length: 4 }, () => new THREE.Vector3());
    const strips: { indices: number[]; along: number }[] = [];
    let vertexCount = 0;
    let indexCount = 0;
    for (let i = 0; i < oldIndex.count; i += 6) {
        const [a, b, c, secondA, secondC, d] = Array.from({ length: 6 }, (_, k) => oldIndex.getX(i + k));
        const indices = [a!, b!, c!, d!];
        if (a !== secondA || c !== secondC || new Set(indices).size !== 4 ||
            indices.some(index => index >= position.count || index < 0)) return;
        indices.forEach((index, j) => corners[j]!.fromBufferAttribute(position, index).applyMatrix4(world));
        const [left0, right0, right1, left1] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
        if (!(right0.x - left0.x > 1 && right1.x - left1.x > 1) ||
            Math.abs(left0.z - right0.z) > 0.05 || Math.abs(left1.z - right1.z) > 0.05 ||
            Math.abs(left0.z - left1.z) < 0.05 ||
            corners.some(v => !Number.isFinite(v.y) || Math.abs(v.y - left0.y) > 0.02)) return;
        const edgeLength = Math.max(left0.distanceTo(left1), right0.distanceTo(right1));
        const along = Math.ceil(edgeLength / 3.25);
        if (!Number.isFinite(edgeLength) || along > maximumAlongSteps) return;
        vertexCount += (acrossSteps + 1) * (along + 1);
        indexCount += acrossSteps * along * 6;
        strips.push({ indices, along });
    }

    const result = new THREE.BufferGeometry();
    result.name = source.name + ' (water grid)';
    const outputs = attributes.map(([name, attribute]) =>
        ({ name, attribute, data: new Float32Array(vertexCount * attribute.itemSize) }));
    const bank = new Float32Array(vertexCount);
    const TriIndex = vertexCount > 65535 ? Uint32Array : Uint16Array;
    const triangles = new TriIndex(indexCount);
    const weights = [0, 0, 0, 0];
    let written = 0;
    let index = 0;

    for (const { indices, along } of strips) {
        const base = written;
        for (let row = 0; row <= along; row++) {
            const v = row / along;
            for (let col = 0; col <= acrossSteps; col++) {
                const u = col / acrossSteps;
                bank[written] = 2 * u - 1;
                weights[0] = (1 - u) * (1 - v);
                weights[1] = u * (1 - v);
                weights[2] = u * v;
                weights[3] = (1 - u) * v;
                for (const { attribute, data } of outputs) {
                    for (let component = 0; component < attribute.itemSize; component++) {
                        let value = 0;
                        for (let j = 0; j < 4; j++) value += weights[j]! * attribute.getComponent(indices[j]!, component);
                        data[written * attribute.itemSize + component] = value;
                    }
                }
                written++;
                if (row === along || col === acrossSteps) continue;
                const a = base + row * (acrossSteps + 1) + col;
                const b = a + 1;
                const d = a + acrossSteps + 1;
                triangles.set([a, b, d + 1, a, d + 1, d], index);
                index += 6;
            }
        }
    }
    for (const { name, attribute, data } of outputs) result.setAttribute(name, new THREE.BufferAttribute(data, attribute.itemSize));
    result.setAttribute(riverBankAttribute, new THREE.BufferAttribute(bank, 1));
    result.setIndex(new THREE.BufferAttribute(triangles, 1));
    result.computeBoundingBox();
    result.computeBoundingSphere();
    // World-Y movement may not be the mesh's local Y. Pad culling bounds in local space.
    const up = new THREE.Vector3(0, maxRiverLift, 0)
        .applyMatrix3(new THREE.Matrix3().setFromMatrix4(world).invert());
    result.boundingBox?.expandByVector(up.clone().set(Math.abs(up.x), Math.abs(up.y), Math.abs(up.z)));
    if (result.boundingSphere) result.boundingSphere.radius += up.length();
    return result;
}
