// Use triangle interpolation on the moving water mesh, developed with ChatGPT assistance.
import * as THREE from 'three';
import { riverBoatNavigationZ } from './river-boat-route.mjs';
import { riverBankAttribute } from './river-wave-geometry.mjs';

const tile = 5;
type Vertex = { point: THREE.Vector3; bank: number };
type Triangle = { a: Vertex; b: Vertex; c: Vertex; inverse: number };
type Lift = (point: THREE.Vector3, bank: number, eye: THREE.Vector3, seconds: number) => number;

// Cache only triangles inside the two navigable reaches; no whole-river raycasts per frame.
export function riverBoatSurface(surfaces: THREE.Mesh[], lift: Lift) {
    const rows = new Map<number, Map<number, Triangle[]>>();
    for (const mesh of surfaces) {
        const position = mesh.geometry.getAttribute('position');
        const banks = mesh.geometry.getAttribute(riverBankAttribute);
        const indices = mesh.geometry.index;
        if (!position || !banks || !indices) continue;
        mesh.updateWorldMatrix(true, false);
        const vertices = Array.from({ length: position.count }, (_, i): Vertex => ({
            point: new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
            bank: banks.getX(i),
        }));
        for (let i = 0; i < indices.count; i += 3) {
            const a = vertices[indices.getX(i)], b = vertices[indices.getX(i + 1)], c = vertices[indices.getX(i + 2)];
            const xs = [a.point.x, b.point.x, c.point.x], zs = [a.point.z, b.point.z, c.point.z];
            if (Math.max(...zs) < riverBoatNavigationZ[0] || Math.min(...zs) > riverBoatNavigationZ[1]) continue;
            const determinant = (b.point.x - a.point.x) * (c.point.z - a.point.z) -
                (c.point.x - a.point.x) * (b.point.z - a.point.z);
            if (Math.abs(determinant) < 1e-9) continue;
            const tri = { a, b, c, inverse: 1 / determinant };
            for (let row = Math.floor(Math.min(...zs) / tile); row <= Math.floor(Math.max(...zs) / tile); row++) {
                let columns = rows.get(row);
                if (!columns) rows.set(row, columns = new Map());
                for (let col = Math.floor(Math.min(...xs) / tile); col <= Math.floor(Math.max(...xs) / tile); col++) {
                    const list = columns.get(col);
                    if (list) list.push(tri);
                    else columns.set(col, [tri]);
                }
            }
        }
    }
    return (x: number, z: number, eye: THREE.Vector3, seconds: number): number | undefined => {
        const list = rows.get(Math.floor(z / tile))?.get(Math.floor(x / tile));
        if (!list) return;
        for (const { a, b, c, inverse } of list) {
            const px = x - a.point.x, pz = z - a.point.z;
            const wb = (px * (c.point.z - a.point.z) - (c.point.x - a.point.x) * pz) * inverse;
            const wc = ((b.point.x - a.point.x) * pz - px * (b.point.z - a.point.z)) * inverse;
            const wa = 1 - wb - wc;
            if (Math.min(wa, wb, wc) < -1e-7) continue;
            return wa * (a.point.y + lift(a.point, a.bank, eye, seconds)) +
                wb * (b.point.y + lift(b.point, b.bank, eye, seconds)) +
                wc * (c.point.y + lift(c.point, c.bank, eye, seconds));
        }
    };
}
