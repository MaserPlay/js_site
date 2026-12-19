const assert = require('node:assert/strict');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';

describe('Experimental street camera', () => {
    let THREE, CityStreetWalk, CityCameraController, OverviewCollision;
    before(async () => {
        THREE = await import('three');
        ({CityStreetWalk} = await import(area+'city-street-walk.mjs'));
        ({CityCameraController} = await import(area+'camera.mjs'));
        ({OverviewCollision} = await import(area+'overview-collision.mjs'));
    });
    const v = (x,y,z) => new THREE.Vector3(x,y,z);
    const bounds = () => new THREE.Box3(v(-2,2,-8),v(2,2,2));
    const advance = (walk,f,r,frames=60) => { for(let i=0;i<frames;i++) walk.move(f,r,1/60); };

    it('uses the same X/Z limits as the overview and keeps movement independent of pitch', () => {
        const walk=CityStreetWalk.start(bounds(),()=>0,v(0,2,0),0);
        walk.turn(0,-20000);
        advance(walk,1,0,240);
        assert(walk.pitch > 1 && walk.pitch < Math.PI/2);
        assert.deepEqual(walk.feet.toArray(),[0,0,-7.76]);
        advance(walk,0,1,240);
        assert.equal(walk.feet.x,1.76);
        const facing=CityStreetWalk.start(bounds(),()=>0,v(0,2,0),-Math.PI/2);
        advance(facing,1,0,12);
        assert(facing.feet.x > .6);
        assert(Math.abs(facing.feet.z)<1e-6);
    });

    it('normalizes diagonal speed and does not cross missing pavement or climb a wall', () => {
        const wide=new THREE.Box3(v(-20,2,-20),v(20,2,20));
        const straight=CityStreetWalk.start(wide,()=>0,v(0,2,0),0);
        const diagonal=CityStreetWalk.start(wide,()=>0,v(0,2,0),0);
        advance(straight,1,0);advance(diagonal,1,1);
        assert(Math.abs(straight.feet.length()-diagonal.feet.length())<1e-6);
        assert(!CityStreetWalk.start(bounds(),()=>undefined,v(0,2,0),0));
        const limited=CityStreetWalk.start(wide,(x,z,min,max)=>{
            const y=x>1?.9:0;
            return z < -1 || y<min || y>max ? undefined : y;
        },v(0,2,0),0);
        advance(limited,1,1,120);
        assert(limited.feet.x <= 1 && limited.feet.z >= -1);
    });

    it('takes foot heights from real deck triangles, blocks buildings, and restores the orbit pose', () => {
        const city=new THREE.Scene(), material=new THREE.MeshStandardMaterial();
        material.name='Street / road_asphalt';
        const plane=new THREE.Mesh(new THREE.PlaneGeometry(4,10),material);
        plane.rotation.x=-Math.PI/2;plane.position.z=-3;city.add(plane);
        const building={boudingBox:new THREE.Box3(v(-.45,0,-5.3),v(.45,4,-4.0))};
        const collision=new OverviewCollision(city,[building]);
        assert.equal(collision.streetGround(3,-2,-.3,.3),undefined);
        assert.equal(collision.streetGround(0,-4.6,-.3,.3),undefined);
        assert(Math.abs(collision.streetGround(0,0,-.3,.3))<1e-6);
        const savedWindow=global.window; global.window=new EventTarget();
        try {
            const view = new THREE.PerspectiveCamera();
            const orbitView = view.clone(); orbitView.position.set(0,9,12);
            const orbit=Object.assign(new EventTarget(),{object:orbitView,target:v(0,2,0),enabled:true,update(){orbitView.lookAt(this.target);}});
            const canvas=Object.assign(new EventTarget(),{style:{}});
            const controller=new CityCameraController(view,orbit,canvas,null);
            controller.setPanArea({min:[-2,2,-8],max:[2,2,2]});
            let parcelMoving=true;
            controller.setOverviewCollision(collision,()=>parcelMoving);
            controller.update(0);
            const overviewPosition=view.position.clone(), overviewRotation=view.quaternion.clone();
            assert(!controller.startStreetWalk());
            parcelMoving=false;
            assert(controller.startStreetWalk());
            assert(!controller.canInteractOverview && !orbit.enabled);
            assert(Math.abs(view.position.y-1.65)<1e-5);
            controller.driveStreetWalk(1,0);
            for(let i=0;i<240;i++) controller.update(1/60);
            assert(view.position.z < -3 && view.position.z > -3.4);
            controller.lookStreetWalk(400,90); controller.update(0);
            assert(view.quaternion.angleTo(overviewRotation) > .5);
            const streetPosition=view.position.clone(), streetRotation=view.quaternion.clone();
            assert(controller.enterBuilding(v(.5,1.65,streetPosition.z),v(1.8,1.65,streetPosition.z),v(2.7,1.65,streetPosition.z),'project'));
            controller.update(3);
            assert.equal(controller.interiorBuildingId,'project');
            // The regular exit backs through the doorway and resumes the same walk.
            controller.leaveBuilding();
            controller.update(3);
            assert(controller.isWalkingStreet && !orbit.enabled);
            assert(view.position.distanceTo(streetPosition)<1e-7);
            assert(view.quaternion.angleTo(streetRotation)<1e-7);
            controller.stopStreetWalk();
            assert(controller.canInteractOverview && orbit.enabled);
            assert.deepEqual(view.position.toArray(),overviewPosition.toArray());
            assert(view.quaternion.angleTo(overviewRotation)<1e-6);
        } finally {
            if(savedWindow===undefined) delete global.window; else global.window=savedWindow;
        }
    });
});
