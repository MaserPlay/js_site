// Shared wave and moored-hull motion, developed with ChatGPT assistance.
import * as THREE from 'three';
import { riverBankAttribute } from './river-wave-geometry.mjs';
import { keepCityTransformLive } from './city-static-world.mjs';
import { authoredBoatReach, riverBoatRoute } from './river-boat-route.mjs';
import { riverBoatSurface } from './river-boat-surface.mjs';
import { buildBoatWake, finishAuthoredBoat } from './river-boat-style.mjs';

const shore = 0.31;
const near = 72;
const far = 138;
// Height bound: 0.240 + 0.110 + 0.064 = 0.414 m. The bank mask is stationary.
const gl = (n: number) => Number.isInteger(n) ? n.toFixed(1) : String(n);

export const riverLiftGLSL = `
float riverLift(vec3 world) {
    float x = world.x;
    float z = world.z;
    float bend = sin(x * 0.187 + z * 0.113 + 0.91 * sin(z * 0.224 - x * 0.094));
    float pool = sin(z * 0.307 - x * 0.248 + bend * 1.37);
    float shoal = sin(x * 0.453 + z * 0.173 - pool * 0.84 + bend);
    float energy = smoothstep(-0.49, 0.64, 0.48 * pool + 0.33 * shoal + 0.29 * bend);
    float turn = sin(x * 0.103 + z * 0.061 - riverTime * 0.057);
    float flow = sin(z * 0.13 - x * 0.18 + turn * 1.1 + riverTime * 0.094);
    float longWave = sin(z * 0.57 + x * 0.13 + turn * 1.24 + flow * 0.53 - riverTime * 0.462);
    float crossWave = sin(z * 0.34 - x * 0.38 + flow * 0.77 + riverTime * 0.322 + 0.63 * bend);
    float eddy = sin(z * 0.72 - x * 0.41 + flow - riverTime * 0.21);
    float chop = sin(z * 1.92 + x * 0.56 + 1.13 * eddy - riverTime * 1.56);
    float ripple = sin(z * 2.95 - x * 0.82 + turn + 0.83 * eddy + riverTime * 1.29);
    float swell = (0.062 + 0.153 * energy + 0.025 * turn) * longWave;
    float crossing = (0.029 + 0.069 * energy + 0.012 * flow) * crossWave;
    float small = (0.14 + 0.86 * energy) * (0.042 * chop + 0.022 * ripple);
    float shore = smoothstep(0.0, ${gl(shore)}, 1.0 - abs(${riverBankAttribute}));
    float farFade = 1.0 - smoothstep(${gl(near)}, ${gl(far)}, length(cameraPosition - world));
    return (swell + crossing + small) * shore * farFade;
}
`;

// Same height field as the vertex shader. Sample its triangles rather than
// treating the render mesh as a continuous analytical surface.
export function riverVertexLift(world: THREE.Vector3, bank: number, camera: THREE.Vector3, time: number): number {
    const x = world.x;
    const z = world.z;
    const bend = Math.sin(x * 0.187 + z * 0.113 + 0.91 * Math.sin(z * 0.224 - x * 0.094));
    const pool = Math.sin(z * 0.307 - x * 0.248 + bend * 1.37);
    const shoal = Math.sin(x * 0.453 + z * 0.173 - pool * 0.84 + bend);
    const energy = THREE.MathUtils.smoothstep(0.48 * pool + 0.33 * shoal + 0.29 * bend, -0.49, 0.64);
    const turn = Math.sin(x * 0.103 + z * 0.061 - time * 0.057);
    const flow = Math.sin(z * 0.13 - x * 0.18 + turn * 1.1 + time * 0.094);
    const longWave = Math.sin(z * 0.57 + x * 0.13 + turn * 1.24 + flow * 0.53 - time * 0.462);
    const crossWave = Math.sin(z * 0.34 - x * 0.38 + flow * 0.77 + time * 0.322 + 0.63 * bend);
    const eddy = Math.sin(z * 0.72 - x * 0.41 + flow - time * 0.21);
    const chop = Math.sin(z * 1.92 + x * 0.56 + 1.13 * eddy - time * 1.56);
    const ripple = Math.sin(z * 2.95 - x * 0.82 + turn + 0.83 * eddy + time * 1.29);
    const swell = (0.062 + 0.153 * energy + 0.025 * turn) * longWave;
    const crossing = (0.029 + 0.069 * energy + 0.012 * flow) * crossWave;
    const small = (0.14 + 0.86 * energy) * (0.042 * chop + 0.022 * ripple);
    return (swell + crossing + small) *
        THREE.MathUtils.smoothstep(1 - Math.abs(bank), 0, shore) *
        (1 - THREE.MathUtils.smoothstep(camera.distanceTo(world), near, far));
}

