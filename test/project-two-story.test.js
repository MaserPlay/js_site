// ChatGPT-assisted: check authored visitor routes against both actual scene pieces.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {join} = require('node:path');
const sidecar = join(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1');
const compiled = '../node_modules/.city-tests/content/3dPortfolio/project-interior-floors.mjs';
const catalog = require('../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/building-catalog.json');

describe('Two-story project interiors', function () {
    this.timeout(15000);
    const cases = [
        ['FenesyyySupport','building.avenue.04',3,22,3.90],
        ['QuickVox','building.avenue.06',6,20,3.57],
    ];
    for (const [name,id,n,steps,rise] of cases) {
        it(name+' retains both floors, real gallery textures and walkable camera waypoints',async function () {
            const [THREE,{GLTFLoader},{projectInteriorFloors}] = await Promise.all([
                import('three'),import('three/addons/loaders/GLTFLoader.js'),import(compiled),
            ]);
            const globals = {self:global.self,createImageBitmap:global.createImageBitmap};
            global.self=global; global.createImageBitmap=async()=>({width:1,height:1,close(){}});
            const loader=new GLTFLoader();
            const file=async filename=>{
                const data=await fs.readFile(join(sidecar,filename));
                if (data.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
                return (await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')).scene;
            };
            try {
                const [shell, room] = await Promise.all([file(name+'.shell.glb'),file(name+'.astra-r1.interior.glb')]);
                shell.updateMatrixWorld(true); room.updateMatrixWorld(true);
                const media=[], reviews=[];
                room.traverse(node=>{
                    if (node.userData.web_role==='media-surface') media.push(node);
                    if (node.userData.web_role==='review-surface') reviews.push(node);
                });
                assert.equal(media.length,n);
                assert.equal(reviews.length,3);
                assert.equal(new Set(media.map(n=>n.material.map)).size,3);
                assert(media.every(node=>node.isMesh && !!node.material.map && node.userData.city_floor===1 && node.geometry.attributes.uv));
                assert(reviews.every(node=>node.isMesh && !node.material.map && node.userData.city_floor===2 && node.geometry.attributes.uv));
                const route=projectInteriorFloors(id);
                const entrance=catalog.models.find(x=>x.id===id).interaction.cameraRoute;
                assert.deepEqual(route.points[0],entrance.points.at(-1));
                assert.deepEqual(route.lowerLookAt,entrance.lookAt);
                assert.equal(route.points.filter((p,i)=>i>0&&p[1]-route.points[i-1][1]>.10).length,steps);
                assert(Math.abs(route.points.at(-1)[1]-route.points[0][1]-rise)<1e-8);
                const v = p=>new THREE.Vector3(...p);
                const ray = new THREE.Raycaster();
                for(let i=1;i<route.points.length;i++){
                    const from=v(route.points[i-1]), end=v(route.points[i]), delta=end.clone().sub(from);
                    ray.set(from, delta.clone().normalize());
                    ray.far = Math.max(0,delta.length()-.001);
                    const hit=ray.intersectObjects([shell,room],true).find(row=>row.distance>.001);
                    assert(!hit, name+' segment '+i+' intersects '+(hit?.object.name??'')+' at '+(hit?.point.toArray().join(',')??''));
                }
                const source=v(route.points.at(-1)), delta=v(route.upperLookAt).sub(source);
                ray.set(source,delta.clone().normalize()); ray.far=delta.length()+.01;
                const visible=ray.intersectObjects([shell,room],true)[0];
                assert(reviews.includes(visible?.object),name+' camera landing should face the actual review plane; got '+visible?.object.name);
            } finally {
                for(const [key,value] of Object.entries(globals)) {
                    if (value===undefined) delete global[key]; else global[key]=value;
                }
            }
        });
    }
});

