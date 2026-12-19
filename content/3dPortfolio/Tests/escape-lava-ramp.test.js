// Escape From Lava deck/sidewalk regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Escape From Lava approach', () => {
    it('does not use paving under its merged v09 deck but permits the top and the path beside it', async () => {
        const THREE = await import('three');
        const { walkablePavement } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/walkable-pavement.mjs');
        const city = new THREE.Group();
        const material = new THREE.MeshBasicMaterial();
        material.name = 'City v09 • pedestrian stone';
        const addPlane = (name, x, y, z, width) => {
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 10), material);
            mesh.name = name;
            mesh.position.set(x, y, z);
            mesh.rotation.x = -Math.PI / 2;
            city.add(mesh);
        };
        addPlane('Main sidewalk', -8, .172, -35, 10);
        addPlane('FS_mesh_City_v09_pedestrian_connections001', -7.5, .918, -35, 1.8);
        addPlane('FS_mesh_City_v09_pedestrian_connections001', -10, .918, -35, 1.2);
        const surface = walkablePavement(city, [{ points: [[-6, .172, -40], [-6, .172, -30]] }]);

        assert.equal(surface(-7.5, -35, .172), undefined);
        assert(Math.abs(surface(-7.5, -35, .8) - .918) < 1e-8);
        assert(Math.abs(surface(-6.2, -35, .172) - .172) < 1e-8);
        assert(Math.abs(surface(-10, -35, .172) - .172) < 1e-8, 'other parts of the merged mesh are not treated as this solid deck');
    });

    it('keeps walkers on an authored narrow ramp without freezing or lateral shortcuts', async () => {
        const { SidewalkTraffic } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs');
        const edge = { id: 'street', from: 'a', to: 'b', mode: 'pedestrian',
            kind: 'sidewalk', widthMetres: 1.25, points: [[0, 0, 0], [0, 0, 20]] };
        const ramp = (x, z) => x >= .98 && Math.abs(z - 5) <= .55 ? Math.min((x - .98) * .35, .6)
            : x >= .98 && z >= 5.55 && z <= 6.05 ? Math.min((x - .98) * .35, .6) : 0;
        const traffic = new SidewalkTraffic({ edges: [edge], controls: [], signalGroups: [] }, () => true, ramp);
        const visit = { id: 'ramp', sidewalkId: 'street', followCenterline: true,
            waypoints: [[0, 0, 5], [3, .6, 5], [3, .6, 6], [0, 0, 6]] };
        assert(traffic.addDestination(visit));
        const walker = traffic.spawn(visit.id, 0, 'walk', .91);
        assert(walker);
        let maxHeight = 0;
        let previous = 0;
        for (let frame = 0; frame < 60 * 15 && walker.edgeId === visit.id; ++frame) {
            traffic.update(1 / 60);
            const { x, y, z } = traffic.pose(walker);
            assert.equal(walker.offset, 0);
            assert(Math.abs(y - ramp(x, z)) < .012);
            assert(Math.abs(y - previous) < .02);
            previous = y;
            maxHeight = Math.max(maxHeight, y);
        }
        assert(maxHeight >= .59);
        assert.equal(walker.edgeId, 'street');
    });

    it('reaches the Lava landing without entering the building threshold', async () => {
        const { cityDestinations } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/pedestrian-destinations.mjs');
        const visit = cityDestinations.find(route => route.id === 'visit.lava-promenade');
        assert(visit?.followCenterline);
        assert.equal(visit.sidewalkId, 'edge.avenue.pedestrian.outer.west');
        // Closest edge of the threshold from the placed EscapeFromLava.glb in v13.
        const thresholdX = -8.38;
        const clearance = Math.min(...visit.waypoints.map(([x]) => x - thresholdX));
        assert(clearance >= .6);
        assert(visit.waypoints.some(([, y, z]) => y >= .91 && z >= -38 && z <= -35.35));
    });
});
