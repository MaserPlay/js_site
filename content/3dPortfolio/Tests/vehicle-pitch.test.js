// Vehicle pitch regression tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');

describe('Vehicle alignment on grades', () => {
    let THREE, VehicleActor, RoadNetwork, CityFogCulling;
    const forward = q => new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    before(async () => {
        THREE = await import('three');
        ({ VehicleActor } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/vehicle.mjs'));
        ({ RoadNetwork } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/road_network.mjs'));
        ({ CityFogCulling } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-fog-culling.mjs'));
    });

    const eastbound = (id, points) => ({ id, from: id + ':start', to: id + ':end', mode: 'vehicle', points });
    const make = (edge, network = new RoadNetwork({ edges: [edge], controls: [] })) =>
        new VehicleActor({
            startingEdge: edge.id,
            transform: new THREE.Object3D(),
            modelName: 'test.vehicle',
            localBounds: new THREE.Box3(new THREE.Vector3(-1, 0, -2), new THREE.Vector3(1, 1.5, 2)),
        }, { speed: 8, rotatingSpeed: 2 }, network, {
            getRoadFeatures: () => [],
            removeVehicle: () => { throw new Error('Ran past test road'); },
        });

    it('blocks footsteps and yields to a visitor on the same lane without blocking another level', () => {
        const car = make(eastbound('street walker',[[0,0,0],[55,0,0]]));
        const visitor = new THREE.Vector3(12,0,0);
        assert(car.blocksStreetFoot(.8,0,0));
        assert(!car.blocksStreetFoot(.8,0,3));
        assert(!car.blocksStreetFoot(.8,4,0));
        for(let i=0;i<300;i++) car.update(1/60,visitor);
        assert(car.position.x > 9 && car.position.x < 9.5);
        assert.equal(car.speed,0);
        for(let i=0;i<120;i++) car.update(1/60,new THREE.Vector3(12,4,0));
        assert(car.position.x > 12);
    });

    it('starts aligned downhill, uphill and on flat asphalt, with local -Z still forward', () => {
        for (const end of [[10, -2, 5], [-10, 2, -5], [0, 0, 10]]) {
            const edge = eastbound('incline', [[0, 0, 0], end]);
            const car = make(edge);
            const heading = new THREE.Vector3().fromArray(end).normalize();
            assert.ok(forward(car.quaternion).distanceTo(heading) < 1e-9);
            const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(car.quaternion);
            assert.ok(Math.abs(axle.y) < 1e-9);
        }
    });

    it('follows a falling segment smoothly then levels out on flat pavement', () => {
        const edge = eastbound('approach', [[0, 0, 0], [14, 0, 0], [49, -3.5, 0], [100, -3.5, 0]]);
        const car = make(edge);
        let prevPitch = 0;
        let minPitch = 0;
        let sawDownhill = false, sawFlat = false;
        for (let i = 0; i < 900 && car.position.x < 75; i++) {
            car.update(1 / 60);
            const nose = forward(car.quaternion);
            assert.ok(nose.x > .99);
            const pitch = Math.asin(nose.y);
            assert.ok(Math.abs(pitch - prevPitch) < .004, 'grade transition must not snap');
            prevPitch = pitch;
            minPitch = Math.min(minPitch, pitch);
            if (car.position.x > 36 && car.position.x < 48 && Math.abs(pitch + Math.atan(.1)) < .001) sawDownhill = true;
            if (car.position.x > 73 && Math.abs(pitch) < .001) sawFlat = true;
        }
        assert.ok(minPitch < -.09);
        assert.ok(sawDownhill);
        assert.ok(sawFlat);
    });

    it('uses the height change of the actual Y55 bridge descent in the rendered instance matrix', () => {
        const road = JSON.parse(fs.readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));
        const real = road.edges.find(edge => edge.id === 'edge.city.west.river55.forward');
        const before = real.points[6], after = real.points[7];
        assert.ok(before[1] - after[1] > 3);
        const car = make(eastbound('Y55 descent', [before, after]));
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1, 4), new THREE.MeshBasicMaterial(), 1);
        new CityFogCulling().writeVehicleInstances(mesh, [car.transform]);
        const matrix = new THREE.Matrix4();
        mesh.getMatrixAt(0, matrix);
        const heading = new THREE.Vector3(0, 0, -1).transformDirection(matrix);
        const descent = new THREE.Vector3().fromArray(after).sub(new THREE.Vector3().fromArray(before)).normalize();
        assert.ok(heading.distanceTo(descent) < 1e-7);
        assert.ok(heading.y < -.09);
    });
});
