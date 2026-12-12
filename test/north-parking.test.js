// North parking regression tests developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const compiled = '../node_modules/.city-tests/content/3dPortfolio/';
const exportPath = path.join(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles');
const read = name => JSON.parse(fs.readFileSync(path.join(exportPath, name)));

describe('North court parking', () => {
    it('uses the audited bays and merges at the exact southbound lane pose', async () => {
        const T = await import('three');
        const { RoadNetwork } = await import(compiled + 'road_network.mjs');
        const { readNorthParking, chooseNorthBays, makeParkingRoute, parkingRouteFits, placeParkingPose } =
            await import(compiled + 'north-parking.mjs');
        const road = new RoadNetwork(read('road-network.json'));
        const metadata = read('north-gardens-v1/parking.json');
        assert.equal(readNorthParking({}, road), undefined);
        const invalid = structuredClone(metadata);
        invalid.markers.find(m => m.role === 'exit').position[0] += 5;
        assert.equal(readNorthParking(invalid, road), undefined);

        const layout = readNorthParking(metadata, road);
        const bays = chooseNorthBays(layout, () => 0);
        assert.deepEqual(bays.map(b => b.id), ['parking.north.E3', 'parking.north.W2']);
        const SUV = new T.Box3(new T.Vector3(-1.155, 0, -2.048), new T.Vector3(1.155, 1.97, 2.048));
        for (const bay of bays) {
            const route = makeParkingRoute(bay, layout.exit);
            assert.equal(parkingRouteFits(route,SUV),true,bay.id);
            assert.equal(parkingRouteFits(route,SUV.clone().expandByScalar(2)),false);
            const pose = new T.Object3D();
            placeParkingPose(route,0,0,pose);
            assert.deepEqual(pose.position.toArray(),bay.position);
            const forward = () => new T.Vector3(0,0,-1).applyQuaternion(pose.quaternion);
            assert(forward().dot(new T.Vector3(...bay.forward)) > 0.999);
            if (route.legs.length === 2) {
                placeParkingPose(route,0,route.legs[0].length,pose);
                const before = pose.position.clone(), heading = forward();
                placeParkingPose(route,1,0,pose);
                assert(pose.position.distanceTo(before) < 1e-8);
                assert(forward().dot(heading) > 0.999);
            }
            placeParkingPose(route,route.legs.length-1,route.legs.at(-1).length,pose);
            assert(pose.position.distanceTo(new T.Vector3(...layout.exit.points[0])) < 1e-7);
            assert(forward().dot(new T.Vector3(...layout.exit.points[1]).sub(pose.position).normalize()) > 0.999);
        }
    });

    it('holds both cars at spawn, yields, retries the merge and hands both poses to road traffic', async () => {
        const T = await import('three');
        const { RoadNetwork } = await import(compiled + 'road_network.mjs');
        const { RoadSimulationManager } = await import(compiled + 'simulation.mjs');
        const network = new RoadNetwork(read('road-network.json'));
        const model = 'vehicle.suv.classic-olive.v1';
        const bounds = new T.Box3(new T.Vector3(-1.155,0,-2.048),new T.Vector3(1.155,1.97,2.048));
        const poses = [];
        const actorList = [];
        const table = [{ geometry: { boundingBox: bounds } },poses];
        const state = { network, actors: actorList, findVehicaleInstanceByName: () => table,
            vehiclesModelsPoses: new Map([[{ ...table[0],name:model.replaceAll('.','') },poses]]) };
        // Supports the Scene instance and the procedural pre-refactor application snapshot.
        const scene = Object.assign(() => state, state);
        const manager = new RoadSimulationManager(read('simulation-zones.json'),scene,{},() => [
            { id: model, speed: 10, rotatingSpeed: 8 },
        ]);
        manager.seedNorthParking(read('north-gardens-v1/parking.json'),2);
        assert.equal(poses.length,2);
        const slots = poses.map(p => p.position.clone());
        assert(slots[0].distanceTo(slots[1]) > 15);
        const entry = manager.northParking.layout.entry, exit = manager.northParking.layout.exit;
        const turn = manager.northParking.layout.turn;

        assert.deepEqual(manager.getRoadFeatures({ edgeId: entry.id, frontOverhangMetres: 2 },0),[]);
        const blocker = { edgeId:turn.id };
        network.spawnVehicleActor(turn.id,blocker);
        for (let i=0;i<200;i++) manager.northParking.update(0.1);
        assert.deepEqual(poses.map(p => p.position.toArray()), slots.map(p => p.toArray()));
        network.removeVehicleActor(blocker);
        manager.northParking.update(0);
        assert.deepEqual(poses.map(p => p.position.toArray()), slots.map(p => p.toArray()));
        manager.northParking.update(0.1);
        assert.equal(manager.getRoadFeatures({ edgeId: entry.id, frontOverhangMetres: 2 },0)[0].maxSpeedMps,0);

        // Reject the first lane insertion, then verify the same rendered pose can retry.
        const addVehicle = manager.addVehicle.bind(manager);
        let refusals = 0;
        manager.addVehicle = (actor, rendered) => {
            if (refusals++ === 0) {
                assert.equal(rendered,true);
                assert.equal(actorList.length,0);
                return false;
            }
            return addVehicle(actor,rendered);
        };
        let now=0;
        const limit = 100;
        while(actorList.length < 2 && now < limit) {
            for(const actor of actorList) actor.update(0.1);
            manager.northParking.update(0.1);
            now += 0.1;
            if(actorList.some(a => a.edgeId !== exit.id)) {
                // In the small test we don't need to follow the cars around the whole city.
                for (const a of actorList) a.cruiseSpeed = 0;
            }
        }
        assert.equal(actorList.length,2);
        assert(refusals >= 3);
        assert.equal(poses.length,2,'each handoff keeps the original instance transform');
        assert(actorList.every(a=>poses.includes(a.transform)));
        assert.equal(manager.northParking.reserved,false);
        assert.deepEqual(manager.getRoadFeatures({ edgeId: entry.id, frontOverhangMetres: 2 },0),[]);
    });
});
