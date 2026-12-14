// Fit each interactive photo to the full authored frame, not to the formerly baked default image.
import { Vector3, type Mesh } from 'three';

export type ExhibitDimensions = { width:number; height:number };

export function openExhibitFrame(mesh: Mesh): (ExhibitDimensions & {restore:()=>void}) | undefined {
    const geometry=mesh.geometry;
    const pos=geometry.getAttribute('position'), uv=geometry.getAttribute('uv'), index=geometry.index;
    if(!pos||!uv) return;
    const va=new Vector3(), vb=new Vector3(), vc=new Vector3();
    const uAxis=new Vector3(), vAxis=new Vector3();
    // Recover the length represented by one texture unit from the actual plane triangles.
    const count=Math.min(index?.count??pos.count,60);
    for(let i=0;i+2<count;i+=3) {
        const a=index?.getX(i)??i, b=index?.getX(i+1)??i+1, c=index?.getX(i+2)??i+2;
        const ub=uv.getX(b)-uv.getX(a), vbUv=uv.getY(b)-uv.getY(a);
        const uc=uv.getX(c)-uv.getX(a), vcUv=uv.getY(c)-uv.getY(a);
        const det=ub*vcUv-vbUv*uc;
        if(Math.abs(det)<1e-8) continue;
        va.fromBufferAttribute(pos,a);
        vb.fromBufferAttribute(pos,b).sub(va);
        vc.fromBufferAttribute(pos,c).sub(va);
        uAxis.copy(vb).multiplyScalar(vcUv).addScaledVector(vc,-vbUv).divideScalar(det);
        vAxis.copy(vc).multiplyScalar(ub).addScaledVector(vb,-uc).divideScalar(det);
        break;
    }
    const original=mesh.scale.clone();
    const nominalW=Number(mesh.userData.width_m), nominalH=Number(mesh.userData.height_m);
    const matches=(a:number,b:number)=> b>0 && Math.abs(a/b-1)<.025;
    // The audited GLBs used per-photo X/Z or Y scaling as a static form of contain.
    // Replace it only when the unscaled UV plane matches both authored dimensions.
    if(mesh.userData.fit==='contain' && matches(uAxis.length(),nominalW) && matches(vAxis.length(),nominalH)) {
        mesh.scale.set(1,1,1);
        mesh.updateMatrix();
    }
    const width=uAxis.multiply(mesh.scale).length(),height=vAxis.multiply(mesh.scale).length();
    if(!(width>0&&height>0)) return;
    return {width,height,restore:()=>{mesh.scale.copy(original);mesh.updateMatrix();}};
}

export const exhibitBody = .82;
export function exhibitTexturePixels(frame:ExhibitDimensions, image?:ExhibitDimensions,
    focus=false): ExhibitDimensions {
    const ratio=frame.width/frame.height;
    const preview=Math.min(800,800*ratio);
    // Source height requires enough room above the footer to retain one texel per source pixel.
    const source=image ? Math.max(image.width,image.height*ratio/exhibitBody) : 1500*Math.min(1,ratio);
    const maxWidth=Math.min(2048,2048*ratio);
    const width=Math.max(2,Math.round(focus?Math.min(maxWidth,Math.max(preview,source)):preview));
    const height=Math.max(2,Math.min(focus?2048:800,Math.round(width/ratio)));
    return {width,height};
}

