// Extract local shell AABBs (including GLTFLoader's morph displacement convention).
import { readFileSync,writeFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { createHash } from 'node:crypto';
import { Box3,Matrix4,Quaternion,Vector3 } from 'three';
type V=[number,number,number];
type Node={matrix?:number[];translation?:V;rotation?:[number,number,number,number];scale?:V;mesh?:number;children?:number[]};
type Gltf={scene?:number;scenes:{nodes:number[]}[];nodes:Node[];meshes:{primitives:{attributes:{POSITION:number};targets?:{POSITION?:number}[]}[]}[];accessors:{min?:V;max?:V}[]};
type Split={sha256:string;shell:string;preview?:string;revision?:{shell:string}};
const dir=resolve(process.argv[2]??'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1');
const manifest=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8')) as {models:Record<string,Split>};
function bounds(file:string){
    const bytes=readFileSync(join(dir,file));
    if(bytes.readUInt32LE(0)!==0x46546c67)throw Error(`Invalid GLB ${file}`);
    const data=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12))) as Gltf, box=new Box3();
    function visit(id:number,parent:Matrix4){
        const n=data.nodes[id]!;const matrix=n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(new Vector3().fromArray(n.translation??[0,0,0]),new Quaternion().fromArray(n.rotation??[0,0,0,1]),new Vector3().fromArray(n.scale??[1,1,1]));
        matrix.premultiply(parent);
        if(n.mesh!==undefined)for(const primitive of data.meshes[n.mesh]!.primitives){
            const p=data.accessors[primitive.attributes.POSITION]!;
            if(!p.min||!p.max)throw Error(`Missing position bounds: ${file}`);
            const b=new Box3(new Vector3().fromArray(p.min),new Vector3().fromArray(p.max)),morph=new Vector3();
            for(const target of primitive.targets??[])if(target.POSITION!==undefined){const delta=data.accessors[target.POSITION]!;if(!delta.min||!delta.max)throw Error(`Missing morph bounds: ${file}`);morph.max(new Vector3().fromArray(delta.min.map((v,i)=>Math.max(Math.abs(v),Math.abs(delta.max![i]!)))));}
            box.union(b.expandByVector(morph).applyMatrix4(matrix));
        }
        for(const child of n.children??[])visit(child,matrix);
    }
    for(const id of data.scenes[data.scene??0]!.nodes)visit(id,new Matrix4());
    if(box.isEmpty())throw Error(`Empty shell: ${file}`);
    return {box,sha256:createHash('sha256').update(bytes).digest('hex')};
}
const models=Object.fromEntries(Object.entries(manifest.models).map(([id,split])=>{
    const file=split.revision?.shell??split.shell,{box,sha256}=bounds(file);
    if(split.preview&&file===split.shell)box.union(bounds(split.preview).box);
    return [id,{sourceSha256:split.sha256,file,sha256,min:box.min.toArray(),max:box.max.toArray()}];
}));
writeFileSync(join(dir,'shell-bounds.json'),JSON.stringify({version:1,models})+'\n');
