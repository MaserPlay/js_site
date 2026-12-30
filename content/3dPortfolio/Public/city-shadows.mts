// Bounded night shadows developed with ChatGPT assistance.
import * as THREE from 'three';
import type { CityGraphicsSettings } from './city-quality.mjs';

type ShadowRenderer = Pick<THREE.WebGLRenderer, 'shadowMap'>;
const firstDrawPreparation = new WeakMap<THREE.Scene, (renderer: ShadowRenderer) => void>();

export function prepareCityShadows(scene: THREE.Scene, renderer: ShadowRenderer): void {
    firstDrawPreparation.get(scene)?.(renderer);
}

const radius = 38;
// Keep the contact edge near the geometry on a high-resolution map; at
// coarser quality increase the bias in proportion to its world-space texel.
export const shadowNormalBias=(range:number,size:number)=>Math.max(.035,1.3*range/size);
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
        if (!(object instanceof THREE.Mesh) || object.userData.cityInteriorDetail === true) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (materials.length === 0 || !materials.every(canCast)) return;
        object.receiveShadow = object.userData.skipProjectShadowReceive !== true;
        if (!object.castShadow) {
            object.castShadow = true;
            boundedCasters.add(object);
        }
    });
}

/** One moving shadow volume, independent of the city's point and spot lighting pools. */
export class CityShadowMap {
    private lastUpdate = -Infinity;
    private updateInterval = 1000 / 30;
    private enabled = true;

    constructor(scene: THREE.Scene, private readonly light: THREE.DirectionalLight) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.intensity = 1;
        light.shadow.bias = -0.00035;
        light.shadow.normalBias = shadowNormalBias(radius,1024);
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

    setQuality(settings: Readonly<CityGraphicsSettings>): void {
        const shadow = this.light.shadow;
        const camera = shadow.camera;
        const changedSize = shadow.mapSize.x !== settings.shadowSize;
        const changedRange = camera.right !== settings.shadowRange;
        const wasEnabled = this.enabled;
        this.enabled = settings.shadows && settings.shadowStrength > 0;
        this.updateInterval = 1000 / settings.shadowHz;
        // Unlike changing castShadow or renderer.shadowMap.enabled, this keeps
        // the shader variant stable when automatic quality toggles shadows.
        shadow.intensity = this.enabled ? settings.shadowStrength : 0;
        if (changedSize) shadow.mapSize.set(settings.shadowSize, settings.shadowSize);
        shadow.normalBias = shadowNormalBias(settings.shadowRange,settings.shadowSize);
        if (changedRange) {
            camera.left = camera.bottom = -settings.shadowRange;
            camera.right = camera.top = settings.shadowRange;
            camera.updateProjectionMatrix();
        }
        if (!this.enabled && shadow.map !== null) shadow.needsUpdate = false;
        else if (this.enabled && (!wasEnabled || changedSize || changedRange)) shadow.needsUpdate = true;
    }

    update(focus: THREE.Vector3, now = performance.now()): void {
        if (!this.enabled || now - this.lastUpdate + .75 < this.updateInterval) return;
        // RAF timestamps are quantized; tolerate sub-millisecond rounding so 30 Hz
        // on a 60 Hz display does not accidentally run at 20 Hz.
        this.lastUpdate = now;
        // Keep the lighting direction fixed as the bounded shadow volume follows the view.
        this.light.target.position.copy(focus);
        this.light.position.copy(focus).add(moonOffset);
        this.light.shadow.needsUpdate = true;
    }
}
