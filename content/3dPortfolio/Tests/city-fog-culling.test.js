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
