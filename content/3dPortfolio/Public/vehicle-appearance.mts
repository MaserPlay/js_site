// Vehicle appearance from the Astra Blender export, integrated with ChatGPT assistance.
import * as THREE from 'three';

export const astraSUVId = 'vehicle.suv.classic-olive.v1';
export type VehicleInstanceStyle = {
    includes?: (pose: THREE.Object3D) => boolean;
    color?: (pose: THREE.Object3D) => THREE.Color;
};

export type VehicleAppearancePart = {
    mesh: THREE.Mesh;
    style?: VehicleInstanceStyle;
};

const palette = [
    new THREE.Color(0.22, 0.31, 0.13),
    new THREE.Color(0x59778e),
    new THREE.Color(0x873c38),
    new THREE.Color(0xa09a8d),
];
const paintKey = (pose: THREE.Object3D) => Math.imul(pose.id ^ (pose.id >>> 2), 0x45d9f3b) >>> 0;
const roofKey = (pose: THREE.Object3D) => ((paintKey(pose) >>> 8) % 3);

export function prepareAstraSUV(suv: THREE.Object3D, roof: THREE.Object3D): VehicleAppearancePart[] {
    const socket = suv.getObjectByName('SUV_Roof');
    if (!socket) throw new Error('Astra SUV is missing its roof socket.');
    socket.updateWorldMatrix(true, false);
    const part = (root: THREE.Object3D, name: string, parentTransform?: THREE.Matrix4) => {
        const mesh = root.getObjectByName(name);
        if (!(mesh instanceof THREE.Mesh)) throw new Error('Astra SUV is missing ' + name);
        mesh.updateWorldMatrix(true, false);
        const matrix = mesh.matrixWorld.clone();
        if (parentTransform) matrix.premultiply(parentTransform);
        // Bake exactly once to keep all meshes in the vehicle's original local space.
        const geometry = mesh.geometry.clone().applyMatrix4(matrix);
        geometry.computeBoundingBox();
        return new THREE.Mesh(geometry, mesh.material);
    };
    return [
        { mesh: part(suv, 'SUV_Trim') },
        { mesh: part(suv, 'SUV_Paint'), style: { color: pose => palette[paintKey(pose) & 3] } },
        { mesh: part(roof, 'Roof_Bars', socket.matrixWorld), style: { includes: pose => roofKey(pose) === 1 } },
        { mesh: part(roof, 'Roof_Basket', socket.matrixWorld), style: { includes: pose => roofKey(pose) === 2 } },
    ];
}
