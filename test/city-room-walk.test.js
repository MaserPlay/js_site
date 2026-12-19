const assert = require('node:assert/strict');
const fs=require('node:fs/promises'), {join}=require('node:path');
const area='../node_modules/.city-tests/content/3dPortfolio/';
const pack=join(__dirname,'../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1');
describe('First-person room geometry', function(){
    this.timeout(20000);
    it('walks QuickVox on the modeled floor, blocks the monitor island, and can get back to the entry', async function(){
        const [T,{GLTFLoader},{RoomWalkSpace},{CityStreetWalk}] = await Promise.all([
            import('three'),import('three/addons/loaders/GLTFLoader.js'),import(area+'city-room-walk.mjs'),import(area+'city-street-walk.mjs'),
        ]);
        const saved={self:global.self,createImageBitmap:global.createImageBitmap};
        global.self=global;global.createImageBitmap=async()=>({width:1,height:1,close(){}});
        const loader=new GLTFLoader(), file=async name=>{
            const b=await fs.readFile(join(pack,name));
            if(b.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
            return (await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene;
        };
        try{
            const root=new T.Group();
            root.add(...await Promise.all(['QuickVox.shell.glb','QuickVox.astra-r1.interior.glb','QuickVox.detail.glb'].map(file)));
            const start=new T.Vector3(0,1.5,-1.8), door=new T.Vector3(0,1.5,1.5);
            const nav=new RoomWalkSpace(root,door,start,[0,3.57],1.5);
            assert.equal(nav.ground(0,2,-.2,.26),undefined);
            const walk=CityStreetWalk.start(nav.bounds,nav.ground,start,0);
            assert(walk,'entry is walkable');
            const first=walk.feet.clone();
            for(let i=0;i<100;i++) walk.move(1,0,1/60,false,true);
            assert(walk.feet.distanceTo(first)>1,'W moves through the actual room');
            for(let i=0;i<500;i++) walk.move(1,0,1/60,true,true);
            assert(walk.feet.z > -6.6,'cannot run through the monitor island');
            assert(nav.route(walk.feet.clone().add(new T.Vector3(0,1.5,0)),start)?.length);
        }finally{
            for(const [k,v] of Object.entries(saved)) {
                if(v===undefined) delete global[k]; else global[k]=v;
            }
        }
    });
    it('covers more ground with Shift and still stops at the same boundary', async ()=>{
        const T=await import('three'),{CityStreetWalk}=await import(area+'city-street-walk.mjs');
        const box=new T.Box3(new T.Vector3(-4,0,-20),new T.Vector3(4,0,4));
        const walk=()=>CityStreetWalk.start(box,()=>0,new T.Vector3(),0);
        const normal=walk(), sprint=walk();
        for(let i=0;i<60;i++){
            normal.move(1,0,1/60);
            sprint.move(1,0,1/60,true);
        }
        assert(sprint.feet.z<normal.feet.z-2);
        for(let i=0;i<300;i++) sprint.move(1,0,1/60,true);
        assert(Math.abs(sprint.feet.z+19.76)<1e-7);
    });
});
