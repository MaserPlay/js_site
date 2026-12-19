// Static vegetation batching developed with ChatGPT assistance.
import * as THREE from 'three';

const tileSize = 24;
const vegetation = /(?:^|\/\s*)road_(?:trunk|leaf_\d+|grass_\w+|weed_\w+)$/i;

type Source = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

function isStaticPlant(object: THREE.Object3D): object is Source {
    if (!(object instanceof THREE.Mesh) || object.type !== 'Mesh' || object.children.length ||
        !(object.material instanceof THREE.MeshStandardMaterial) ||
        !vegetation.test(object.material.name) ||
        object.material.transparent || !object.material.depthWrite || !object.frustumCulled ||
        object.morphTargetInfluences?.length || object.matrixWorld.determinant() <= 0) return false;
    for (let ancestor: THREE.Object3D | null = object; ancestor; ancestor = ancestor.parent) {
        if (!ancestor.visible) return false;
    }
    return true;
}

/** Share draws between copies of the same geometry/material, but only within one tile. */
export class StaticCityBatches {
    constructor(city: THREE.Object3D) {
        city.updateWorldMatrix(true, true);
        const groups = new Map<string, Source[]>();
        const center = new THREE.Vector3();
        city.traverse(object => {
            if (!isStaticPlant(object)) return;
            if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
            const bounds = object.geometry.boundingBox;
            if (!bounds || bounds.isEmpty()) return;
            bounds.getCenter(center).applyMatrix4(object.matrixWorld);
            const x = Math.floor(center.x / tileSize);
            const z = Math.floor(center.z / tileSize);
            const key = [object.geometry.uuid, object.material.uuid, x, z, object.layers.mask,
                object.renderOrder, +object.castShadow, +object.receiveShadow].join(':');
            const sources = groups.get(key);
            if (sources) sources.push(object);
            else groups.set(key, [object]);
        });

        const root = new THREE.Group();
        root.name = 'Static vegetation batches';
        city.add(root);
        const toCity = city.matrixWorld.clone().invert();
        const transform = new THREE.Matrix4();

        for (const [first, ...others] of groups.values()) {
            if (!first || !others.length) continue;
            const instances = new THREE.InstancedMesh(first.geometry, first.material, others.length + 1);
            instances.name = first.name + ' (tile instances)';
            instances.layers.mask = first.layers.mask;
            instances.renderOrder = first.renderOrder;
            instances.castShadow = first.castShadow;
            instances.receiveShadow = first.receiveShadow;

            [first, ...others].forEach((source, i) => {
                instances.setMatrixAt(i, transform.multiplyMatrices(toCity, source.matrixWorld));
                // Keep the original glTF hierarchy available to scene logic.
                source.visible = false;
            });
            instances.instanceMatrix.needsUpdate = true;
            instances.computeBoundingSphere(); // Three.js frustum-culls each tile batch.
            root.add(instances);
        }
    }
}
