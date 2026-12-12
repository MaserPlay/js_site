// Clone one authored appearance without hidden mesh branches or duplicate bone palettes.
// Developed with ChatGPT assistance.
import { Skeleton, SkinnedMesh, type Bone, type Object3D } from 'three';

export function clonePedestrianRig(source: Object3D, modelId?: string): Object3D {
    const mapped = new Map<Object3D, Object3D>();
    const copyBranch = (original: Object3D): Object3D => {
        const node = original.clone(false);
        mapped.set(original, node);
        for (const child of original.children) {
            const variant = child.userData.web_variant_id;
            if (modelId === undefined || typeof variant !== 'string' || variant === modelId) {
                node.add(copyBranch(child));
            }
        }
        return node;
    };
    const rig = copyBranch(source);
    const skeletons = new Map<Skeleton, Skeleton>();
    for (const [original, node] of mapped) {
        if (!(original instanceof SkinnedMesh) || !(node instanceof SkinnedMesh)) continue;
        let skeleton = skeletons.get(original.skeleton);
        if (!skeleton) {
            const bones = original.skeleton.bones.map(bone => {
                const mappedBone = mapped.get(bone);
                if (!mappedBone) throw new Error('Pedestrian mesh depends on a bone outside its rig: ' + bone.name);
                return mappedBone as Bone;
            });
            skeleton = new Skeleton(bones, original.skeleton.boneInverses);
            skeletons.set(original.skeleton, skeleton);
        }
        node.bind(skeleton, original.bindMatrix);
    }
    return rig;
}
