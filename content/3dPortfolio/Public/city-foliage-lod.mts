// Optional distance-only leaf LOD. Keep original vertex buffers and exact near geometry.
import * as T from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { foliageLodData } from './city-foliage-lod-data.mjs';

const leafMaterial=/\/\s*(?:road_leaf_\d+|river_leaf_\d+)$/i;
type Record=typeof foliageLodData[number];
const certified=new Map<string,Record>(foliageLodData.map(row=>[row.hash,row]));
const certifiedSizes=new Set(foliageLodData.map(row=>row.vertices+':'+row.originalIndices));
const yieldIdle=()=>new Promise<void>(resolve=>{
    if(typeof requestIdleCallback==='function')requestIdleCallback(()=>resolve(),{timeout:500});
    else setTimeout(resolve,0);
});

export async function foliageGeometryHash(geometry:T.BufferGeometry):Promise<string|undefined>{
    if(!globalThis.crypto?.subtle)return;
    const pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal'),index=geometry.index;
    if(!pos||!normal||!index||pos.itemSize!==3||normal.itemSize!==3||pos.count!==normal.count)return;
    const bytes=new ArrayBuffer((pos.count*6+index.count)*4),xyz=new Float32Array(bytes,0,pos.count*3),
        nrm=new Float32Array(bytes,pos.count*12,pos.count*3),ids=new Uint32Array(bytes,pos.count*24,index.count);
    for(let i=0;i<pos.count;i++){
        xyz[i*3]=pos.getX(i);xyz[i*3+1]=pos.getY(i);xyz[i*3+2]=pos.getZ(i);
        nrm[i*3]=normal.getX(i);nrm[i*3+1]=normal.getY(i);nrm[i*3+2]=normal.getZ(i);
    }
    for(let i=0;i<index.count;i++)ids[i]=index.getX(i);
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
export function foregroundLeafLOD(distance:number,errorWorld:number,pixelScale:number,currentlyLow:boolean):boolean{
    // Error estimate is conservative in the actual screen resolution. Never
    // simplify nearby leaves, and maintain hysteresis across animated zoom.
    if(distance<35||!Number.isFinite(distance)||!Number.isFinite(errorWorld)||!Number.isFinite(pixelScale)||errorWorld<0||pixelScale<=0)return false;
    return errorWorld*pixelScale/distance <= (currentlyLow ? .75 : .55);
}
type Lite={geometry:T.BufferGeometry;localError:number};
type Leaf={mesh:T.InstancedMesh;full:T.BufferGeometry;lite:T.BufferGeometry;bounds:T.Box3;errorWorld:number;low:boolean};

export class CityFoliageLOD {
    private readonly geometryCache=new WeakMap<T.BufferGeometry,Promise<Lite|undefined>>();
    private readonly inspected=new WeakSet<T.InstancedMesh>();
    private readonly leaves:Leaf[]=[];
    private pending=Promise.resolve();
    private lastEye=new T.Vector3(Infinity,Infinity,Infinity);
    private readonly direction=new T.Vector3();
    private readonly lastDirection=new T.Vector3(Infinity,Infinity,Infinity);
    private lastPixelScale=-1;
    private lastUpdate=-Infinity;
    private lastEnabled=false;
    private newLeaves=false;

    constructor(private readonly yieldFrame=yieldIdle){}

    private async build(full:T.BufferGeometry):Promise<Lite|undefined>{
        const hash=await foliageGeometryHash(full),row=hash&&certified.get(hash);
        if(!row||row.vertices!==full.getAttribute('position').count||row.originalIndices!==full.index?.count)return;
        if(!MeshoptDecoder.supported)return;
        await MeshoptDecoder.ready;
        const packed=Uint8Array.from(atob(row.compressed),x=>x.charCodeAt(0)),raw=new Uint8Array(row.lodIndices*row.stride);
        MeshoptDecoder.decodeGltfBuffer(raw,row.lodIndices,row.stride,packed,'TRIANGLES');
        const ids=row.stride===2?new Uint16Array(raw.buffer):new Uint32Array(raw.buffer);
        for(const i of ids)if(i>=row.vertices)return;
        const geometry=new T.BufferGeometry();
        for(const [name,attr] of Object.entries(full.attributes))geometry.setAttribute(name,attr);
        geometry.setIndex(new T.BufferAttribute(ids,1));
        if(!full.boundingBox)full.computeBoundingBox();
        if(!full.boundingSphere)full.computeBoundingSphere();
        geometry.boundingBox=full.boundingBox?.clone()??null;
        geometry.boundingSphere=full.boundingSphere?.clone()??null;
        return {geometry,localError:row.localError};
    }

    track(root:T.Object3D):void{
        root.updateWorldMatrix(true,true);
        root.traverseVisible(object=>{
            if(!(object instanceof T.InstancedMesh)||this.inspected.has(object)||!object.name.includes('(tile instances)')||
                !(object.material instanceof T.MeshStandardMaterial)||!leafMaterial.test(object.material.name)||
                object.material.transparent||Object.values(object.material).some(v=>v instanceof T.Texture)||!object.geometry.index)return;
            this.inspected.add(object);
            const full=object.geometry;
            // Avoid decoding and hashing geometry that cannot be a certified stream.
            const vertices=full.getAttribute('position')?.count;
            if(!certifiedSizes.has(vertices+':'+full.index?.count))return;
            let pending=this.geometryCache.get(full);
            if(!pending){
                // One geometry per browser yield; never compile or upload extra
                // index buffers on the critical first city draw.
                pending=this.pending.then(async()=>{await this.yieldFrame();return this.build(full);}).catch(()=>undefined);
                this.geometryCache.set(full,pending);
                this.pending=pending.then(()=>undefined);
            }
            void pending.then(lite=>{
                if(!lite||object.geometry!==full)return;
                // Capture exact world-space tile bounds; instances are stationary.
                object.updateWorldMatrix(true,false);
                if(!object.boundingBox)object.computeBoundingBox();
                const bounds=object.boundingBox?.clone().applyMatrix4(object.matrixWorld);
                if(!bounds||bounds.isEmpty())return;
                const matrix=new T.Matrix4(),world=new T.Matrix4();let scale=0;
                for(let i=0;i<object.count;i++){
                    object.getMatrixAt(i,matrix);world.multiplyMatrices(object.matrixWorld,matrix);
                    scale=Math.max(scale,world.getMaxScaleOnAxis());
                }
                this.leaves.push({mesh:object,full,lite:lite.geometry,bounds,errorWorld:scale*lite.localError,low:false});
                this.newLeaves=true;
            }).catch(()=>undefined);
        });
    }

    update(camera:T.PerspectiveCamera,physicalHeight:number,enabled:boolean,now=performance.now()):void{
        const pixelScale=Math.abs(camera.projectionMatrix.elements[5])*physicalHeight*.5;
        const distance=this.lastEye.distanceToSquared(camera.position);
        camera.getWorldDirection(this.direction);
        const angle=this.lastDirection.distanceToSquared(this.direction);
        if(!this.newLeaves&&enabled===this.lastEnabled&&Math.abs(pixelScale-this.lastPixelScale)<.01&&distance<.01&&angle<1e-6)return;
        if(!this.newLeaves&&enabled===this.lastEnabled&&Math.abs(pixelScale-this.lastPixelScale)<.01&&distance<.25&&angle<1e-4&&now-this.lastUpdate<100)return;
        this.lastEye.copy(camera.position);this.lastDirection.copy(this.direction);this.lastPixelScale=pixelScale;this.lastEnabled=enabled;this.lastUpdate=now;this.newLeaves=false;
        for(const leaf of this.leaves){
            const d=this.direction,eye=camera.position,b=leaf.bounds;
            // Perspective scales with camera-space depth, not radial distance.
            // Use the nearest depth of the whole tile to preserve the subpixel
            // error ceiling even toward the edge of a wide viewport.
            const depth=d.x*((d.x>=0?b.min.x:b.max.x)-eye.x)+
                d.y*((d.y>=0?b.min.y:b.max.y)-eye.y)+d.z*((d.z>=0?b.min.z:b.max.z)-eye.z);
            const low=enabled&&foregroundLeafLOD(Math.min(depth,b.distanceToPoint(eye)),leaf.errorWorld,pixelScale,leaf.low);
            if(low!==leaf.low){leaf.mesh.geometry=low?leaf.lite:leaf.full;leaf.low=low;}
        }
    }

    profile(){return {eligible:this.leaves.length,low:this.leaves.filter(x=>x.low).length,trianglesSaved:this.leaves.reduce((s,x)=>s+(x.low?((x.full.index!.count-x.lite.index!.count)/3)*x.mesh.count:0),0)};}
}