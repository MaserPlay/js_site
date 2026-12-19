import { Box3, Vector3, type Object3D, Mesh } from 'three';
import type { StreetGround } from './city-street-walk.mjs';

type Face = { a:Vector3; b:Vector3; c:Vector3; top:boolean; floor:boolean; lo:number; hi:number };
const tile = .85;
const bodyRadius = .20;
const bucket = (x:number,z:number) => Math.floor(x/tile)+','+Math.floor(z/tile);
const exterior = /pedestrian stone|roof|solar|landscape|service enamel|bevel edge|lift steel|river|courtyard|^city v/i;
const floorName = /(?:\b|[•/])floor\b|^CP.*paving|^sandlight$|^stone$/i;
type Point = {x:number;z:number};

function floorAt(face: Face,x:number,z:number): number | undefined {
    if (!face.top) return;
    const {a,b,c}=face;
    const dx=x-a.x, dz=z-a.z;
    const ux=b.x-a.x, uz=b.z-a.z, vx=c.x-a.x, vz=c.z-a.z;
    const det=ux*vz-uz*vx;
    if (Math.abs(det)<1e-8) return;
    const u=(dx*vz-dz*vx)/det, v=(ux*dz-uz*dx)/det;
    if(u<-.00001||v<-.00001||u+v>1.00001) return;
    return a.y+u*(b.y-a.y)+v*(c.y-a.y);
}
function segmentDistanceSq(x:number,z:number,a:Point,b:Point) {
    const dx=b.x-a.x,dz=b.z-a.z, length=dx*dx+dz*dz;
    const t=length>0?Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/length)):0;
    return (x-a.x-t*dx)**2+(z-a.z-t*dz)**2;
}
function cutsBody(face:Face,x:number,y:number,z:number): boolean {
    if (y<=face.lo+1e-6 || y>=face.hi-1e-6) return false;
    const {a,b,c}=face;
    let first: Point | undefined;
    for(const [p,q] of [[a,b],[b,c],[c,a]] as const) {
        if ((p.y>y)===(q.y>y)) continue;
        const t=(y-p.y)/(q.y-p.y), hit={x:p.x+t*(q.x-p.x),z:p.z+t*(q.z-p.z)};
        if(first) return segmentDistanceSq(x,z,first,hit)<bodyRadius*bodyRadius;
        first=hit;
    }
    return false;
}

/** A small spatial index built from the actual shell and deferred room, not a fallback plane. */
export class RoomWalkSpace {
    readonly bounds: Box3;
    private readonly faces=new Map<string,Face[]>();
    readonly eyeHeight: number;
    private readonly into: Vector3;

    constructor(root:Object3D, private readonly door:Vector3, private readonly entry:Vector3,
        private readonly floors:readonly number[], eyeHeight:number) {
        this.eyeHeight=eyeHeight;
        this.into=entry.clone().sub(door);this.into.y=0;this.into.normalize();
        const origin=entry;
        this.bounds=new Box3(new Vector3(origin.x-25,origin.y-6,origin.z-25),new Vector3(origin.x+25,origin.y+9,origin.z+25));
        const n=new Vector3(), u=new Vector3(), v=new Vector3();
        root.updateWorldMatrix(true,true);
        root.traverse(node=>{
            if (!(node instanceof Mesh) || node.userData.projectWindowPreview || node.userData.exhibitBack) return;
            const geo=node.geometry, pos=geo.getAttribute('position'), indices=geo.getIndex();
            if (!pos) return;
            const materials=Array.isArray(node.material)?node.material:[node.material];
            const groups=Array.isArray(node.material)?geo.groups:[{start:0,count:indices?.count??pos.count,materialIndex:0}];
            for(const group of groups) {
                const name=materials[group.materialIndex??0]?.name??'';
                if(exterior.test(name)) continue;
                for(let i=group.start;i+2<group.start+group.count;i+=3) {
                    const a=new Vector3().fromBufferAttribute(pos,indices?.getX(i)??i).applyMatrix4(node.matrixWorld);
                    const b=new Vector3().fromBufferAttribute(pos,indices?.getX(i+1)??i+1).applyMatrix4(node.matrixWorld);
                    const c=new Vector3().fromBufferAttribute(pos,indices?.getX(i+2)??i+2).applyMatrix4(node.matrixWorld);
                    const lo=Math.min(a.y,b.y,c.y),hi=Math.max(a.y,b.y,c.y);
                    if (!floors.some(f=>hi>=f-.4&&lo<=f+eyeHeight+.25)) continue;
                    const top=n.crossVectors(u.subVectors(b,a),v.subVectors(c,a)).normalize().y>.64;
                    if(!top&&hi-lo<.025) continue;
                    const f={a,b,c,lo,hi,top,floor:floorName.test(name)};
                    const x1=Math.max(this.bounds.min.x,Math.min(a.x,b.x,c.x)-bodyRadius);
                    const x2=Math.min(this.bounds.max.x,Math.max(a.x,b.x,c.x)+bodyRadius);
                    const z1=Math.max(this.bounds.min.z,Math.min(a.z,b.z,c.z)-bodyRadius);
                    const z2=Math.min(this.bounds.max.z,Math.max(a.z,b.z,c.z)+bodyRadius);
                    for(let x=Math.floor(x1/tile);x<=Math.floor(x2/tile);x++)
                    for(let z=Math.floor(z1/tile);z<=Math.floor(z2/tile);z++) {
                        const k=x+','+z, bin=this.faces.get(k)??[];
                        if(!bin.length) this.faces.set(k,bin);
                        bin.push(f);
                    }
                }
            }
        });
    }

