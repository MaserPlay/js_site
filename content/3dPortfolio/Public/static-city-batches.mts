// Static vegetation batching developed with ChatGPT assistance.
import * as THREE from 'three';

const staticDetail = /(?:^|\/\s*)(?:road_(?:trunk|leaf_\d+|grass_\w+|weed_\w+|seed_head)|river_(?:trunk|leaf_\d+))$/i;
const staticFurniture = /^(?:v20 \/ (?:lamp footing|lamp base stainless|courtyard lamp powdercoat|warm opal diffuser)|v13 \/ (?:oiled oak|cast bench frame|bench hardware) 0\.001)$/i;

type Source = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

function isStaticDetail(object: THREE.Object3D): object is Source {
    if (!(object instanceof THREE.Mesh) || object.type !== 'Mesh' || object.children.length ||
        !(object.material instanceof THREE.MeshStandardMaterial) ||
        !(staticDetail.test(object.material.name) || staticFurniture.test(object.material.name)) ||
        object.material.transparent || !object.material.depthWrite || !object.frustumCulled ||
        object.morphTargetInfluences?.length || object.matrixWorld.determinant() <= 0) return false;
    for (let ancestor: THREE.Object3D | null = object; ancestor; ancestor = ancestor.parent) {
        if (!ancestor.visible) return false;
    }
    return true;
}

/** Allow controlled desktop tile-size comparisons without touching device presets. */
export function cityStaticBatchTile(search:string,mobile:boolean):number {
    const value=new URLSearchParams(search).get('city-batch-tile');
    return value==='24'||value==='32'||value==='48'?Number(value):mobile?48:24;
}
/** Share draws between copies of the same geometry/material, but only within one tile. */
export class StaticCityBatches {
    readonly stats={sources:0,instances:0,prunedGroups:0,skippedChildren:0};
    constructor(city: THREE.Object3D, combinePlantTints = false, tileSize = combinePlantTints ? 48 : 24, pruneGroups = true) {
        const tintKey = new WeakMap<THREE.MeshStandardMaterial, string | undefined>();
        const tinted = new Map<string, THREE.MeshStandardMaterial>();
        function plantTintKey(material: THREE.MeshStandardMaterial): string | undefined {
            if (!combinePlantTints || !staticDetail.test(material.name)) return;
            if (!tintKey.has(material)) {
                let key: string | undefined;
                if (material.constructor === THREE.MeshStandardMaterial &&
                    material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile &&
                    material.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey &&
                    !Object.values(material).some(value => value instanceof THREE.Texture)) {
                    const { metadata, uuid, name, color, ...settings } = material.toJSON();
                    key = JSON.stringify(settings);
                }
                tintKey.set(material, key);
            }
            return tintKey.get(material);
        }
        city.updateWorldMatrix(true, true);
        const groups = new Map<string, Source[]>();
        const center = new THREE.Vector3();
        city.traverse(object => {
            if (!isStaticDetail(object)) return;
            if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
            const bounds = object.geometry.boundingBox;
            if (!bounds || bounds.isEmpty()) return;
            bounds.getCenter(center).applyMatrix4(object.matrixWorld);
            const x = Math.floor(center.x / tileSize);
            const z = Math.floor(center.z / tileSize);
            const key = [object.geometry.uuid, plantTintKey(object.material) ?? object.material.uuid, x, z, object.layers.mask,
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
        const batched = new Set<Source>(), sourceParents = new Set<THREE.Object3D>();

        for (const [first, ...others] of groups.values()) {
            if (!first || !others.length) continue;
            const tint = plantTintKey(first.material);
            let material = first.material;
            if (tint !== undefined) {
                material = tinted.get(tint) ?? first.material.clone();
                material.color.setRGB(1, 1, 1);
                tinted.set(tint, material);
            }
            const instances = new THREE.InstancedMesh(first.geometry, material, others.length + 1);
            instances.name = first.name + ' (tile instances)';
            instances.layers.mask = first.layers.mask;
            instances.renderOrder = first.renderOrder;
            instances.castShadow = first.castShadow;
            instances.receiveShadow = first.receiveShadow;

            [first, ...others].forEach((source, i) => {
                instances.setMatrixAt(i, transform.multiplyMatrices(toCity, source.matrixWorld));
                if (tint !== undefined) instances.setColorAt(i, source.material.color);
                // Keep the original glTF hierarchy available to scene logic.
                source.visible = false;
                source.matrixAutoUpdate = false;
                batched.add(source);
                if(source.parent)sourceParents.add(source.parent);
            });
            instances.instanceMatrix.needsUpdate = true;
            if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
            instances.computeBoundingSphere(); // Three.js frustum-culls each tile batch.
            root.add(instances);
        }
        // GLTFLoader builds a Group for each multi-primitive plant. When every
        // child was moved into tile instances, render traversal need not visit
        // the now entirely hidden original group on every camera and shadow pass.
        // Do not change any partial group, lights, collision data, or authored
        // hierarchy; only suppress render traversal of wholly replaced leaves.
        this.stats.sources=batched.size;this.stats.instances=root.children.length;
        if(pruneGroups)for(const parent of sourceParents){
            if(parent !== city && parent.type==='Group' && parent.children.length>0 &&
                parent.children.every(child=>batched.has(child as Source))){
                parent.visible=false;
                this.stats.prunedGroups++;
                this.stats.skippedChildren+=parent.children.length;
            }
        }
    }
}
