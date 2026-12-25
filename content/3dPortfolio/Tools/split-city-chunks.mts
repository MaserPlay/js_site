// Audited v13 partition: independent urban buildings and static decorative
// roots stream spatially; road, pedestrian/traffic anchors, actual lamp lenses,
// collision surfaces, billboards and animation-dependent objects stay resident.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { Box3, Frustum, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { buildPart } from './split-city-startup.mjs';

export const sourceSha256 = '6b5fe4481c7ae059116aef87494c54465cf78d1b7493aa6d3ad575a171381697';
const sha = (value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const startupCamera = new Vector3(0,22,12);
const initialRadius = 138, cellSize = 80;
type Bounds = [number,number,number,number,number,number];
type NodeExtras = {web_role?:string;web_id?:string;urban_template_key?:string;web_signal_aspect?:unknown;city_urban_house?:boolean;[key:string]:unknown};
type GltfNode = {name?:string;mesh?:number;children?:number[];matrix?:number[];translation?:number[];rotation?:number[];scale?:number[];extras?:NodeExtras;[key:string]:unknown};
type GltfMaterial={name?:string};
type GltfPrimitive={attributes:{POSITION:number};material:number;[key:string]:unknown};
type GltfMesh={primitives:GltfPrimitive[];[key:string]:unknown};
type GltfDocument={scenes:{nodes:number[]}[];nodes:GltfNode[];meshes:GltfMesh[];materials:GltfMaterial[];accessors:{min?:number[];max?:number[]}[]};
type StreamRoot={nodeId:number;sourceRoot:number;id:string;bounds:Bounds;colliders:Bounds[];family:string};
type PartFile={file:string;bytes:number;gzipBytes:number;sha256:string};
type ChunkPart=PartFile&{id:string;entries:Omit<StreamRoot,'nodeId'|'family'>[]};
const decorName=/^(?:Garden v\d+|Infill (?:court shrub|court tree|v\d+)|Frontage v\d+|North garden (?:shrub|tree|bench)|South garden (?:planting|tree|bench)|Lawn v\d+|Pocket (?:shrub|herbs|bench|tree) v\d+|Courtyard (?:shrub|tree)|Garden bed v\d+|Fairground (?:island shrubs|shrub|tree|island tree|bench)|Community park (?:shrub|tree)|Lift garden (?:planting|tree|bench)|Park (?:grass tuft|shrub)|Street tree|Skyline v\d+|Urban district v\d+|URBAN|Street v\d+.*building$|Court v\d+)/i;
const walkMaterial=/\/\s*(?:road_asphalt|road_sidewalk|road_path)(?:\s*\/|$)|pedestrian stone|exposition.*paving|courtyard pedestrian paving|turning apron asphalt|civic_paving|^CP.*paving$/i;
const lightMaterial=/\/\s*(?:road_lamp_lens|warm opal diffuser)$/i;
const wallMaterial=/\/\s*(?:urban_wall|identity_wall|civic_wall)(?:\s*\/|$)/i;
const civicModel=/^CIVIC.*Geometry Nodes$/;
const materialName=(doc:GltfDocument,p:GltfPrimitive)=>doc.materials[p.material]?.name??'';
const mustStay=(doc:GltfDocument,p:GltfPrimitive)=>walkMaterial.test(materialName(doc,p))||lightMaterial.test(materialName(doc,p));

function parse(bytes:Buffer):[GltfDocument,Buffer] {
    if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid GLB');
    const length=bytes.readUInt32LE(12);
    return [JSON.parse(bytes.toString('utf8',20,20+length)),bytes.subarray(28+length)];
}
function boundsOf(doc:GltfDocument,node:GltfNode,primitives:readonly GltfPrimitive[]):Bounds {
    const matrix=node.matrix?new Matrix4().fromArray(node.matrix):new Matrix4().compose(
        new Vector3().fromArray(node.translation??[0,0,0]),
        new Quaternion().fromArray(node.rotation??[0,0,0,1]),
        new Vector3().fromArray(node.scale??[1,1,1]));
    const box=new Box3();
    for(const primitive of primitives){
        const a=doc.accessors[primitive.attributes.POSITION];
        if(!a?.min||!a?.max)throw Error('Missing position bounds');
        box.union(new Box3(new Vector3().fromArray(a.min),new Vector3().fromArray(a.max)).applyMatrix4(matrix));
    }
    return [...box.min.toArray(),...box.max.toArray()] as Bounds;
}
function distance(b:Bounds,x:number,z:number):number {
    return Math.hypot(Math.max(b[0]-x,0,x-b[3]),Math.max(b[2]-z,0,z-b[5]));
}
function initialVisible(b:Bounds,aspect:number):boolean{
    if(distance(b,startupCamera.x,startupCamera.z)>initialRadius+1)return false;
    const camera=new PerspectiveCamera(75,aspect);camera.position.copy(startupCamera);camera.lookAt(0,2,-20);camera.updateMatrixWorld();
    const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    return frustum.intersectsBox(new Box3(
        new Vector3(b[0]-1,b[1]-1,b[2]-1),new Vector3(b[3]+1,b[4]+1,b[5]+1)));
}
function describe(file:string,bytes:Buffer):PartFile{
    return {file,bytes:bytes.length,gzipBytes:gzipSync(bytes).length,sha256:sha(bytes)};
}
function independentRoot(doc:GltfDocument,node:GltfNode):boolean {
    return node.mesh!==undefined&&!node.children?.length&&
        !node.extras?.web_signal_aspect && (!node.extras?.web_role||node.extras.web_role==='building')&&
        doc.meshes[node.mesh].primitives.every(p=>!mustStay(doc,p));
}
function colliderBoxes(doc:GltfDocument,node:GltfNode,primitives:readonly GltfPrimitive[]):Bounds[] {
    if(node.extras?.web_role==='building')return [boundsOf(doc,node,primitives)];
    return primitives.filter(p=>wallMaterial.test(materialName(doc,p))).map(p=>boundsOf(doc,node,[p]));
}

export function splitCityChunks(source:Buffer){
    if(sha(source)!==sourceSha256)throw Error('Expected the audited city startup pack');
    const [doc,binary]=parse(source);
    const roots=doc.scenes[0].nodes.slice();
    const uses=new Map<number,number[]>();
    for(const [i,node] of doc.nodes.entries())if(node.mesh!==undefined){
        const list=uses.get(node.mesh)??[];list.push(i);uses.set(node.mesh,list);
    }
    const candidates=new Set(roots.filter(i=>decorName.test(doc.nodes[i].name??'')&&independentRoot(doc,doc.nodes[i])));
    // If a mesh is also needed by the core, do not ship another copy of it.
    const eligible=new Set([...candidates].filter(i=>uses.get(doc.nodes[i].mesh!)!.every(j=>candidates.has(j))));
    const stream:StreamRoot[]=[];
    const coreRoots=roots.filter(i=>!eligible.has(i));
    for(const id of eligible){
        const node=doc.nodes[id],primitives=doc.meshes[node.mesh!].primitives;
        const family=node.extras?.urban_template_key?'template:'+node.extras.urban_template_key:'mesh:'+node.mesh;
        stream.push({nodeId:id,sourceRoot:id,id:'node-'+id,bounds:boundsOf(doc,node,primitives),
            colliders:colliderBoxes(doc,node,primitives),family});
    }
    // Eight standalone civic structures mix heavy visual geometry with very
    // small pedestrian surfaces. Preserve the original ground mesh in the core
    // and move only the non-walkable primitives; no primitive is re-encoded.
    for(const id of coreRoots){
        const node=doc.nodes[id];
        if(!civicModel.test(node.name??'')||node.mesh===undefined||node.children?.length||
            node.extras?.web_role||uses.get(node.mesh)?.length!==1)continue;
        const mesh=doc.meshes[node.mesh];
        const core=mesh.primitives.filter(p=>mustStay(doc,p));
        const visual=mesh.primitives.filter(p=>!mustStay(doc,p));
        if(!core.length||!visual.length)continue;
        const oldMesh=node.mesh, chunkMesh=doc.meshes.length;
        doc.meshes.push({...mesh,primitives:visual});
        doc.meshes[oldMesh]={...mesh,primitives:core};
        const chunkNode=doc.nodes.length;
        doc.nodes.push({...node,name:node.name+' (streamed facade)',mesh:chunkMesh});
        stream.push({nodeId:chunkNode,sourceRoot:id,id:'node-'+id+'-visual',bounds:boundsOf(doc,node,visual),
            colliders:colliderBoxes(doc,node,visual),family:'civic:'+id});
    }
    if(stream.length<1000||stream.filter(x=>x.colliders.length>0).length<40)throw Error('Unexpected audited chunk candidates');
    const families=new Map<string,StreamRoot[]>();
    for(const root of stream){const family=families.get(root.family)??[];family.push(root);families.set(root.family,family);}
    const cells=new Map<string,StreamRoot[]>();
    for(const family of families.values()){
        const nearest=family.reduce((a,b)=>distance(a.bounds,startupCamera.x,startupCamera.z)<=distance(b.bounds,startupCamera.x,startupCamera.z)?a:b);
        const b=nearest.bounds;
        // Do not accidentally pull an unrelated off-screen family into a
        // first-view chunk just because it happens to occupy the same cell.
        const view=family.some(root=>initialVisible(root.bounds,9/16))?0:
            family.some(root=>initialVisible(root.bounds,16/9))?1:2;
        const key=[view,Math.floor((b[0]+b[3])/2/cellSize),Math.floor((b[2]+b[5])/2/cellSize)].join(':');
        const cell=cells.get(key)??[];cell.push(...family);cells.set(key,cell);
    }
    const files=new Map<string,Buffer>();
    const coreBytes=buildPart(doc,binary,coreRoots);
    const core=describe('city-core.glb',coreBytes);files.set(core.file,coreBytes);
    const chunks:ChunkPart[]=[];
    const ordered=[...cells.values()].sort((a,b)=>Math.min(...a.map(n=>distance(n.bounds,startupCamera.x,startupCamera.z)))-Math.min(...b.map(n=>distance(n.bounds,startupCamera.x,startupCamera.z))));
    for(const [index,nodes] of ordered.entries()){
        const id='city-chunk-'+String(index+1).padStart(2,'0');
        const bytes=buildPart(doc,binary,nodes.map(node=>node.nodeId));
        const desc=describe(id+'.glb',bytes);files.set(desc.file,bytes);
        chunks.push({...desc,id,entries:nodes.map(({id,sourceRoot,bounds,colliders})=>({id,sourceRoot,bounds,colliders}))});
    }
    return {files,manifest:{version:2,sourceSha256,source:describe('city.startup.meshopt.glb',source),core,chunks,initialRadius,initialPosition:startupCamera.toArray()}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
    const [,,input,directory]=process.argv;
    if(!input||!directory)throw Error('Usage: node split-city-chunks.mts city.startup.meshopt.glb chunks-v2');
    if(existsSync(directory))throw Error('Output already exists; choose a new directory');
    const {files,manifest}=splitCityChunks(readFileSync(input));
    mkdirSync(directory,{recursive:true});
    for(const [name,bytes] of files)writeFileSync(join(directory,name),bytes,{flag:'wx'});
    writeFileSync(join(directory,'manifest.json'),JSON.stringify(manifest)+'\n',{flag:'wx'});
    const size=(parts:readonly PartFile[])=>({bytes:parts.reduce((s,c)=>s+c.bytes,0),gzipBytes:parts.reduce((s,c)=>s+c.gzipBytes,0)});
    const initial=(aspect:number)=>[manifest.core,...manifest.chunks.filter(c=>c.entries.some(n=>initialVisible(n.bounds,aspect)))];
    console.log(JSON.stringify({source:manifest.source,core:manifest.core,total:size([manifest.core,...manifest.chunks]),
        desktop:size(initial(16/9)),mobile:size(initial(9/16)),chunks:manifest.chunks.length,
        deferredRoots:manifest.chunks.reduce((sum,c)=>sum+c.entries.length,0)},null,2));
}
