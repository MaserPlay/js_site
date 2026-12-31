// Tests for conservative city fog culling, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let THREE, CityFogCulling;
before(async () => {
    THREE = await import('three');
    ({ CityFogCulling } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog-culling.mjs'));
});

// A broad frustum makes these tests isolate distance culling unless they explicitly set a camera projection.
const openFrustum = () => new THREE.Frustum();
const standard = () => new THREE.MeshStandardMaterial();

describe('City fog culling', () => {
    it('uses the nearest horizontal edge of a transformed mesh, not its center', () => {
        const root = new THREE.Group();
        root.position.x = 50;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 4), standard());
        root.add(mesh);
        const view = new THREE.PerspectiveCamera();
        view.position.set(14, 900, 0);
        const culling = new CityFogCulling();
        culling.trackStatic(root);
        culling.setView(view, 30);
        assert.equal(mesh.intersectsFrustum(openFrustum()), true); // near edge exactly 31 m away
        view.position.x = 13;
        culling.setView(view, 30);
        assert.equal(mesh.intersectsFrustum(openFrustum()), false);
        assert.equal(mesh.visible, true); // scene, picking and collision do not see a visibility change
        culling.setView(view, undefined);
        assert.equal(mesh.intersectsFrustum(openFrustum()), true);
    });

    it('applies the same focus-centered fog boundary during overview zoom',async()=>{
        const {setCityFogCenter}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog.mjs');
        const root=new THREE.Group(),near=new THREE.Mesh(new THREE.BoxGeometry(),standard()),far=new THREE.Mesh(new THREE.BoxGeometry(),standard());
        near.position.z=-12;far.position.z=-60;root.add(near,far);
        const camera=new THREE.PerspectiveCamera(),focus=new THREE.Vector3(0,0,-10),culling=new CityFogCulling();
        culling.trackStatic(root);
        for(const z of [30,0,-5]){
            camera.position.z=z;
            setCityFogCenter(camera,focus);culling.setView(camera,25);
            assert(near.intersectsFrustum(openFrustum()));
            assert(!far.intersectsFrustum(openFrustum()));
        }
    });
    it('preserves ordinary frustum rejection and materials without opaque fog', () => {
        const root = new THREE.Group();
        const fogged = new THREE.Mesh(new THREE.BoxGeometry(), standard());
        fogged.position.z = 100;
        const clearMaterial = standard();
        clearMaterial.fog = false;
        const clear = new THREE.Mesh(fogged.geometry, clearMaterial);
        const glassMaterial = standard();
        glassMaterial.transparent = true;
        const glass = new THREE.Mesh(fogged.geometry, glassMaterial);
        const shadow = new THREE.Mesh(fogged.geometry, standard());
        shadow.castShadow = true;
        for (const mesh of [clear, glass, shadow]) mesh.position.z = 100;
        root.add(fogged, clear, glass, shadow);
        const view = new THREE.PerspectiveCamera();
        view.updateMatrixWorld(true);
        const viewFrustum = new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
        const culling = new CityFogCulling();
        culling.trackStatic(root);
        culling.setView(view, undefined);
        assert.equal(fogged.intersectsFrustum(viewFrustum), false);
        culling.setView(view, 10);
        assert([clear, glass, shadow].every(mesh => mesh.intersectsFrustum(openFrustum())));
    });

    it('tracks individual instances of moving traffic without removing simulated poses', () => {
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4, 4, 4), standard(), 2);
        const close = new THREE.Object3D();
        close.position.x = 12;
        const distant = new THREE.Object3D();
        distant.position.x = 14;
        const poses = [close, distant];
        const view = new THREE.PerspectiveCamera();
        const culling = new CityFogCulling();
        culling.setView(view, 10);
        culling.writeVehicleInstances(mesh, poses);
        assert.equal(mesh.count, 1);
        assert.equal(poses.length, 2);
        const transform = new THREE.Matrix4();
        mesh.getMatrixAt(0, transform);
        assert.equal(transform.elements[12], 12);

        view.position.x = 30;
        culling.setView(view, 10);
        culling.writeVehicleInstances(mesh, poses);
        assert.equal(mesh.count, 0);

        view.position.x = 100;
        distant.position.x = 102;
        culling.setView(view, 10);
        culling.writeVehicleInstances(mesh, poses);
        assert.equal(mesh.count, 1);
        assert.equal(mesh.boundingSphere.center.x, 102);
    });

    it('only skips a vegetation batch when every instance is fully in fog', () => {
        const root = new THREE.Group();
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), standard(), 2);
        mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(15, 0, 0));
        mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(30, 0, 0));
        root.add(mesh);
        const culling = new CityFogCulling();
        culling.trackStatic(root);
        const view = new THREE.PerspectiveCamera();
        culling.setView(view, 15);
        assert.equal(mesh.intersectsFrustum(openFrustum()), true);
        culling.setView(view, 10);
        assert.equal(mesh.intersectsFrustum(openFrustum()), false);
    });
});


