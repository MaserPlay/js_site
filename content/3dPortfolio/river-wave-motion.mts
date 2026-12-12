// Shared wave and moored-hull motion, developed with ChatGPT assistance.
import * as THREE from 'three';
import { riverBankAttribute } from './river-wave-geometry.mjs';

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

function hullProbe(ray: THREE.Raycaster, surfaces: THREE.Mesh[], point: THREE.Vector3) {
    ray.ray.origin.set(point.x, point.y + 2, point.z);
    const hit = ray.intersectObjects<THREE.Mesh>(surfaces, false)[0];
    if (!hit?.face || !hit.barycoord) return;
    const water = hit.object;
    const banks = water.geometry.getAttribute(riverBankAttribute);
    const vertices = [hit.face.a, hit.face.b, hit.face.c].map((i, n) => ({
        point: water.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(water.matrixWorld),
        bank: banks.getX(i),
        weight: hit.barycoord!.getComponent(n),
    }));
    return (camera: THREE.Vector3, time: number) => {
        let y = 0;
        for (const v of vertices) y += v.weight * riverVertexLift(v.point, v.bank, camera, time);
        return y;
    };
}

// The two Blender boat roots have local X along the keel and Z across it.
const authoredBoat = /^River[ _]v23[ _]•[ _](?:Катер|Моторная[ _]яхта)$/u;
const hullMaterial = /^Cyber Boat\s*\/.*\/\s*boat_hull$/u;

export function mooredRiverBoats(city: THREE.Object3D, surfaces: THREE.Mesh[]) {
    const boats: Array<(camera: THREE.Vector3, time: number) => void> = [];
    if (!surfaces.length) return boats;
    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 5);
    city.traverse(boat => {
        if (!authoredBoat.test(boat.name)) return;
        const hull = [boat, ...boat.children].find(o => o instanceof THREE.Mesh && !Array.isArray(o.material) &&
            hullMaterial.test(o.material.name));
        if (!(hull instanceof THREE.Mesh)) return;
        boat.updateWorldMatrix(true, true);
        hull.geometry.computeBoundingBox();
        const box = hull.geometry.boundingBox!;
        const length = (box.max.x - box.min.x) * 0.34;
        const width = (box.max.z - box.min.z) * 0.34;
        if (!(length > 1 && width > 0.3)) return;
        const world = (x: number, z: number) => boat.localToWorld(new THREE.Vector3(x, 0, z));
        const frontLeft = world(length, -width), frontRight = world(length, width);
        const backLeft = world(-length, -width), backRight = world(-length, width);
        const a = hullProbe(ray, surfaces, frontLeft), b = hullProbe(ray, surfaces, frontRight);
        const c = hullProbe(ray, surfaces, backLeft), d = hullProbe(ray, surfaces, backRight);
        if (!a || !b || !c || !d) return;
        const longitudinal = frontLeft.distanceTo(backLeft);
        const transverse = frontLeft.distanceTo(frontRight);
        const position = boat.position.clone(), heading = boat.quaternion.clone();
        const localUp = new THREE.Vector3(0, 1, 0);
        if (boat.parent) localUp.applyMatrix3(new THREE.Matrix3().setFromMatrix4(boat.parent.matrixWorld).invert());
        const tilt = new THREE.Quaternion(), angles = new THREE.Euler();
        boats.push((camera, time) => {
            const fl = a(camera, time), fr = b(camera, time), bl = c(camera, time), br = d(camera, time);
            boat.position.copy(position).addScaledVector(localUp, (fl + fr + bl + br) * 0.25);
            const pitch = Math.atan2((fl + fr - bl - br) * 0.5, longitudinal);
            const roll = Math.atan2((fr + br - fl - bl) * 0.5, transverse);
            const cap = (angle: number) => THREE.MathUtils.clamp(angle, -0.105, 0.105);
            angles.set(-cap(roll), 0, cap(pitch));
            boat.quaternion.copy(heading).multiply(tilt.setFromEuler(angles));
            boat.updateMatrix();
        });
    });
    return boats;
}
