/** Avoid the otherwise unconditional GPU morph textures for a static project
 * whose authored default weights are all zero. Keep the original geometry and
 * weights; the actual morph geometry returns as soon as any weight becomes
 * nonzero, before culling/shadows/render. Only opt in audited exterior shells. */
import * as T from 'three';
type Entry={mesh:T.Mesh;original:T.BufferGeometry;plain:T.BufferGeometry};
export class ProjectZeroMorphGeometry {
    private readonly entries:Entry[]=[];
    private readonly known=new WeakSet<T.Mesh>();
    private readonly copies=new WeakMap<T.BufferGeometry,T.BufferGeometry>();
    readonly stats={meshes:0,estimatedTextureBytes:0};
    track(root:T.Object3D):void{
        root.traverse(o=>{
            if(!(o instanceof T.Mesh)||o.type!=='Mesh'||this.known.has(o)||o.userData.projectWindowPreview||
                !o.morphTargetInfluences?.length||o.morphTargetInfluences.some(w=>w!==0))return;
            const mats=Array.isArray(o.material)?o.material:[o.material];
            // Late paving may replace geometry/UVs; leave such surfaces alone.
            if(mats.some(m=>/city v\d|paving|sidewalk|walkway|lift/i.test(m.name)))return;
            const g:T.BufferGeometry=o.geometry,pos=g.getAttribute('position'),targets=g.morphAttributes.position;
            if(!pos||!targets?.length||targets.length!==o.morphTargetInfluences.length)return;
            let plain=this.copies.get(g);
            if(!plain){
                plain=new T.BufferGeometry();
                for(const [name,attribute] of Object.entries(g.attributes))plain.setAttribute(name,attribute);
                plain.setIndex(g.index);
                for(const group of g.groups)plain.addGroup(group.start,group.count,group.materialIndex);
                plain.setDrawRange(g.drawRange.start,g.drawRange.count);
                if(!g.boundingBox)g.computeBoundingBox();
                if(!g.boundingSphere)g.computeBoundingSphere();
                // Keep full authored bounds (including possible morph extents).
                plain.boundingBox=g.boundingBox?.clone()??null;
                plain.boundingSphere=g.boundingSphere?.clone()??null;
                plain.userData={...g.userData};plain.name=g.name;
                this.copies.set(g,plain);
                // Three's RGBA32F array texture uses one texel per vertex for
                // each present position/normal/color morph attribute.
                const stride=g.morphAttributes.color?3:g.morphAttributes.normal?2:1;
                this.stats.estimatedTextureBytes+=pos.count*targets.length*stride*16;
            }
            this.known.add(o);this.entries.push({mesh:o,original:g,plain});this.stats.meshes++;
            o.geometry=plain;
        });
    }
    update():void{
        for(const {mesh,original,plain} of this.entries){
            if(mesh.geometry!==original&&mesh.geometry!==plain)continue;
            const weights=mesh.morphTargetInfluences;
            const zero=weights?.length===original.morphAttributes.position?.length&&weights?.every(w=>w===0);
            const wanted=zero?plain:original;
            if(mesh.geometry!==wanted)mesh.geometry=wanted;
        }
    }
}
