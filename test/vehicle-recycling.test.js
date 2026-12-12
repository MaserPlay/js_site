// Visible road lifecycle regression on the authored v13 export (ChatGPT-assisted).
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

describe('Vehicle recycling matches the camera', () => {
    for (const stage of ['', 'astra-stage1']) it((stage || 'legacy') + ': does not pop out at a visible boundary or pop in at a visible entry road', async () => {
        const T = await import('three');
        const compiled = process.env.CITY_TRAFFIC_TEST_EMIT ?? resolve(__dirname, '../node_modules/.city-tests');
        const loadModule = name => import(pathToFileURL(resolve(compiled, 'content/3dPortfolio', name + '.mjs')).href);
        const { RoadNetwork } = await loadModule('road_network');
        const { RoadSimulationManager } = await loadModule('simulation');
        const base = resolve(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles', stage);
        const read = name => JSON.parse(readFileSync(resolve(base, name), 'utf8'));
        const network = new RoadNetwork(read('road-network.json'));
        const zone = read('simulation-zones.json').zones.find(z => z.id === 'simulation.portfolio');
        const incoming = 'edge.city.east.y0.reverse';
        const outgoing = 'edge.city.east.y0.forward';
        const oneEntry = { ...zone, portals: zone.portals.filter(p => p.direction === 'entry' && p.edgeId === incoming) };

        // Valid orbit: (8, 2, -20) target, approximately 35 m away and inside camera-area.json.
        const camera = new T.PerspectiveCamera(75, 1.8);
        camera.position.set(-24,17,-20);
        camera.lookAt(8,2,-20);
        camera.updateMatrixWorld(true);
        const bounds = new T.Box3(new T.Vector3(-1.155,0,-2.05), new T.Vector3(1.155,1.97,2.05));
        const mesh = { name:'test', geometry:{ boundingBox: bounds } };
        const actors = [], poses = [];
        const state = { network, actors, vehiclesModelsPoses: new Map([[mesh,poses]]),
            findVehicaleInstanceByName: () => [mesh,poses] };
        const manager = new RoadSimulationManager({ zones:[oneEntry] }, Object.assign(() => state, state),
            { camera, scene:new T.Scene() }, () => [{ id:'test', speed:10, rotatingSpeed:8 }]);
        const car = manager.createVehicle({ startingEdge:outgoing, modelName:'test',
            transform:new T.Object3D(), localBounds:new T.Box3() },{ speed:10, rotatingSpeed:8 });
        car.name = 'recycle';
        assert(manager.addVehicle(car));
        const fps = 40;
        for (let i=0;i<fps*11;i++) {
            for (const actor of [...actors]) actor.update(1/fps);
            manager.update(1/fps);
        }
        assert.equal(actors[0],car,'eastbound car is still visible rather than disappearing near x=75');
        assert.equal(poses[0],car.transform);
        if (stage) {
            assert(car.position.x > 79 && car.speed > 0, 'continues across the old despawn point on the longer road');
            for (let i=0;i<fps*17;i++) {
                for (const actor of [...actors]) actor.update(1/fps);
                manager.update(1/fps);
            }
        }
        assert.equal(car.position.x,stage ? 216 : 79,'continues to mapped endpoint without teleporting');
        assert.equal(car.speed,0);

        // Orient away for the retirement frame. Keep the 0.25 s recycle timer from starting a new car yet.
        camera.lookAt(-56,2,-20);
        for (const actor of [...actors]) actor.update(1/fps);
        manager.update(1/fps);
        assert.equal(actors.length,0);
        // This one entry edge starts at x79, visible from the original orbit. Queue it until looking away.
        camera.lookAt(8,2,-20);
        for (let i=0;i<fps;i++) manager.update(1/fps);
        assert.equal(actors.length,0,'visible portal-edge origin is not used for a respawn');
        assert.equal(poses.length,0);
        camera.lookAt(-56,2,-20);
        for (let i=0;i<fps;i++) manager.update(1/fps);
        assert.equal(actors.length,1);
        assert.equal(actors[0].name,car.name);
        assert.equal(actors[0].edgeId,incoming);
        assert.equal(poses.length,1);

        // A far portal can be in the frustum but still be entirely obscured by either fog mode.
        const farId = 'edge.city.east.y55.reverse';
        const farZone = { ...zone, portals: zone.portals.filter(p => p.direction === 'entry' && p.edgeId === farId) };
        const farNetwork = new RoadNetwork(read('road-network.json'));
        const farActors = [], farPoses = [];
        const farState = { network:farNetwork, actors:farActors, vehiclesModelsPoses: new Map([[mesh,farPoses]]),
            findVehicaleInstanceByName: () => [mesh,farPoses] };
        const fogScene = new T.Scene();
        const farManager = new RoadSimulationManager({ zones:[farZone] }, Object.assign(() => farState, farState),
            { camera, scene:fogScene }, () => [{ id:'test', speed:10, rotatingSpeed:8 }]);
        camera.lookAt(8,2,-20);
        farManager.onVehicleRemoved(car);
        for (let i=0;i<fps;i++) farManager.update(1/fps);
        assert.equal(farActors.length,0,'still in the frustum, with no fog yet');
        fogScene.fog = new T.Fog(0x101a2d,84,138);
        for (let i=0;i<fps;i++) farManager.update(1/fps);
        assert.equal(farActors.length,1,'can respawn through a visible, fully fogged portal without waiting for a camera pan');
        assert.equal(farActors[0].edgeId,farId);
        assert.equal(farPoses.length,1);
    });
});
