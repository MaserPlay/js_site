// ChatGPT-assisted real-asset check for the four remaining project galleries.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join}=require('node:path');
const root='../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles';
const catalog=require(root+'/building-catalog.json');
const pack=join(__dirname,root,'project-interiors-v1');

function parse(raw){
    assert.equal(raw.toString('ascii',0,4),'glTF');
    assert.equal(raw.readUInt32LE(8),raw.length);
    return JSON.parse(raw.toString('utf8',20,20+raw.readUInt32LE(12)));
}
function images(raw,doc){
    const base=28+raw.readUInt32LE(12);
    return doc.images.map(i=>{
        const v=doc.bufferViews[i.bufferView],at=base+(v.byteOffset??0);
        return raw.subarray(at,at+v.byteLength);
    });
}

describe('Remaining city galleries',function() {
    this.timeout(15000);
    const cases=[
        ['AppAi','01',3,1],
        ['ArcadeGames','02',2,3],
        ['GamesM2023','05',3,1],
        ['TelegramBot','07',3,1],
    ];
    for(const [name,id,n,comments] of cases){
        it(name+' keeps actual screenshots, readable review panels and entry sightlines',async function(){
            const [THREE,{GLTFLoader}]=await Promise.all([import('three'),import('three/addons/loaders/GLTFLoader.js')]);
            const [original,rev,outside]=await Promise.all(
                ['.interior.glb','.astra-r1.interior.glb','.shell.glb'].map(s=>fs.readFile(join(pack,name+s))));
            if([original,rev,outside].some(r=>r.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec'))) this.skip();
            const r=parse(rev),orig=images(original,parse(original));
            assert.equal(r.images.length,2);
            assert.equal(orig.length,2);
            assert(images(rev,r).every(bytes=>orig.some(source=>source.equals(bytes))));
            const previous={self:global.self,createImageBitmap:global.createImageBitmap};
            global.self=global; global.createImageBitmap=async()=>({width:1,height:1,close(){}});
            const loader=new GLTFLoader();
            const load=async b=>(await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene;
            try {
                const [shell, room] = await Promise.all([load(outside),load(rev)]);
                shell.updateMatrixWorld(true); room.updateMatrixWorld(true);
                const screen=[],review=[];
                room.traverse(o=>{
                    if(o.userData.web_role==='media-surface') screen.push(o);
                    if(o.userData.web_role==='review-surface') review.push(o);
                });
                assert.equal(screen.length,n);
                assert.equal(review.length,comments);
                assert.equal(new Set(screen.map(o=>o.material.map)).size,2);
                assert(screen.every(o=>o.isMesh && !!o.material.map && o.userData.city_floor===1 && o.geometry.attributes.uv));
                assert(review.every(o=>o.isMesh && !o.material.map && o.userData.city_floor===1 && o.geometry.attributes.uv));
                assert.equal(new Set([...screen,...review].map(o=>o.userData.media_for)).size,n+comments);
                const row=catalog.models.find(x=>x.id==='building.avenue.'+id);
                const entrance=new THREE.Vector3(...row.interaction.cameraRoute.points.at(-1));
                const ray=new THREE.Raycaster();
                const visible=nodes=>nodes.some(o=>{
                    const to=o.getWorldPosition(new THREE.Vector3()).sub(entrance);
                    ray.set(entrance,to.clone().normalize()); ray.far=to.length()+.01;
                    return ray.intersectObjects([shell,room],true)[0]?.object===o;
                });
                assert(visible(screen),name+' has no screenshot visible from the entry viewpoint');
                assert(visible(review),name+' has no review panel visible from the entry viewpoint');
            } finally {
                for(const [key,value] of Object.entries(previous)){
                    if(value===undefined) delete global[key]; else global[key]=value;
                }
            }
        });
    }
});