// The Blender boats have local +X along the keel, +Z across it.
const hullMaterial = /^Cyber Boat\s*\/.*\/\s*boat_hull$/u;

export function navigatingRiverBoats(city: THREE.Object3D, surfaces: THREE.Mesh[], lift = riverVertexLift) {
    const boats: Array<(camera: THREE.Vector3, waterTime: number, trafficTime: number) => void> = [];
    if (!surfaces.length) return boats;
    const heightAt = riverBoatSurface(surfaces, lift);
    const stillEye = new THREE.Vector3(10000, 10000, 10000);
    const wakes: THREE.Mesh[] = [];
    city.traverse(boat => {
        const reach = authoredBoatReach(boat.name);
        if (!reach) return;
        const hull = [boat, ...boat.children].find(o => o instanceof THREE.Mesh && !Array.isArray(o.material) &&
            hullMaterial.test(o.material.name));
        if (!(hull instanceof THREE.Mesh)) return;
        boat.updateWorldMatrix(true, true);
        hull.geometry.computeBoundingBox();
        const box = hull.geometry.boundingBox!;
        const length = (box.max.x - box.min.x) * 0.34;
        const width = (box.max.z - box.min.z) * 0.34;
        if (!(length > 1 && width > 0.3)) return;
        const rest = boat.getWorldPosition(new THREE.Vector3());
        const route = riverBoatRoute(reach, rest.z);
        const center = new THREE.Vector3(), forward = new THREE.Vector3();
        const tilt = new THREE.Quaternion(), heading = new THREE.Quaternion(), angles = new THREE.Euler();
        const up = new THREE.Vector3(0, 1, 0), parentInverse = new THREE.Quaternion();
        boat.parent?.getWorldQuaternion(parentInverse).invert();
        // Unknown/changed exports stay stationary rather than sail over dry land.
        const footprint = new THREE.Box3().setFromObject(boat).translate(rest.clone().negate());
        const along = Math.max(Math.abs(footprint.min.z), Math.abs(footprint.max.z)) + 0.6;
        const across = Math.max(Math.abs(footprint.min.x), Math.abs(footprint.max.x)) + 0.6;
        const probe = (x: number, z: number, eye: THREE.Vector3, time: number) =>
            heightAt(center.x + forward.x * x - forward.z * z, center.z + forward.z * x + forward.x * z, eye, time);
        // Dense (sub-metre) sweep of the full inflated footprint: reject unknown or clipped lanes.
        for (let t = 0; t < route.period; t += 0.095) {
            route.sample(t, center, forward);
            for (const x of [-along, 0, along]) for (const z of [-across, 0, across]) {
                if (probe(x, z, stillEye, 0) === undefined) return;
            }
        }

        // Static distance bounds would be stale once the hull sails. Skip registration,
        // then restore ordinary per-object frustum tests after the city sets up static culling.
        const unfreeze: THREE.Mesh[] = [];
        boat.traverse(part => {
            if (part instanceof THREE.Mesh && part.frustumCulled) {
                part.frustumCulled = false;
                unfreeze.push(part);
            }
        });
        const yacht = boat.name.endsWith('яхта');
        finishAuthoredBoat(boat, yacht);
        const wake = buildBoatWake(city, route, heightAt, rest, Math.abs(footprint.max.z), across - 0.6, yacht);
        wakes.push(wake.mesh);
        keepCityTransformLive(boat);
        keepCityTransformLive(wake.mesh);
        let started = false;
        boats.push((camera, waterTime, trafficTime) => {
            if (!started) {
                started = true;
                for (const part of unfreeze) part.frustumCulled = true;
            }
            route.sample(trafficTime, center, forward);
            const fl = probe(length, -width, camera, waterTime);
            const fr = probe(length, width, camera, waterTime);
            const bl = probe(-length, -width, camera, waterTime);
            const br = probe(-length, width, camera, waterTime);
            if (fl === undefined || fr === undefined || bl === undefined || br === undefined) return;
            center.y = rest.y + (fl + fr + bl + br) * 0.25;
            boat.position.copy(center);
            boat.parent?.worldToLocal(boat.position);
            const cap = (angle: number) => THREE.MathUtils.clamp(angle, -0.105, 0.105);
            const pitch = Math.atan2((fl + fr - bl - br) * 0.5, length * 2);
            const roll = Math.atan2((fr + br - fl - bl) * 0.5, width * 2);
            angles.set(-cap(roll), 0, cap(pitch));
            heading.setFromAxisAngle(up, Math.atan2(-forward.z, forward.x));
            boat.quaternion.copy(parentInverse).multiply(heading).multiply(tilt.setFromEuler(angles));
            boat.updateMatrix();
            wake.update(camera, waterTime, trafficTime, center);
        });
    });
    if (wakes.length) city.add(...wakes);
    return boats;
}
