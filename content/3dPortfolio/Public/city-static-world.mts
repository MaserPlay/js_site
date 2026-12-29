import type { Object3D } from 'three';

const moving = new WeakSet<Object3D>();

export function keepCityTransformLive(object: Object3D): void {
    // A boat may be activated after the economy-mode static snapshot was built.
    for(let node: Object3D | null = object; node; node = node.parent) moving.add(node);
}

/** The authored exterior is stationary; retain original nodes and their collision matrices. */
export function cacheStaticCityWorld(root: Object3D): void {
    const staticBranches = new WeakSet<Object3D>();
    const normalUpdate = root.updateMatrixWorld;
    root.updateWorldMatrix(true, true);
    for (const child of root.children) {
        let animated = false;
        child.traverse(part => {
            if (moving.has(part) || part.type === 'SkinnedMesh' || part.type === 'Bone') animated = true;
        });
        if (!animated) staticBranches.add(child);
    }
    const lastWorld = root.matrixWorld.clone();
    root.updateMatrixWorld = function (force?: boolean): void {
        // Update the root only; a forced update from the renderer is not evidence that the city moved.
        this.updateWorldMatrix(false, false);
        if (!this.matrixWorld.equals(lastWorld)) {
            normalUpdate.call(this, true);
            lastWorld.copy(this.matrixWorld);
            return;
        }
        // Late billboards and scenery are not in the snapshot and retain normal updates.
        for (const child of this.children) {
            if (!staticBranches.has(child) || moving.has(child)) child.updateMatrixWorld(force);
        }
    };
}
