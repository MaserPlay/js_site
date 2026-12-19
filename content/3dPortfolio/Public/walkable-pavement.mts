// Extracted pavement support for 2D sidewalk steering, with ChatGPT assistance.
import * as THREE from 'three';
import type { WalkableSurface } from './sidewalk-traffic.mjs';

type Triangle = { x: number; y: number; z: number; ux: number; uy: number; uz: number;
    vx: number; vy: number; vz: number; det: number; raisedApproach: boolean };
const size = 2;
const paving = /\broad_(?:sidewalk|path)\b|pedestrian stone|exposition.*paving/i;
// These authored solid decks have paving below them in the v13 city pack.
// Normal bridges and other multilevel routes keep their separate surfaces.
const solidPromenade = /project_promenades|0173.*(?:ArcadeGames|GamesM2023)/i;
// Escape From Lava's deck also lives in the v09 mesh, but the same mesh
// contains ground paths and other sites. Match the authored deck footprint
// from the south ramp foot to the west promenade; don't tag the whole mesh.
const lavaPromenadeMesh = /v09_pedestrian_connections|0173.*__v09/i;
const lavaDeck = { west: -8.45, east: -6.50, south: -47.41, north: -21.49 };
function isLavaDeck(a: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3): boolean {
    return a.x + Math.min(0, u.x, v.x) >= lavaDeck.west &&
        a.x + Math.max(0, u.x, v.x) <= lavaDeck.east &&
        a.z + Math.min(0, u.z, v.z) >= lavaDeck.south &&
        a.z + Math.max(0, u.z, v.z) <= lavaDeck.north &&
        a.y + Math.min(0, u.y, v.y) >= 0.16 &&
        a.y + Math.max(0, u.y, v.y) >= 0.22;
}
const key = (ix: number, iz: number) => ix + ',' + iz;

/** Index actual paved top faces once, never raycast the city in the animation loop. */
export function walkablePavement(city: THREE.Object3D, paths: readonly RoadEdge[]): WalkableSurface {
    const cells = new Map<string, Triangle[]>();
    if (!paths.length) return () => undefined;
    const points = paths.flatMap(path => path.points);
    const xMin = Math.min(...points.map(p => p[0])) - 24, xMax = Math.max(...points.map(p => p[0])) + 24;
    const zMin = Math.min(...points.map(p => p[2])) - 38, zMax = Math.max(...points.map(p => p[2])) + 10;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    city.updateWorldMatrix(true, true);
    city.traverse(object => {
        if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return;
        const promenade = solidPromenade.test(object.name);
        const possibleLavaDeck = lavaPromenadeMesh.test(object.name);
        const geometry = object.geometry;
        const position = geometry.getAttribute('position');
        if (!position) return;
        const index = geometry.getIndex();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (!materials.some(material => paving.test(material.name))) return;
        const groups = Array.isArray(object.material) ? geometry.groups : [{ start: 0, count: index?.count ?? position.count, materialIndex: 0 }];
        for (const { start, count, materialIndex } of groups) {
            if (!paving.test(materials[materialIndex ?? 0]?.name ?? '')) continue;
            for (let i = start; i + 2 < start + count; i += 3) {
                a.fromBufferAttribute(position, index?.getX(i) ?? i).applyMatrix4(object.matrixWorld);
                b.fromBufferAttribute(position, index?.getX(i + 1) ?? i + 1).applyMatrix4(object.matrixWorld).sub(a);
                c.fromBufferAttribute(position, index?.getX(i + 2) ?? i + 2).applyMatrix4(object.matrixWorld).sub(a);
                const det = b.x * c.z - b.z * c.x;
                if (Math.abs(det) < 1e-6) continue;
                const nx = b.y * c.z - b.z * c.y, nz = b.x * c.y - b.y * c.x;
                if (Math.hypot(nx, nz) > Math.abs(det) * 0.8) continue; // no vertical side faces
                const minX = Math.max(xMin, a.x + Math.min(0, b.x, c.x));
                const maxX = Math.min(xMax, a.x + Math.max(0, b.x, c.x));
                const minZ = Math.max(zMin, a.z + Math.min(0, b.z, c.z));
                const maxZ = Math.min(zMax, a.z + Math.max(0, b.z, c.z));
                if (minX > maxX || minZ > maxZ) continue;
                const tri = { x: a.x, y: a.y, z: a.z, ux: b.x, uy: b.y, uz: b.z,
                    vx: c.x, vy: c.y, vz: c.z, det,
                    raisedApproach: promenade || (possibleLavaDeck && isLavaDeck(a, b, c)) };
                for (let x = Math.floor(minX / size); x <= Math.floor(maxX / size); x++) {
                    for (let z = Math.floor(minZ / size); z <= Math.floor(maxZ / size); z++) {
                        const id = key(x, z);
                        const triangles = cells.get(id);
                        if (triangles) triangles.push(tri);
                        else cells.set(id, [tri]);
                    }
                }
            }
        }
    });
    return (x, z, referenceY) => {
        let surface: number | undefined;
        let lowCeiling = Infinity;
        for (const tri of cells.get(key(Math.floor(x / size), Math.floor(z / size))) ?? []) {
            const dx = x - tri.x, dz = z - tri.z;
            const u = (dx * tri.vz - dz * tri.vx) / tri.det, v = (tri.ux * dz - tri.uz * dx) / tri.det;
            if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) continue;
            const height = tri.y + u * tri.uy + v * tri.vy;
            const relativeHeight = height - referenceY;
            if (tri.raisedApproach && relativeHeight > 0.22) lowCeiling = Math.min(lowCeiling, height);
            const reach = tri.raisedApproach ? 0.22 : 0.32;
            if (Math.abs(relativeHeight) <= reach && (surface === undefined || height > surface)) surface = height;
        }
        // A lower tile is not a walking surface if it puts someone inside the deck.
        return surface !== undefined && lowCeiling - surface >= 1.85 ? surface : undefined;
    };
}
