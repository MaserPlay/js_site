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
    private readonly instanceBounds = new THREE.Box3();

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
        const localBox = cull ? mesh.geometry.boundingBox : null;
        if (localBox) mesh.updateWorldMatrix(true, false);
        let count = 0;
        for (const pose of poses) {
            if (style?.includes && !style.includes(pose)) continue;
            pose.updateMatrix();
            if (localBox && !localBox.isEmpty()) {
                this.instanceWorld.multiplyMatrices(mesh.matrixWorld, pose.matrix);
                this.instanceBounds.copy(localBox).applyMatrix4(this.instanceWorld);
                if (this.outsideFog(this.instanceBounds)) continue;
            }
            mesh.setMatrixAt(count, pose.matrix);
            if (style?.color) mesh.setColorAt(count, style.color(pose));
            count++;
        }
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        if (style?.color && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        // The poses and active count can change every frame; don't use stale frustum bounds.
        mesh.computeBoundingSphere();
    }

    private outsideFog(bounds: THREE.Box3): boolean {
        const dx = Math.max(bounds.min.x - this.cameraPosition.x, 0, this.cameraPosition.x - bounds.max.x);
        const dz = Math.max(bounds.min.z - this.cameraPosition.z, 0, this.cameraPosition.z - bounds.max.z);
        return dx * dx + dz * dz > this.farSquared;
    }
}
