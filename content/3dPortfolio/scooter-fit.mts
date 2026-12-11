// Repair the v15 authored scooter assembly in the runtime copies only (ChatGPT-assisted).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scooterWheelParts } from './scooter-wheel-geometry.mjs';

const SOURCE_FRAME = 'v15 / scooter frame';
const SOURCE_RUBBER = 'v15 / scooter rubber';
const SOURCE_HARDWARE = 'v15 / scooter hardware';
const SOURCE_HELMET = 'v15 / scooter helmet';

function at(x: number, y: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x, y, z);
}

function beam(a: THREE.Vector3, b: THREE.Vector3, width: number, depth: number): THREE.BoxGeometry {
    const axis = b.clone().sub(a);
    const geometry = new THREE.BoxGeometry(width, depth, axis.length());
    const orientation = new THREE.Quaternion().setFromUnitVectors(at(0, 0, 1), axis.normalize());
    return geometry.applyQuaternion(orientation).translate(...a.clone().lerp(b, 0.5).toArray());
}

function materialMesh(root: THREE.Object3D, material: string): THREE.Mesh | undefined {
    return root.getObjectsByProperty('isMesh', true)
        .find((node): node is THREE.Mesh => node instanceof THREE.Mesh
            && !Array.isArray(node.material) && node.material.name === material);
}

function repairFrame(vehicle: THREE.Object3D): boolean {
    const frame = materialMesh(vehicle, SOURCE_FRAME);
    if (!frame) return false;
    const source = frame.geometry as THREE.BufferGeometry;
    const vertices = source.getAttribute('position');
    const indices = source.index;
    if (!indices || vertices.count !== 48 || indices.count !== 72) return false;

    const stemIndices: number[] = [];
    let deckTriangles = 0;
    for (let i = 0; i < indices.count; i += 3) {
        const triangle = [indices.getX(i), indices.getX(i + 1), indices.getX(i + 2)];
        const isDeck = triangle.every(index => vertices.getZ(index) <= 0.32);
        if (isDeck) deckTriangles++;
        else stemIndices.push(...triangle);
    }
    // A later authored scooter can be used as-is rather than getting a second fork.
    if (deckTriangles !== 12 || stemIndices.length !== 36) return false;

    const pieces = [
        // Match the source deck, with a notch that clears the rear wheel at the centre.
        new THREE.BoxGeometry(0.23, 0.04, 0.745).translate(0, 0.21, -0.0625),
        new THREE.BoxGeometry(0.092, 0.04, 0.137).translate(-0.069, 0.21, -0.4815),
        new THREE.BoxGeometry(0.092, 0.04, 0.137).translate(0.069, 0.21, -0.4815),
        beam(at(0, 0.213, 0.27), at(0, 0.281, 0.389), 0.108, 0.036),
        beam(at(0, 0.281, 0.375), at(0, 0.281, 0.549), 0.081, 0.040),
        beam(at(-0.067, 0.12, -0.55), at(0.067, 0.12, -0.55), 0.027, 0.027),
        beam(at(-0.064, 0.12, 0.55), at(0.064, 0.12, 0.55), 0.027, 0.027),
    ];
    for (const sign of [-1, 1]) {
        pieces.push(
            beam(at(sign * 0.049, 0.201, -0.43), at(sign * 0.049, 0.12, -0.56), 0.034, 0.039),
            beam(at(sign * 0.033, 0.294, 0.52), at(sign * 0.041, 0.12, 0.55), 0.027, 0.039),
        );
    }
    const geometry = mergeGeometries(pieces);
    for (const part of pieces) part.dispose();
    if (!geometry) return false;
    frame.geometry = source.clone();
    frame.geometry.setIndex(stemIndices);
    const assembly = new THREE.Mesh(geometry, frame.material);
    assembly.name = 'Scooter deck, steering neck and axle mounts';
    assembly.castShadow = frame.castShadow;
    assembly.receiveShadow = frame.receiveShadow;
    frame.add(assembly);
    return true;
}

function replaceTorusWheels(vehicle: THREE.Object3D): boolean {
    const rubber = materialMesh(vehicle, SOURCE_RUBBER);
    const hardware = materialMesh(vehicle, SOURCE_HARDWARE);
    if (!rubber || !hardware) return false;
    const source = rubber.geometry as THREE.BufferGeometry;
    const vertices = source.getAttribute('position');
    const indices = source.index;
    if (!indices || vertices.count !== 2240 || indices.count !== 3432) return false;
    const gripIndices: number[] = [];
    for (let i = 0; i < indices.count; i += 3) {
        const tri = [indices.getX(i), indices.getX(i + 1), indices.getX(i + 2)];
        if (tri.every(index => vertices.getY(index) > 1)) gripIndices.push(...tri);
    }
    if (gripIndices.length !== 360) return false;

    const grips = source.clone();
    grips.setIndex(gripIndices);
    rubber.geometry = grips;
    const materials = [rubber.material, hardware.material, hardware.material];
    const names = ['Scooter tire', 'Scooter hub disc', 'Scooter bearing'];
    for (const [index, part] of scooterWheelParts.entries()) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.position, 3));
        geometry.setIndex(part.index);
        geometry.computeVertexNormals();
        const wheels = new THREE.InstancedMesh(geometry, materials[index], 2);
        wheels.name = names[index];
        wheels.castShadow = rubber.castShadow;
        wheels.receiveShadow = rubber.receiveShadow;
        const transform = new THREE.Matrix4();
        wheels.setMatrixAt(0, transform.makeTranslation(0, 0.12, -0.55));
        wheels.setMatrixAt(1, transform.makeTranslation(0, 0.12, 0.55));
        wheels.instanceMatrix.needsUpdate = true;
        rubber.add(wheels);
    }
    return true;
}

export function repairAuthoredScooter(vehicle: THREE.Object3D, helmet: THREE.Object3D): void {
    repairFrame(vehicle);
    if (replaceTorusWheels(vehicle)) {
        // The v15 add-on was an oversized cap separate from the hair. Retain the original
        // character head and hair on the moving model instead of reshaping the cap again.
        const cap = materialMesh(helmet, SOURCE_HELMET);
        if (cap) cap.visible = false;
    }
}
