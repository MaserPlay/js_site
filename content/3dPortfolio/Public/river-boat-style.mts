// Authored boat finishes and lightweight trailing wakes, developed with ChatGPT assistance.
import * as THREE from 'three';
import type { riverBoatRoute } from './river-boat-route.mjs';

const surface = /^Cyber Boat\s*\/.*\/\s*(boat_hull|boat_glass|boat_deck|boat_metal|boat_seat)$/u;

/** Reuse the Blender parts and finish each model separately instead of altering a shared GLB material. */
export function finishAuthoredBoat(boat: THREE.Object3D, yacht: boolean): void {
    const styles = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
    boat.traverse(object => {
        if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
        const input = object.material;
        const part = surface.exec(input.name)?.[1];
        if (!part) return;
        let material = styles.get(input);
        if (!material) {
            material = input.clone();
            if (part === 'boat_hull') {
                const paint = yacht ? [0.84, 0.75, 0.58] : [0.46, 0.67, 0.76];
                material.color.setRGB(paint[0], paint[1], paint[2]);
                material.roughness = yacht ? 0.28 : 0.25;
            } else if (part === 'boat_glass') {
                // A smoked windshield/cabin. No expensive fullscreen refraction pass.
                if (material instanceof THREE.MeshPhysicalMaterial) material.transmission = 0;
                material.color.setRGB(0.105, 0.185, 0.23);
                material.roughness = 0.21;
                material.opacity = yacht ? 0.79 : 0.72;
                material.transparent = true;
                material.depthWrite = false;
                material.forceSinglePass = true;
            } else if (part === 'boat_deck') {
                // Retain the existing deck texture and its UVs.
                material.color.setRGB(0.86, 0.75, 0.64);
                material.roughness = 0.69;
            } else if (part === 'boat_metal') {
                material.color.setRGB(0.58, 0.64, 0.68);
                material.roughness = 0.34;
            } else {
                material.color.setRGB(yacht ? 0.68 : 0.44, yacht ? 0.50 : 0.36, yacht ? 0.31 : 0.32);
                material.roughness = 0.67;
            }
            styles.set(input, material);
        }
        object.material = material;
    });
}

type WaterHeight = (x: number, z: number, eye: THREE.Vector3, time: number) => number | undefined;
const wakeRows = 10;

/** Two small, fogged ribbons footprint the recent stern path and the actual bobbing water triangles. */
export function buildBoatWake(city: THREE.Object3D, route: ReturnType<typeof riverBoatRoute>,
    heightAt: WaterHeight, rest: THREE.Vector3, stern: number, halfBeam: number, yacht: boolean) {
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.Float32BufferAttribute(new Float32Array(wakeRows * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const colors = new THREE.Float32BufferAttribute(new Float32Array(wakeRows * 4 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const index: number[] = [];
    for (let row = 0; row < wakeRows - 1; row++) {
        for (let arm = 0; arm < 2; arm++) {
            const a = row * 4 + arm * 2;
            index.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
        }
    }
    geometry.setAttribute('position', positions);
    geometry.setAttribute('color', colors);
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        name: 'Riverboat wake material', vertexColors: true, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, fog: true, toneMapped: false,
    }));
    mesh.name = 'Riverboat wake';
    mesh.frustumCulled = false;
    mesh.visible = false;
    const invert = new THREE.Matrix4().copy(city.matrixWorld).invert();
    const center = new THREE.Vector3(), heading = new THREE.Vector3(), point = new THREE.Vector3();
    const stroke = new THREE.Color().setRGB(0.20, 0.31, 0.37);

    return { mesh, update(eye: THREE.Vector3, waterTime: number, trafficTime: number, boat: THREE.Vector3) {
        // Cull only once the whole trailing ribbon is beyond the 138 m city fog.
        mesh.visible = Math.hypot(eye.x - boat.x, eye.z - boat.z) <= 160;
        if (!mesh.visible) return;
        for (let row = 0; row < wakeRows; row++) {
            const v = row / (wakeRows - 1);
            route.sample(trafficTime - (0.16 + v * (yacht ? 5.3 : 4.5)), center, heading);
            center.addScaledVector(heading, -stern);
            const offset = halfBeam * 0.32 + v * (yacht ? 2.3 : 1.8);
            const halfWidth = 0.11 + v * 0.29;
            let alpha = Math.sin(Math.PI * v) * (1 - 0.35 * v) * (yacht ? 0.27 : 0.36);
            for (let i = 0; i < 4; i++) {
                const s = (i < 2 ? -offset : offset) + (i % 2 ? halfWidth : -halfWidth);
                const x = center.x - heading.z * s, z = center.z + heading.x * s;
                const height = heightAt(x, z, eye, waterTime);
                if (height === undefined) alpha = 0; // Not all future export banks match the original reach.
                point.set(x, (height ?? rest.y) + 0.04, z).applyMatrix4(invert);
                positions.setXYZ(row * 4 + i, point.x, point.y, point.z);
            }
            for (let i = 0; i < 4; i++) colors.setXYZW(row * 4 + i, stroke.r, stroke.g, stroke.b, alpha);
        }
        positions.needsUpdate = true;
        colors.needsUpdate = true;
    } };
}
