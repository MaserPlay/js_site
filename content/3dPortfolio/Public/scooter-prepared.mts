import type { Object3D } from 'three';

// The current Blender export already includes the rider pose and wheel geometry.
export function preparedScooterPrototype(scene: Object3D, id: 6 | 7): Object3D {
    const root = scene.children.find(node => node.userData.web_id === 'scooter.' + id);
    if (!root || root.userData.web_forward_axis !== '+Z' ||
        !['Vehicle', 'Person'].every(name => root.children.some(child =>
            child.name === name && child.getObjectsByProperty('isMesh', true).length > 0))) {
        throw new Error('Incomplete Blender scooter ' + id);
    }
    return root;
}
