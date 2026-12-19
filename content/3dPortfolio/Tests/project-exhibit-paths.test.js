// Real QuickVox and FenesyyySupport asset checks, without launching a browser.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join}=require('node:path');
const pack=join(__dirname,'../Public/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1');

describe('Project exhibit approach paths',function(){
    this.timeout(30000);
    for(const [name,id] of [['QuickVox','06'],['FenesyyySupport','04']]){
        it(name+' avoids furniture both ways and looks at the full physical panel',async function(){
            const [T,{GLTFLoader},{projectExhibitPath,projectExhibitMaxFov},{projectInteriorFloors}]=await Promise.all([
                import('three'),import('three/addons/loaders/GLTFLoader.js'),
                import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-exhibit-paths.mjs'),
                import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-interior-floors.mjs'),
            ]);
            const globals={self:global.self,createImageBitmap:global.createImageBitmap};
            global.self=global;global.createImageBitmap=async()=>({width:1,height:1,close(){}});
            const loader=new GLTFLoader();
            const file=async name=>{
                const b=await fs.readFile(join(pack,name));
                if(b.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
                return(await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene;
            };
            try{
                const [shell,room,decoration]=await Promise.all([file(name+'.shell.glb'),
                    file(name+'.astra-r1.interior.glb'),file(name+'.detail.glb')]);
                room.add(decoration);
                const assets=[shell,room];
                const surfaces=[];
                room.traverse(o=>{
                    if(!o.userData?.media_for || !o.isMesh) return;
                    const path=projectExhibitPath('building.avenue.'+id,o.userData.media_for);
                    if(path) surfaces.push([o,path]);
                    // Rendering paints contain-fit onto the complete physical display plane.
                    if(o.userData.web_role==='media-surface') o.scale.set(1,1,1);
                });
                assets.forEach(a=>{
                    a.traverse(o=>{if(o.isMesh) o.geometry.computeBoundingBox();});
                    a.updateMatrixWorld(true);
                });
                assert.equal(surfaces.length,id==='06'?9:3);
                const ray=new T.Raycaster(), v=p=>new T.Vector3(...p);
                const axis=new T.Vector3(), offsets=12, checked=new Set();
                for(const [screen,path] of surfaces){
                    const label=screen.userData.media_for;
                    assert.equal(path.floor,screen.userData.city_floor,label);
                    const floors=projectInteriorFloors('building.avenue.'+id);
                    assert.deepEqual(path.points[0],path.floor===1?floors.points[0]:floors.points.at(-1),label);
                    for(const points of [path.points,[...path.points].reverse()]){
                        for(let i=1;i<points.length;i++){
                            const segment=points[i-1].join(',')+' -> '+points[i].join(',');
                            if(checked.has(segment)) continue;
                            checked.add(segment);
                            const from=v(points[i-1]), end=v(points[i]), d=end.clone().sub(from);
                            ray.far=d.length()-.001;
                            for(let j=0;j<offsets;j++){
                                const theta=2*Math.PI*j/offsets;
                                const start=from.clone().add(axis.set(.29*Math.cos(theta),0,.29*Math.sin(theta)));
                                for(const h of [-1.25,-.92,-.55,-.2,0,.24]){
                                    start.y=from.y+h;
                                    ray.set(start,d.clone().normalize());
                                    const hit=ray.intersectObjects(assets,true).find(h=>h.distance>.001);
                                    assert(!hit,label+' segment '+i+' hits '+hit?.object?.name+' at '+hit?.point?.toArray());
                                }
                            }
                        }
                    }
                    const eye=v(path.points.at(-1));
                    const ctr=screen.getWorldPosition(new T.Vector3());
                    assert(ctr.distanceTo(v(path.lookAt))<.001,label);
                    const cam=new T.PerspectiveCamera(90,1,.01,100);
                    cam.position.copy(eye);cam.lookAt(ctr);cam.updateMatrixWorld();
                    screen.geometry.computeBoundingBox();
                    const bounds=screen.geometry.boundingBox;
                    const h=bounds.max.x-bounds.min.x>bounds.max.z-bounds.min.z?'x':'z';
                    const tangents=[];
                    for(const x of [-.94,0,.94])for(const y of [-.94,0,.94]){
                        const local=new T.Vector3();
                        local[h]=bounds.max[h]*x; local.y=bounds.max.y*y;
                        const target=screen.localToWorld(local),d=target.clone().sub(eye);
                        ray.set(eye,d.clone().normalize());ray.far=d.length()+.01;
                        const hit=ray.intersectObjects(assets,true)[0];
                        assert.equal(hit?.object?.uuid,screen.uuid,label+' corner may not be obscured by '+hit?.object?.name);
                        const cameraPoint=target.applyMatrix4(cam.matrixWorldInverse);
                        tangents.push([Math.abs(cameraPoint.x/cameraPoint.z),Math.abs(cameraPoint.y/cameraPoint.z)]);
                    }
                    const fit=aspect=>T.MathUtils.radToDeg(2*Math.atan(Math.max(...tangents.map(([x,y])=>Math.max(x/aspect,y)))/.89));
                    assert(fit(4/3)<projectExhibitMaxFov,label);
                    if(label==='point.avenue.06.screenshot.01'){
                        assert(fit(16/9)<75,label);
                        assert(fit(9/16)>projectExhibitMaxFov,label+' portrait should use fullscreen instead of a distorted FOV');
                    }
                    if(label==='point.avenue.06.comments.03'){
                        const n=new T.Vector3().fromBufferAttribute(screen.geometry.attributes.normal,0)
                            .applyNormalMatrix(new T.Matrix3().getNormalMatrix(screen.matrixWorld));
                        assert(n.z>.99,label+' authored front faces the near side');
                        assert(n.dot(v(path.points[0]).sub(ctr))<0,label+' landing begins on the back');
                        assert(n.dot(eye.clone().sub(ctr))>0,label+' walk reaches the front');
                    }
                }
            }finally{
                for(const [k,v] of Object.entries(globals)){
                    if(v===undefined)delete global[k];else global[k]=v;
                }
            }
        });
    }
});

