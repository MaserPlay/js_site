// Render-only distance culling for the city, developed with ChatGPT assistance.
import * as THREE from 'three';
import { isBoundedCityShadowCaster } from './city-shadows.mjs';
import { cityFogCenter } from './city-fog.mjs';
import type { VehicleInstanceStyle } from './vehicle-appearance.mjs';

function hasOpaqueFog(material: THREE.Material): boolean {
    return (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshBasicMaterial) &&
        material.fog && !material.transparent && material.depthWrite && material.depthTest && material.colorWrite &&
        (!(material instanceof THREE.MeshPhysicalMaterial) || material.transmission === 0);
}

function canCull(mesh: THREE.Mesh): boolean {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // The city's near-focus shadow map fits well inside the visible fog distance.
    return (!mesh.castShadow || isBoundedCityShadowCaster(mesh)) &&
        mesh.frustumCulled && materials.length > 0 && materials.every(hasOpaqueFog);
}

export class CityFogCulling {
    private readonly cameraPosition = new THREE.Vector3();
    private farSquared = Infinity;
    private readonly instanceWorld = new THREE.Matrix4();
    private readonly localCenter = new THREE.Vector3();
    private readonly localHalfSize = new THREE.Vector3();
    private readonly instanceLocal = new THREE.Matrix4();
    private readonly instanceSphere = new THREE.Sphere();
    private readonly identity = new THREE.Matrix4();

    setView(camera: THREE.Camera, far: number | undefined): void {
        this.cameraPosition.copy(cityFogCenter(camera));
        // Keep a small margin past the end of the fog ramp.
        this.farSquared = far === undefined ? Infinity : (far + 1) ** 2;
    }

    /** Install a render filter without changing visibility for scene logic, picking or collision. */
    trackStatic(root: THREE.Object3D): void {
        root.updateWorldMatrix(true, true);
        root.traverseVisible(object => {
            if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh ||
                object.morphTargetInfluences?.length || !canCull(object)) return;
            if (object instanceof THREE.InstancedMesh) {
                if (!object.boundingBox) object.computeBoundingBox();
            } else if (!object.geometry.boundingBox) {
                object.geometry.computeBoundingBox();
            }
            const localBox = object instanceof THREE.InstancedMesh ? object.boundingBox : object.geometry.boundingBox;
            if (!localBox || localBox.isEmpty()) return;
            const worldBox = localBox.clone().applyMatrix4(object.matrixWorld);
            const testFrustum = object.intersectsFrustum;
            object.intersectsFrustum = frustum =>
                !this.outsideFog(worldBox) && testFrustum.call(object, frustum);
        });
    }

    /** Traffic simulation is independent: only the transforms sent to the renderer are filtered. */
    writeVehicleInstances(mesh: THREE.InstancedMesh, poses: readonly THREE.Object3D[], style?: VehicleInstanceStyle): void {
        const cull = this.farSquared !== Infinity && canCull(mesh);
        if (cull && !mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const box = cull ? mesh.geometry.boundingBox : null;
        const localBox = box && !box.isEmpty() ? box : null;
        let identityWorld = true;
        if (localBox) {
            mesh.updateWorldMatrix(true, false);
            identityWorld = mesh.matrixWorld.equals(this.identity);
            localBox.getCenter(this.localCenter);
            localBox.getSize(this.localHalfSize).multiplyScalar(.5);
        }
        if (!mesh.boundingSphere) mesh.boundingSphere = new THREE.Sphere();
        mesh.boundingSphere.makeEmpty();
        if (poses.length && !mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        let count = 0;
        for (const pose of poses) {
            if (style?.includes && !style.includes(pose)) continue;
            pose.updateMatrix();
            if (localBox) {
                const matrix = identityWorld ? pose.matrix : this.instanceWorld.multiplyMatrices(mesh.matrixWorld, pose.matrix);
                if (this.outsideTransformedBox(matrix)) continue;
            }
            mesh.setMatrixAt(count, pose.matrix);
            if (style?.color) {
                const initialColor = !mesh.instanceColor;
                mesh.setColorAt(count, style.color(pose));
                if (initialColor) mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
            }
            // Match Three's sphere union exactly, including Float32 matrix rounding,
            // but reuse the just-written matrix rather than traversing the batch again.
            mesh.getMatrixAt(count, this.instanceLocal);
            mesh.boundingSphere.union(this.instanceSphere.copy(mesh.geometry.boundingSphere!).applyMatrix4(this.instanceLocal));
            count++;
        }
        mesh.count = count;
        // A batch reserves capacity for 1000 vehicles but usually draws only a
        // handful. Updating the entire buffer each frame wastes upload bandwidth.
        this.markActivePrefix(mesh.instanceMatrix, count);
        if (style?.color && mesh.instanceColor) this.markActivePrefix(mesh.instanceColor, count);
    }

    private markActivePrefix(attribute: THREE.InstancedBufferAttribute, count: number): void {
        // All active entries were overwritten. Inactive entries cannot be drawn,
        // and are covered by a new prefix whenever the batch grows again.
        // A previous upload may still be pending if the batch was frustum
        // culled. Keep that range until it is consumed or superseded by a
        // newly written prefix; clearing it would request a full-buffer upload.
        if (!count) return;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = true;
    }

    private outsideTransformedBox(matrix: THREE.Matrix4): boolean {
        // For affine TRS matrices, transformed center and absolute linear
        // extents give the same horizontal AABB as transforming eight corners.
        // Keep a rounding margin at the boundary.
        const e = matrix.elements, c = this.localCenter, h = this.localHalfSize;
        const x = e[0]!*c.x + e[4]!*c.y + e[8]!*c.z + e[12]!;
        const z = e[2]!*c.x + e[6]!*c.y + e[10]!*c.z + e[14]!;
        const ex = Math.abs(e[0]!)*h.x + Math.abs(e[4]!)*h.y + Math.abs(e[8]!)*h.z;
        const ez = Math.abs(e[2]!)*h.x + Math.abs(e[6]!)*h.y + Math.abs(e[10]!)*h.z;
        const margin = Math.max(1,Math.abs(x),Math.abs(z),ex,ez)*1e-12;
        const dx = Math.max(0,Math.abs(x-this.cameraPosition.x)-ex-margin);
        const dz = Math.max(0,Math.abs(z-this.cameraPosition.z)-ez-margin);
        return dx*dx + dz*dz > this.farSquared;
    }

    private outsideFog(bounds: THREE.Box3): boolean {
        const dx = Math.max(bounds.min.x - this.cameraPosition.x, 0, this.cameraPosition.x - bounds.max.x);
        const dz = Math.max(bounds.min.z - this.cameraPosition.z, 0, this.cameraPosition.z - bounds.max.z);
        return dx * dx + dz * dz > this.farSquared;
    }
}
