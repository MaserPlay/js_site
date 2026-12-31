// Render-only merging of audited tiny static infrastructure. This is intentionally
// narrower than generic mesh merging: signal lenses, lift machinery, actors,
// authored dynamic materials and collision are never substituted.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const staticMaterials=new Set([
    'Y55 / housing', // Lens materials are distinct and independently animated.
    'Mobility / apron / road_sidewalk',
    'Mobility / parking paint',
    'City v06 / cast drain metal',
]);
const acceptedAttributes=new Set(['position','normal','uv','uv1','uv2','uv3','color','tangent']);
type StaticMesh=T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;

function eligible(object:T.Object3D):object is StaticMesh {
    if(!(object instanceof T.Mesh)||object.type!=='Mesh'||object.children.length||
        !(object.material instanceof T.MeshStandardMaterial)||object.material.constructor!==T.MeshStandardMaterial||
        !staticMaterials.has(object.material.name)||object.material.transparent||!object.material.depthWrite||
        !object.material.depthTest||!object.material.colorWrite||!object.material.fog||!object.frustumCulled||
        object.material.onBeforeCompile!==T.Material.prototype.onBeforeCompile||
        object.material.customProgramCacheKey!==T.Material.prototype.customProgramCacheKey||
        object.onBeforeRender!==T.Object3D.prototype.onBeforeRender||
        object.onAfterRender!==T.Object3D.prototype.onAfterRender||
        object.matrixWorld.determinant()<=0||object.morphTargetInfluences?.length||
        Object.keys(object.geometry.morphAttributes).length)return false;
    const g=object.geometry,p=g.getAttribute('position'),n=g.getAttribute('normal'),index=g.index;
    if(!p||!n||p.itemSize!==3||n.itemSize!==3||!index||index.count%3||
        p.count>512||g.groups.length||g.drawRange.start!==0||g.drawRange.count<index.count)return false;
    // These authored assets use Float32 vertex attributes. Do not requantize
    // normalized/interleaved positions or normals just to save a draw.
    if(Object.entries(g.attributes).some(([name,a])=>!acceptedAttributes.has(name)||
        !(a instanceof T.BufferAttribute)||a.normalized||!(a.array instanceof Float32Array)||a.count!==p.count))return false;
    for(let parent:T.Object3D|null=object;parent;parent=parent.parent)if(!parent.visible)return false;
    return true;
}

export type StaticSmallBatchStats={sources:number;batches:number;vertices:number;indices:number};

export function smallCityBatchesEnabled(search:string,mobile:boolean,verifiedCollision:boolean):boolean {
    const choice=new URLSearchParams(search).get('city-small-batches');
    return verifiedCollision&&choice!=='0'&&(mobile||choice==='1');
}

/** Merge tiny meshes sharing the exact material into local 24-metre tiles.
 * Original geometry, metadata, world transforms and collision nodes remain
 * untouched. Only originals successfully represented by a visual batch hide. */
export function mergeSmallCityBatches(city:T.Object3D,tileSize=24):StaticSmallBatchStats {
    const stats:StaticSmallBatchStats={sources:0,batches:0,vertices:0,indices:0};
    if(!Number.isFinite(tileSize)||tileSize<=0)return stats;
    city.updateWorldMatrix(true,true);
    const toCity=city.matrixWorld.clone().invert(),local=new T.Matrix4(),center=new T.Vector3();
    const groups=new Map<string,{x:number;z:number;sources:StaticMesh[]}>();
    city.traverse(object=>{
        if(!eligible(object))return;
        const g=object.geometry;
        if(!g.boundingBox)g.computeBoundingBox();
        if(!g.boundingBox||g.boundingBox.isEmpty())return;
        g.boundingBox.getCenter(center).applyMatrix4(local.multiplyMatrices(toCity,object.matrixWorld));
        const x=Math.floor(center.x/tileSize),z=Math.floor(center.z/tileSize);
        const layout=JSON.stringify(Object.entries(g.attributes).map(([name,a])=>[name,a.itemSize]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
        const key=JSON.stringify([object.material.uuid,layout,x,z,object.layers.mask,object.renderOrder,+object.castShadow,+object.receiveShadow]);
        const group=groups.get(key);
        if(group)group.sources.push(object);else groups.set(key,{x,z,sources:[object]});
    });
    const batchRoot=new T.Group();batchRoot.name='Static tiny infrastructure batches';
    const shift=new T.Matrix4();
    for(const {x,z,sources} of groups.values()){
        if(sources.length<2)continue;
        const count=sources.reduce((sum,m)=>sum+m.geometry.getAttribute('position').count,0);
        if(count>16384)continue;
        // Rebase close to the tile to minimize rounding in baked transforms.
        const originX=(x+.5)*tileSize,originZ=(z+.5)*tileSize;
        shift.makeTranslation(-originX,0,-originZ);
        const clones=sources.map(m=>m.geometry.clone().applyMatrix4(local.multiplyMatrices(toCity,m.matrixWorld).premultiply(shift)));
        const merged=mergeGeometries(clones,false);
        for(const clone of clones)clone.dispose();
        if(!merged)continue;
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        const first=sources[0]!;
        const batch=new T.Mesh(merged,first.material);
        batch.name=first.material.name+' (small static tile)';
        batch.position.set(originX,0,originZ);batch.layers.mask=first.layers.mask;
        batch.renderOrder=first.renderOrder;batch.castShadow=first.castShadow;batch.receiveShadow=first.receiveShadow;
        batchRoot.add(batch);
        for(const source of sources)source.visible=false;
        stats.sources+=sources.length;stats.batches++;stats.vertices+=count;stats.indices+=merged.index!.count;
    }
    if(batchRoot.children.length)city.add(batchRoot);
    return stats;
}