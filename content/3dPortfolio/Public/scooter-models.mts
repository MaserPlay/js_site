// Reuse the authored rider, helmet and vehicle meshes from the city GLB (ChatGPT-assisted).
import * as THREE from 'three';
import { repairAuthoredScooter } from './scooter-fit.mjs';
import { applyScooterRiderPose } from './scooter-rider-pose.mjs';

// The current Blender export already includes the rider pose and wheel geometry.
export function preparedScooterPrototype(scene: THREE.Object3D, id: 6 | 7): THREE.Object3D {
    const root = scene.children.find(node => node.userData.web_id === 'scooter.' + id);
    if (!root || root.userData.web_forward_axis !== '+Z' ||
        !['Vehicle', 'Person'].every(name => root.children.some(child =>
            child.name === name && child.getObjectsByProperty('isMesh', true).length > 0))) {
        throw new Error('Incomplete Blender scooter ' + id);
    }
    return root;
}

type Parts = Partial<Record<'helmet' | 'person' | 'vehicle', THREE.Object3D>>;

export function scooterPrototypes(city: THREE.Object3D): THREE.Group[] {
    const sets = new Map<number, Parts>();
    city.updateWorldMatrix(true, true);
    city.traverse(object => {
        // GLTFLoader replaces the exported spaces with underscores.
        const match = /^RIDER[\s_]+v15[\s_]+\u2022[\s_]+scooter[\s_]+(\d+)[\s_]+\u2022[\s_]+(helmet|person|vehicle)(?:_\d+)?$/i.exec(object.name);
        if (!match) return;
        const id = Number(match[1]);
        const kind = match[2].toLowerCase() as keyof Parts;
        const parts = sets.get(id) ?? {};
        parts[kind] ??= object;
        sets.set(id, parts);
    });

    const prototypes: THREE.Group[] = [];
    // The exported models 6 and 7 are the two distinct poses/appearances.
    for (const id of [6, 7]) {
        const parts = sets.get(id);
        if (!parts?.person || !parts.vehicle || !parts.helmet) continue;
        const root = new THREE.Group();
        root.name = 'Authored scooter rider';
        const toLocal = parts.vehicle.matrixWorld.clone().invert();
        const [vehicle, person, helmet] = [parts.vehicle, parts.person, parts.helmet].map(source => {
            const visual = source.clone();
            visual.visible = true;
            const relative = new THREE.Matrix4().multiplyMatrices(toLocal, source.matrixWorld);
            relative.decompose(visual.position, visual.quaternion, visual.scale);
            if (!visual.matrixAutoUpdate) visual.matrix.copy(relative);
            return visual;
        });
        applyScooterRiderPose(person, id);
        repairAuthoredScooter(vehicle, helmet);
        root.add(vehicle, person, helmet);
        // The modeled handlebar and rider face local +Z; their relative pose is preserved.
        prototypes.push(root);
    }
    return prototypes;
}
