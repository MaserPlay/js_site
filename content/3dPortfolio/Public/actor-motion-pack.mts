// Verified Blender motion sidecar for the v13 city, integrated with ChatGPT assistance.
import type { Object3D } from 'three';

const packByScene = new WeakMap<Object3D, string>();

export function registerActorMotionPack(scene: Object3D, cityBase: string,
    identity: Pick<RoadNetworkData, 'exportId' | 'citySha256'>): void {
    if (identity.exportId === 'actors-runtime-candidate-v13-native-vehicles' &&
        identity.citySha256 === 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab') {
        packByScene.set(scene, cityBase + '/actor-motion-2026-12-12');
    }
}

export function actorMotionPackBase(scene: Object3D): string | undefined {
    return packByScene.get(scene);
}
