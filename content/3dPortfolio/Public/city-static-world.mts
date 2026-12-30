import type { Object3D } from 'three';

const moving = new WeakSet<Object3D>();
const cachedBranches = new WeakMap<Object3D, WeakSet<Object3D>>();

/** Register explicitly static streamed scenery after parenting. Animated late assets stay live. */
export function cacheStaticCityBranch(root:Object3D, branch:Object3D):void {
    const branches=cachedBranches.get(root);
    if(!branches||branch.parent!==root)return;
    let animated=false;
    branch.traverse(part=>{
        if(moving.has(part)||part.type==='SkinnedMesh'||part.type==='Bone')animated=true;
    });
    if(!animated){
        branch.updateWorldMatrix(true,true);
        branches.add(branch);
    }
}

export function keepCityTransformLive(object: Object3D): void {
    // A boat may be activated after the economy-mode static snapshot was built.
    for(let node: Object3D | null = object; node; node = node.parent) moving.add(node);
}

/** Use the same verified stationary transform cache on both device classes.
 * Keep an explicit diagnostic rollback without changing visual asset policy. */
export function cityStaticCacheEnabled(search:string,_mobile:boolean):boolean {
    return new URLSearchParams(search).get('city-static-cache')!=='0';
}

/** The authored exterior is stationary; retain original nodes and their collision matrices. */
export function cacheStaticCityWorld(root: Object3D): void {
    if(cachedBranches.has(root))return;
    const staticBranches = new WeakSet<Object3D>();
    cachedBranches.set(root,staticBranches);
    const normalUpdate = root.updateMatrixWorld;
    root.updateWorldMatrix(true, true);
    for (const child of root.children) cacheStaticCityBranch(root,child);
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
