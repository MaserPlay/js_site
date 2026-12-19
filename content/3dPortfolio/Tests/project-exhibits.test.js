// City gallery behavior at content and camera boundaries.
const assert=require('node:assert/strict');
const area='../../../node_modules/.city-tests/content/3dPortfolio/Public/';

describe('Project exhibits', function () {
    it('uses the project media order and refuses untrusted screenshot links', async () => {
        const {cityPhotoUrls}=await import(area+'project-exhibits.mjs');
        const result=cityPhotoUrls([
            {technical_name:'AnotherProject',media:[{image:'/upload/out.png'}]},
            {technical_name:'EscapeFromLava',media:[
                {order:4,image:'http://maserplay.ru/upload/later.webp'},
                {order:1,image:'/upload/early.webp'},
                {order:2,image:'javascript:alert(1)'},{order:3,image:'https://foreign.invalid/p.jpg'},
                {order:5,image:'https://maserplay.ru/upload/later.webp'},
            ]},
        ],'escapefromlava');
        assert.deepEqual(result,['https://maserplay.ru/upload/early.webp','https://maserplay.ru/upload/later.webp']);
    });
    it('keeps the whole image and only uses the footer for paging', async () => {
        const {fittedImage,exhibitAction}=await import(area+'project-exhibits.mjs');
        assert.deepEqual(fittedImage(400,200,100,100),{x:0,y:25,w:100,h:50});
        assert.deepEqual(fittedImage(200,400,100,100),{x:25,y:0,w:50,h:100});
        assert.equal(exhibitAction({x:.1,y:.3},3),0);
        assert.equal(exhibitAction({x:.1,y:.87},3),0);
        assert.equal(exhibitAction({x:.1,y:.95},3),-1);
        assert.equal(exhibitAction({x:.9,y:.95},3),1);
        assert.equal(exhibitAction({x:.9,y:.95},1),0);
    });
    it('submits only to the official endpoint and never reads the raw response', async () => {
        const {mayUseOfficialCommentAPI,postOfficialComment}=await import(area+'project-exhibits.mjs');
        assert(mayUseOfficialCommentAPI('http://localhost:3000'));
        assert(!mayUseOfficialCommentAPI('https://js.maserplay.ru'));
        let cancelled=false;
        await postOfficialComment('EscapeFromLava','local fixture',async (url,options)=>{
            assert.equal(url,'https://maserplay.ru/api/comment/post');
            assert.equal(options.credentials,'include');
            assert.deepEqual(JSON.parse(options.body),{page:'EscapeFromLava',body:'local fixture'});
            return {status:200,headers:new Headers({'content-type':'application/json'}),body:{cancel:async()=>{cancelled=true;}}};
        });
        assert(cancelled);
        await assert.rejects(postOfficialComment('EscapeFromLava','blocked',async ()=>new Response('',{status:401})));
    });
    it('defaults to the lighter viewer on touch devices and honors a debug override', async () => {
        const {preferredPhotoMode,exhibitView}=await import(area+'project-exhibits.mjs');
        assert.equal(preferredPhotoMode(null,false,false),'scene');
        assert.equal(preferredPhotoMode('auto',true,false),'fullscreen');
        assert.equal(preferredPhotoMode(null,false,true),'fullscreen');
        assert.equal(preferredPhotoMode('scene',true,true),'scene');
        assert.equal(preferredPhotoMode('fullscreen',false,false),'fullscreen');
        const unobstructed=exhibitView(5,2,1.13,1.6,75);
        assert(unobstructed.travel>1&&unobstructed.fov<75);
        const blocked=exhibitView(5,2,1.13,1.6,75,.14);
        assert.equal(blocked.travel,0);
        assert(blocked.fov<unobstructed.fov);
    });
    it('measures a tilted screen by its image axes and inherited world scale',async()=>{
        const T=await import('three');
        const {exhibitWorldDimensions}=await import(area+'project-panel-surfaces.mjs');
        const root=new T.Group(); root.position.set(13,2,18); root.scale.set(2,2,2);
        const panel=new T.Mesh(new T.PlaneGeometry(3,2));
        panel.geometry.rotateX(-Math.PI/2); panel.rotation.z=.24;
        root.add(panel);
        const {width,height}=exhibitWorldDimensions(panel);
        assert.ok(Math.abs(width-6)<1e-5);
        assert.ok(Math.abs(height-4)<1e-5);
    });
    it('returns to the exact pose and FOV before leaving the building', async () => {
        const [T,{CityCameraController}]=await Promise.all([import('three'),import(area+'camera.mjs')]);
        const original=global.window; global.window=new EventTarget();
        const canvas=Object.assign(new EventTarget(),{style:{}});
        const back=Object.assign(new EventTarget(),{hidden:true});
        const cam=new T.PerspectiveCamera(75);
        const orbit=Object.assign(new EventTarget(),{target:new T.Vector3(),object:cam.clone(),enabled:true,update(){}});
        const controller=new CityCameraController(cam,orbit,canvas,back);
        const start=new T.Vector3(0,0,-2), closeToFrame=new T.Vector3(2,.3,-5), target=new T.Vector3(2,1,-7);
        try {
            controller.enterBuilding(new T.Vector3(0,0,-1),start,new T.Vector3(0,0,-10),'lab');
            controller.update(2);
            let restored=false;
            assert(controller.focusExhibit(closeToFrame,target,34,()=>{restored=true;}));
            controller.update(2);
            assert(cam.position.distanceTo(closeToFrame)<1e-8);
            assert.equal(cam.fov,34);
            back.dispatchEvent(new Event('click'));
            controller.update(2);
            assert(cam.position.distanceTo(start)<1e-8&&restored);
            assert.equal(cam.fov,75);
            controller.update(2);
            assert(controller.isOverview);
        } finally { if(original===undefined) delete global.window; else global.window=original; }
    });
    it('walks upstairs and retraces the stairs before the street flight', async () => {
        const [T,{CityCameraController}]=await Promise.all([import('three'),import(area+'camera.mjs')]);
        const original=global.window; global.window=new EventTarget();
        const canvas=Object.assign(new EventTarget(),{style:{}});
        const back=Object.assign(new EventTarget(),{hidden:true});
        const cam=new T.PerspectiveCamera();
        const orbit=Object.assign(new EventTarget(),{target:new T.Vector3(),object:cam.clone(),enabled:true,update(){}});
        const controller=new CityCameraController(cam,orbit,canvas,back);
        const dir=new T.Vector3(0,0,-10),door=new T.Vector3(0,0,-1),bottom=new T.Vector3(0,0,-2);
        const land=[bottom,new T.Vector3(1,0,-2),new T.Vector3(1,2,-4),new T.Vector3(0,2,-4)];
        let visits=0,floor=1;
        controller.onRoomReady('lab',()=>visits++);
        controller.onRoomReady('lab',()=>visits++);
        try {
            controller.enterBuilding(door,bottom,dir,'lab'); controller.update(2);
            assert.equal(visits,2);
            assert(controller.moveWithinRoom(land,dir,()=>{floor=2;}));
            controller.setRoomExit(()=>floor===2&&controller.moveWithinRoom(land.slice().reverse(),dir,()=>{floor=1;}));
            controller.update(.3);
            back.dispatchEvent(new Event('click')); // interrupted stairs still take safe reverse path
            controller.update(8);
            assert.equal(floor,2);
            assert(controller.walkingInside);
            controller.update(8);
            assert.equal(floor,1);
            assert(!controller.walkingInside && !controller.isOverview);
            controller.update(8);
            assert(controller.isOverview);
        } finally { if(original===undefined) delete global.window; else global.window=original; }
    });
});

