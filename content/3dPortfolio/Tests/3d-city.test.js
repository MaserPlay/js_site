// City unit tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let THREE, CityCameraController, OverviewCollision, NightLighting, installCityFog;

before(async () => {
    THREE = await import('three');
    ({ CityCameraController } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/camera.mjs'));
    ({ OverviewCollision } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/overview-collision.mjs'));
    ({ NightLighting } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/lighting.mjs'));
    ({ installCityFog } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog.mjs'));
});

const vector = (x, y, z) => new THREE.Vector3(x, y, z);

describe('Overview camera collision', () => {
    it('holds the camera outside the padded façade without changing the orbit target', () => {
        const bounds = new THREE.Box3(vector(-2, 0, -2), vector(2, 6, 2));
        const collision = new OverviewCollision(new THREE.Scene(), [{ boudingBox: bounds }]);
        const target = vector(0, 2, 8);
        const wanted = vector(0, 2, 0);
        const actual = vector(0, 0, 0);

        collision.resolve(wanted, target, actual);

        assert(actual.z > 2.6);
        assert.deepEqual(target.toArray(), [0, 2, 8]);
        assert.deepEqual(wanted.toArray(), [0, 2, 0]);
    });

    it('holds the camera over an elevated road without lifting it beside the deck', () => {
        const city = new THREE.Scene();
        const material = new THREE.MeshStandardMaterial();
        material.name = 'Road / road_asphalt';
        const road = new THREE.Mesh(new THREE.PlaneGeometry(10, 2), material);
        road.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
        road.position.y = 3;
        city.add(road);
        const collision = new OverviewCollision(city, []);
        const target = vector(0, 2, 8);
        const actual = vector(0, 0, 0);

        collision.resolve(vector(0, 1, 0), target, actual);
        assert(Math.abs(actual.y - 3.6) < 1e-6);
        collision.resolve(vector(3, 1, 3), target, actual);
        assert.equal(actual.y, 1);
    });
});

describe('City camera transitions', () => {
    let win, controller, view, orbit, back;

    beforeEach(() => {
        win = global.window;
        global.window = new EventTarget();
        view = new THREE.PerspectiveCamera();
        const orbitView = new THREE.PerspectiveCamera();
        orbitView.position.set(0, 10, 8);
        orbit = Object.assign(new EventTarget(), {
            enabled: true,
            target: vector(0, 2, -20),
            object: orbitView,
            update() { orbitView.lookAt(this.target); },
        });
        const canvas = Object.assign(new EventTarget(), { style: {} });
        back = Object.assign(new EventTarget(), { hidden: true });
        controller = new CityCameraController(view, orbit, canvas, back);
        controller.update(0);
    });

    afterEach(() => {
        if (win === undefined) delete global.window;
        else global.window = win;
    });

    it('enters even if the overview would block the landing point, and flies back', () => {
        const saved = view.position.clone();
        const arrival = vector(0, 2, -8);
        const bounds = new THREE.Box3(vector(-2, 0, -9), vector(2, 5, -6));
        controller.setOverviewCollision(new OverviewCollision(new THREE.Scene(), [{ boudingBox: bounds }]));

        assert(controller.enterBuilding(vector(0, 2, -5), arrival, vector(0, 2, -10)));
        assert.equal(orbit.enabled, false);
        assert.equal(back.hidden, false);
        controller.update(2);
        assert(view.position.distanceTo(arrival) < 1e-6);

        back.dispatchEvent(new Event('click'));
        assert(view.position.distanceTo(arrival) < 1e-6);
        controller.update(0.25);
        assert(view.position.distanceTo(arrival) > 0);
        assert(view.position.distanceTo(saved) > 0);
        controller.update(2);
        assert(view.position.distanceTo(saved) < 1e-6);
        assert.equal(orbit.enabled, true);
    });

    it('uses the exported pan bounds and ignores malformed replacements', () => {
        assert(controller.setPanArea({ min: [-3, 5, -12], max: [4, 5, -6] }));
        assert.equal(controller.setPanArea({ min: [8, 5, -12], max: [4, 5, -6] }), false);
        assert.equal(controller.setPanArea({ min: [0, 0, 0], max: [4, 5, Infinity] }), false);
        orbit.target.set(99, 1, -99);
        orbit.dispatchEvent(new Event('change'));
        assert.deepEqual(orbit.target.toArray(), [4, 5, -12]);
    });

    it('can cancel a partially completed flight without a positional jump', () => {
        const start = view.position.clone();
        assert(controller.enterBuilding(vector(0, 2, -15), vector(0, 2, -18), vector(0, 2, -19)));
        controller.update(0.35);
        const midway = view.position.clone();
        assert(midway.distanceTo(start) > 0);

        back.dispatchEvent(new Event('click'));
        assert(view.position.equals(midway));
        controller.update(2);
        assert(view.position.distanceTo(start) < 1e-6);
        assert(controller.isOverview);
    });
});

describe('Night lighting', () => {
    it('places separate spots under lenses merged into one road mesh', () => {
        const scene = new THREE.Scene();
        const city = new THREE.Group();
        scene.add(city);
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
            -0.1, 0, 0, 0.1, 0, 0, 8, 0, 0.1, 8, 0, -0.1,
        ], 3));
        const material = new THREE.MeshStandardMaterial();
        material.name = 'Road / road_lamp_lens';
        const road = new THREE.Mesh(geometry, material);
        road.position.set(10, 6, -12);
        city.add(road);

        const lighting = new NightLighting(scene, city, []);
        lighting.update(vector(10, 0, -12), true);

        const lights = scene.getObjectByName('Night lights').children.filter(light => light.isSpotLight);
        assert.equal(lights.length, 2);
        assert.deepEqual(lights.map(light => light.position.x), [10, 18]);
        assert(lights.every(light => light.target.position.y < light.position.y));
    });

    it('uses the interior marker positions and range only for the current room', () => {
        const scene = new THREE.Scene();
        const position = vector(2, 3, 5);
        const first = { getInteriorLighting: () => ({ positions: [position], distance: 9 }) };
        const second = { getInteriorLighting: () => ({ positions: [vector(45, 3, 5)], distance: 8 }) };
        const lighting = new NightLighting(scene, new THREE.Group(), [first, second]);
        const lights = scene.getObjectByName('Night lights').children.filter(light => light.isPointLight);

        lighting.update(vector(2, 1, 5), true);
        assert(lights.every(light => light.intensity === 0));
        lighting.update(vector(2, 1, 5), false);
        const active = lights.filter(light => light.intensity > 0);
        assert.equal(active.length, 1);
        assert(active[0].position.equals(position));
        assert.equal(active[0].distance, 9);
    });
});

describe('City fog shader', () => {
    it('keeps the shared fog anchor fixed as an overview camera zooms and blends mode changes',async()=>{
        const {CityFogAnchor,setCityFogCenter,cityFogCenter,cityFogEyeToCenter}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog.mjs');
        const anchor=new CityFogAnchor(),camera=new THREE.PerspectiveCamera(),target=vector(2,1,-20);
        camera.position.set(0,22,12);
        setCityFogCenter(camera,anchor.update(camera.position,target,true,100));
        assert.deepEqual(cityFogCenter(camera).toArray(),target.toArray());
        assert.equal(cityFogEyeToCenter.y,32);
        camera.position.set(1,10,-10);
        setCityFogCenter(camera,anchor.update(camera.position,target,true,200));
        assert.deepEqual(cityFogCenter(camera).toArray(),target.toArray());
        assert.equal(cityFogEyeToCenter.y,10);
        const middle=anchor.update(camera.position,target,false,300).clone();
        assert(middle.distanceTo(camera.position)>0);
        assert(middle.distanceTo(target)>0);
        assert(anchor.update(camera.position,target,false,700).equals(camera.position));
        assert(installCityFog());
        assert.match(THREE.ShaderChunk.fog_vertex,/cityFogEyeToCenter/);
        assert.equal(THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms).cityFogEyeToCenter.value,cityFogEyeToCenter);
        assert.equal(THREE.UniformsUtils.clone(THREE.UniformsLib.fog).cityFogEyeToCenter.value,cityFogEyeToCenter);
    });
    it('uses the world-horizontal offset and applies the patch only once', () => {
        assert(installCityFog());
        assert.match(THREE.ShaderChunk.fog_vertex, /vCityFogOffsetXZ = \(mvPosition\.xyz \* mat3\(viewMatrix\)\)\.xz/);
        assert.match(THREE.ShaderChunk.fog_fragment, /float cityFogDepth = length\(vCityFogOffsetXZ\)/);
        const fragment = THREE.ShaderChunk.fog_fragment;
        assert(installCityFog());
        assert.equal(THREE.ShaderChunk.fog_fragment, fragment);
    });
});
