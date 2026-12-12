// Bounded night shadows developed with ChatGPT assistance.
import * as THREE from 'three';

type ShadowRenderer = Pick<THREE.WebGLRenderer, 'shadowMap'>;
const firstDrawPreparation = new WeakMap<THREE.Scene, (renderer: ShadowRenderer) => void>();

export function prepareCityShadows(scene: THREE.Scene, renderer: ShadowRenderer): void {
    firstDrawPreparation.get(scene)?.(renderer);
}

const radius = 38;
const updateInterval = 1000 / 30;
const moonOffset = new THREE.Vector3(-45, 75, -30);
const boundedCasters = new WeakSet<THREE.Mesh>();

export function isBoundedCityShadowCaster(mesh: THREE.Mesh): boolean {
    return boundedCasters.has(mesh);
}

function canCast(material: THREE.Material): boolean {
    return (material instanceof THREE.MeshStandardMaterial ||
            material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshPhongMaterial) &&
        material.visible && material.depthWrite && material.depthTest && !material.transparent &&
        // The vehicle atlas masks transmission to its windows; cast the whole car silhouette.
        (!(material instanceof THREE.MeshPhysicalMaterial) || material.transmission === 0 ||
            (material.name === 'Vehicles • shared PBR atlas' && material.transmissionMap !== null));
}

export function markCityShadowMeshes(root: THREE.Object3D): void {
    root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (materials.length === 0 || !materials.every(canCast)) return;
        object.receiveShadow = true;
        if (!object.castShadow) {
            object.castShadow = true;
            boundedCasters.add(object);
        }
    });
}

/** One moving shadow volume, independent of the city's point and spot lighting pools. */
export class CityShadowMap {
    private lastUpdate = -Infinity;

    constructor(scene: THREE.Scene, private readonly light: THREE.DirectionalLight) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.intensity = 0.85;
        light.shadow.bias = -0.00035;
        light.shadow.normalBias = 0.09;
        light.shadow.autoUpdate = false;
        light.shadow.needsUpdate = true;
        const camera = light.shadow.camera;
        camera.left = camera.bottom = -radius;
        camera.right = camera.top = radius;
        camera.near = 1;
        camera.far = 155;
        camera.updateProjectionMatrix();
        scene.add(light.target);
        this.update(new THREE.Vector3());

        // Prepare the final scene graph after landscape batching, just before its first draw.
        const previous = scene.onBeforeRender;
        let prepared = false;
        const prepare = (renderer: ShadowRenderer) => {
            if (prepared) return;
            prepared = true;
            markCityShadowMeshes(scene);
            renderer.shadowMap.enabled = true;
        };
        firstDrawPreparation.set(scene, prepare);
        scene.onBeforeRender = function (...args) {
            previous.apply(this, args);
            prepare(args[0]);
        };
    }

    update(focus: THREE.Vector3, now = performance.now()): void {
        if (now - this.lastUpdate < updateInterval) return;
        this.lastUpdate = now;
        // Keep the lighting direction fixed as the bounded shadow volume follows the view.
        this.light.target.position.copy(focus);
        this.light.position.copy(focus).add(moonOffset);
        this.light.shadow.needsUpdate = true;
    }
}