describe('Traffic transform and upload optimizations', () => {
    it('matches exact eight-corner traffic culling and uploads only active ranges',()=>{
        const g=new THREE.BoxGeometry(3,4,9);g.translate(2,1,-3);g.computeBoundingBox();
        const root=new THREE.Group();root.position.set(2,1,3);root.rotation.y=.41;root.scale.set(1.2,.9,.7);
        const b=new THREE.InstancedMesh(g,standard(),1000);b.position.set(2,0,3);root.add(b);
        const poses=Array.from({length:160},(_,i)=>{
            const p=new THREE.Object3D();p.position.set((i%16-8)*9,Math.sin(i)*4,(Math.floor(i/16)-5)*9);
            p.rotation.set(i*.01,i*.13,i*.02);p.scale.set(1+i%3*.1,.8+i%4*.1,1.2-i%2*.2);return p;
        });
        const culling=new CityFogCulling(),cam=new THREE.PerspectiveCamera(),style={includes:p=>p.position.x!==0,color:p=>new THREE.Color(.7,.8,.9)};
        const expectedMesh=new THREE.InstancedMesh(g,standard(),1000),world=new THREE.Matrix4();
        for(let i=0;i<6;i++){
            cam.position.set(i*9,15,i*5);culling.setView(cam,28);root.updateMatrixWorld(true);
            const expected=poses.filter(p=>{
                if(!style.includes(p))return false;p.updateMatrix();
                const box=g.boundingBox.clone().applyMatrix4(world.multiplyMatrices(b.matrixWorld,p.matrix));
                const x=Math.max(box.min.x-cam.position.x,0,cam.position.x-box.max.x);
                const z=Math.max(box.min.z-cam.position.z,0,cam.position.z-box.max.z);
                return x*x+z*z<=29*29;
            });
            culling.writeVehicleInstances(b,poses,style);assert.equal(b.count,expected.length);
            for(let j=0;j<expected.length;j++) expectedMesh.setMatrixAt(j,expected[j].matrix);
            expectedMesh.count=expected.length;expectedMesh.computeBoundingSphere();
            assert.deepEqual(b.instanceMatrix.array.slice(0,b.count*16),expectedMesh.instanceMatrix.array.slice(0,b.count*16));
            assert(b.boundingSphere.center.distanceTo(expectedMesh.boundingSphere.center)<1e-10);
            assert(Math.abs(b.boundingSphere.radius-expectedMesh.boundingSphere.radius)<1e-10);
            assert.deepEqual(b.instanceMatrix.updateRanges,[{start:0,count:b.count*16}]);
            assert.deepEqual(b.instanceColor.updateRanges,[{start:0,count:b.count*3}]);
        }
        const v=b.instanceMatrix.version,cv=b.instanceColor.version,pending=b.instanceMatrix.updateRanges.map(x=>({...x}));
        culling.writeVehicleInstances(b,[],style);
        assert(b.boundingSphere.isEmpty());assert.equal(b.count,0);
        assert.equal(b.instanceMatrix.version,v);assert.equal(b.instanceColor.version,cv);
        assert.deepEqual(b.instanceMatrix.updateRanges,pending);
        culling.setView(cam,undefined);culling.writeVehicleInstances(b,poses,style);
        assert.equal(b.count,poses.filter(style.includes).length);
        assert.deepEqual(b.instanceMatrix.updateRanges,[{start:0,count:b.count*16}]);
    });
});