    readonly ground:StreetGround=(x,z,low,high)=>{
        // The doorway is an explicit exit; don't drift outdoors with indoor controls.
        if ((x-this.door.x)*this.into.x+(z-this.door.z)*this.into.z<.22) return;
        const faces=this.faces.get(bucket(x,z));
        if(!faces) return;
        let named:number|undefined, generic:number|undefined;
        for(const f of faces) {
            const y=floorAt(f,x,z);
            if(y===undefined||y<low||y>high||!this.floors.some(ref=>Math.abs(ref-y)<.42)) continue;
            if(f.floor) named=Math.max(named??-Infinity,y);
            else generic=Math.max(generic??-Infinity,y);
        }
        const height=named??generic;
        if(height===undefined) return;
        for (const y of [height+.16,height+.48,height+.95,height+this.eyeHeight-.12]) {
            if(faces.some(f=>cutsBody(f,x,y,z))) return;
        }
        return height;
    };

    /** Connect arbitrary positions to the existing authored stair/exit poses. */
    route(from:Vector3,to:Vector3):Vector3[] | undefined {
        const height=from.y-this.eyeHeight;
        const at=(x:number,z:number)=>this.ground(x,z,height-.30,height+.3);
        const clearLine=(a:Point,b:Point)=>{
            const count=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.16));
            for(let i=1;i<=count;i++) if(at(a.x+(b.x-a.x)*i/count,a.z+(b.z-a.z)*i/count)===undefined) return false;
            return true;
        };
        if (Math.hypot(to.x-from.x,to.z-from.z)<.12) return [];
        if (clearLine(from,to)) return [to.clone()];
        const step=.42, range=34;
        const queue=[{x:0,z:0,path:[] as Vector3[]}], seen=new Set(['0,0']);
        for(let cursor=0;cursor<queue.length && cursor<2200;cursor++) {
            const node=queue[cursor], x=from.x+node.x*step,z=from.z+node.z*step;
            if(Math.hypot(x-to.x,z-to.z)<1.3&&clearLine({x,z},to)) return [...node.path,to.clone()];
            for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
                const nx=node.x+dx,nz=node.z+dz,k=nx+','+nz;
                if(Math.abs(nx)>range||Math.abs(nz)>range||seen.has(k)) continue;
                seen.add(k);
                const px=from.x+nx*step,pz=from.z+nz*step,py=at(px,pz);
                if(py===undefined||!clearLine({x,z},{x:px,z:pz})) continue;
                queue.push({x:nx,z:nz,path:[...node.path,new Vector3(px,py+this.eyeHeight,pz)]});
            }
        }
    }

    get entryPose(): Vector3 { return this.entry; }
}
