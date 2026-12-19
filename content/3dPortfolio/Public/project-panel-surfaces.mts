// Fit each interactive photo to the full authored frame, not to the formerly baked default image.
import { Vector3, type Mesh } from 'three';

export type ExhibitDimensions = { width:number; height:number };

function exhibitTextureAxes(mesh: Mesh): {uAxis:Vector3; vAxis:Vector3} | undefined {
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
        return {uAxis,vAxis};
    }
}

export function exhibitWorldDimensions(mesh: Mesh): ExhibitDimensions | undefined {
    const axes=exhibitTextureAxes(mesh);
    if (!axes) return;
    mesh.updateWorldMatrix(true,false);
    const origin=new Vector3().setFromMatrixPosition(mesh.matrixWorld);
    const worldLength=(axis: Vector3)=>axis.applyMatrix4(mesh.matrixWorld).distanceTo(origin);
    const width=worldLength(axes.uAxis), height=worldLength(axes.vAxis);
    if (width>0 && height>0) return {width,height};
}

export function openExhibitFrame(mesh: Mesh): (ExhibitDimensions & {restore:()=>void}) | undefined {
    const axes=exhibitTextureAxes(mesh);
    if (!axes) return;
    const {uAxis,vAxis}=axes;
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

export const exhibitBody = .90;
export const exhibitPagerEdge = .28;

export function paintExhibitFooter(ctx: CanvasRenderingContext2D, width: number, height: number, label: string,
    variant: 'photos'|'reviews'|'about', pages=false): void {
    const top=Math.round(height*exhibitBody), strip=height-top, mid=top+strip/2;
    const accent=variant==='about'?'#c5cde5':variant==='reviews'?'#b9dfed':'#c3dce9';
    const plate=ctx.createLinearGradient(0,top,0,height);
    plate.addColorStop(0,'#2d4253'); plate.addColorStop(1,'#182633');
    ctx.fillStyle=plate; ctx.fillRect(0,top,width,strip);
    ctx.fillStyle='#7792a5'; ctx.fillRect(0,top,width,Math.max(1,height*.0025));
    if(pages) {
        ctx.fillStyle='#1726337d';
        ctx.fillRect(0,top,width*exhibitPagerEdge,strip);
        ctx.fillRect(width*(1-exhibitPagerEdge),top,width*exhibitPagerEdge,strip);
        ctx.fillStyle='#688295';
        for(const x of [exhibitPagerEdge,1-exhibitPagerEdge]) ctx.fillRect(width*x,top+strip*.2,Math.max(1,width*.0016),strip*.6);
    }
    ctx.fillStyle=accent; ctx.strokeStyle=accent;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    const labelWidth=width*(pages?.40:variant==='about'?.66:.84);
    let font=Math.min(strip*.53,width*.043);
    ctx.font='650 '+font+'px system-ui';
    const measured=ctx.measureText(label).width;
    if(measured>labelWidth) { font*=labelWidth/measured; ctx.font='650 '+font+'px system-ui'; }
    ctx.fillText(label,width*.5,mid);
    const arrow=(x:number, direction:-1|1)=>{
        const spread=Math.min(width*.021,strip*.16);
        const px=width*x;
        ctx.beginPath(); ctx.lineWidth=Math.max(1,spread*.30); ctx.lineCap='round'; ctx.lineJoin='round';
        ctx.moveTo(px-direction*spread,mid-spread);
        ctx.lineTo(px+direction*spread*.45,mid);
        ctx.lineTo(px-direction*spread,mid+spread); ctx.stroke();
    };
    if(pages) { arrow(exhibitPagerEdge/2,-1); arrow(1-exhibitPagerEdge/2,1); }
    else if(variant==='about') arrow(.88,1);
}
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

