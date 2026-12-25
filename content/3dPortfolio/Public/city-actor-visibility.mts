// Snapshot the current camera once per spawn batch. Actors appear only outside
// the frustum or completely obscured by both supported fog distance modes.
import { Box3, Frustum, Matrix4, Vector3, type Camera } from 'three';
export class CityActorVisibility {
    private readonly frustum=new Frustum();
    private readonly box=new Box3();
    constructor(private readonly camera:Camera,private readonly fogFar?:number) {
        camera.updateWorldMatrix(true,false);
        this.frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
    }
    hidden(bounds:Box3, margin=1):boolean {
        const {min,max}=this.box.copy(bounds).expandByScalar(margin);
        if(!this.frustum.intersectsBox(this.box))return true;
        const far=this.fogFar;
        if(far===undefined)return false;
        const eye=this.camera.matrixWorld.elements, view=this.camera.matrixWorldInverse.elements;
        const dx=Math.max(min.x-eye[12],0,eye[12]-max.x),dz=Math.max(min.z-eye[14],0,eye[14]-max.z);
        const nearestDepth=-(Math.max(view[2]*min.x,view[2]*max.x)+Math.max(view[6]*min.y,view[6]*max.y)+Math.max(view[10]*min.z,view[10]*max.z)+view[14]);
        return dx*dx+dz*dz>far*far&&nearestDepth>far;
    }
    hiddenPerson(pose:{x:number;y:number;z:number}):boolean {
        return this.hidden(new Box3(new Vector3(pose.x-.7,pose.y,pose.z-.7),new Vector3(pose.x+.7,pose.y+2.2,pose.z+.7)),.75);
    }
}
