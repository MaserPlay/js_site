// Apply only the matched mesh revision of the Blender-pose vertex bake (ChatGPT-assisted).
import * as THREE from 'three';
import { scooterLegGeometry } from './scooter-leg-geometry.mjs';
import { scooterArmGeometry } from './scooter-arm-geometry.mjs';

export type ScooterPosePart = { name: string; count: number; hash: number; data: string };

export function scooterPositionHash(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number {
    let hash = 2166136261;
    for (let i = 0; i < position.count; i++) {
        hash = Math.imul(hash ^ Math.round(position.getX(i) * 1e5), 16777619);
        hash = Math.imul(hash ^ Math.round(position.getY(i) * 1e5), 16777619);
        hash = Math.imul(hash ^ Math.round(position.getZ(i) * 1e5), 16777619);
    }
    return hash >>> 0;
}

export function applyScooterPoseParts(person: THREE.Object3D, parts: readonly ScooterPosePart[]): boolean {
    const replacements: { mesh: THREE.Mesh; geometry: THREE.BufferGeometry }[] = [];
    const decoded = new Map<THREE.Mesh, DataView[]>();
    for (const part of parts) {
        const mesh = person.getObjectByName(part.name);
        if (!(mesh instanceof THREE.Mesh)) return false;
        const position = mesh.geometry.getAttribute('position');
        if (position.count !== part.count || scooterPositionHash(position) !== part.hash) return false;
        let bytes: Uint8Array;
        try {
            bytes = Uint8Array.from(atob(part.data), c => c.charCodeAt(0));
        } catch {
            return false;
        }
        if (!bytes.length || bytes.length % 8) return false;
        const buffer = new DataView(bytes.buffer);
        for (let i = 0; i < bytes.length; i += 8) if (buffer.getUint16(i, true) >= position.count) return false;
        const existing = decoded.get(mesh);
        if (existing) existing.push(buffer);
        else decoded.set(mesh, [buffer]);
    }
    for (const [mesh, buffers] of decoded) {
        const geometry = (mesh.geometry as THREE.BufferGeometry).clone();
        const position = geometry.getAttribute('position');
        const changed = new Set<number>();
        const oldNormal = geometry.getAttribute('normal')?.clone();
        for (const bytes of buffers) {
            const metres = (offset: number) => bytes.getInt16(offset, true) / 1e4;
            for (let i = 0; i < bytes.byteLength; i += 8) {
                const index = bytes.getUint16(i, true);
                position.setXYZ(index, metres(i + 2), metres(i + 4), metres(i + 6));
                changed.add(index);
            }
        }
        geometry.computeVertexNormals();
        const normal = geometry.getAttribute('normal');
        if (oldNormal) {
            // Keep the author's smoothing on all unchanged vertices, particularly face and cuffs.
            for (let i = 0; i < position.count; i++) if (!changed.has(i)) {
                normal.setXYZ(i, oldNormal.getX(i), oldNormal.getY(i), oldNormal.getZ(i));
            }
        }
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        replacements.push({ mesh, geometry });
    }
    for (const { mesh, geometry } of replacements) mesh.geometry = geometry;
    return replacements.length > 0;
}

export function applyScooterRiderPose(person: THREE.Object3D, id: number): void {
    const legs = scooterLegGeometry[id];
    const arms = scooterArmGeometry[id];
    if (legs && arms) applyScooterPoseParts(person, [...legs, ...arms]);
}
