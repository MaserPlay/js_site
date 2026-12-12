// Shared wave and moored-hull motion, developed with ChatGPT assistance.
import * as THREE from 'three';
import { riverBankAttribute } from './river-wave-geometry.mjs';
import { authoredBoatReach, riverBoatRoute } from './river-boat-route.mjs';
import { riverBoatSurface } from './river-boat-surface.mjs';
import { buildBoatWake, finishAuthoredBoat } from './river-boat-style.mjs';

const drift = 0.48;
const shore = 0.31;
const near = 72;
const far = 138;
// The geometric bound in river-wave-geometry must cover the sum of these amplitudes.
const [base, turnHeight, flowHeight, crossHeight] = [0.21, 0.057, 0.038, 0.112] as const;
const gl = (n: number) => Number.isInteger(n) ? n.toFixed(1) : String(n);

export const riverLiftGLSL = `
float riverLift(vec3 world) {
    float x = world.x;
    float downstream = world.z - riverTime * ${gl(drift)};
    float turn = sin(x * 0.103 + downstream * 0.061);
    float flow = sin(downstream * 0.13 - x * 0.18 + turn * 1.1);
    float amp = ${gl(base)} + ${gl(turnHeight)} * turn + ${gl(flowHeight)} * flow;
    float longWave = sin(downstream * 0.51 + x * 0.15 + turn * 0.92);
    float crossWave = sin(downstream * 0.34 - x * 0.38 + flow * 0.77);
    float shore = smoothstep(0.0, ${gl(shore)}, 1.0 - abs(${riverBankAttribute}));
    float farFade = 1.0 - smoothstep(${gl(near)}, ${gl(far)}, length(cameraPosition - world));
    return (amp * longWave + ${gl(crossHeight)} * crossWave) * shore * farFade;
}
`;

// Same height field as the vertex shader. Sample its triangles rather than
// treating the render mesh as a continuous analytical surface.
export function riverVertexLift(world: THREE.Vector3, bank: number, camera: THREE.Vector3, time: number): number {
    const x = world.x;
    const downstream = world.z - time * drift;
    const turn = Math.sin(x * 0.103 + downstream * 0.061);
    const flow = Math.sin(downstream * 0.13 - x * 0.18 + turn * 1.1);
    const amp = base + turnHeight * turn + flowHeight * flow;
    const longWave = Math.sin(downstream * 0.51 + x * 0.15 + turn * 0.92);
    const crossWave = Math.sin(downstream * 0.34 - x * 0.38 + flow * 0.77);
    return (amp * longWave + crossHeight * crossWave) *
        THREE.MathUtils.smoothstep(1 - Math.abs(bank), 0, shore) *
        (1 - THREE.MathUtils.smoothstep(camera.distanceTo(world), near, far));
}

// The Blender boats have local +X along the keel, +Z across it.
const hullMaterial = /^Cyber Boat\s*\/.*\/\s*boat_hull$/u;

export function navigatingRiverBoats(city: THREE.Object3D, surfaces: THREE.Mesh[]) {
    const boats: Array<(camera: THREE.Vector3, waterTime: number, trafficTime: number) => void> = [];
    if (!surfaces.length) return boats;
    const heightAt = riverBoatSurface(surfaces, riverVertexLift);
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
