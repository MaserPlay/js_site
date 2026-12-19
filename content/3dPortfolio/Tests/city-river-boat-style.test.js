// Boat finish and wake regressions, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Riverboat finish', () => {
    it('preserves model geometry, separates finishes and removes glass refraction', async () => {
        const T = await import('three');
        const { finishAuthoredBoat } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-boat-style.mjs');
        const hull = new T.MeshPhysicalMaterial({ name: 'Cyber Boat / v23 / boat_hull' });
        const glass = new T.MeshPhysicalMaterial({ name: 'Cyber Boat / v23 / boat_glass', transmission: 0.88 });
        const deckTexture = new T.Texture();
        const deck = new T.MeshStandardMaterial({ name: 'Cyber Boat / v23 / boat_deck', map: deckTexture });
        const light = new T.MeshStandardMaterial({ name: 'Cyber Boat / v23 / boat_red', emissiveIntensity: 1.6 });
        const geometry = new T.BoxGeometry();
        const boats = [new T.Group(), new T.Group()];
        boats.forEach((boat, i) => {
            boat.add(...[hull, glass, deck, light].map(material => new T.Mesh(geometry, material)));
            finishAuthoredBoat(boat, i === 1);
            const [newHull, newGlass, newDeck, nav] = boat.children;
            assert.strictEqual(newHull.geometry, geometry);
            assert.notStrictEqual(newHull.material, hull);
            assert.notStrictEqual(newGlass.material, glass);
            assert.equal(newGlass.material.transmission, 0);
            assert.equal(newGlass.material.transparent, true);
            assert.equal(newGlass.material.depthWrite, false);
            assert.strictEqual(newDeck.material.map, deckTexture);
            assert.strictEqual(nav.material, light);
        });
        assert.equal(glass.transmission, 0.88);
        assert.notDeepEqual(boats[0].children[0].material.color.toArray(), boats[1].children[0].material.color.toArray());
    });

    it('draws at most 36 wake triangles per boat and stays on the moving water and in fog', async () => {
        const T = await import('three');
        const { buildBoatWake } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-boat-style.mjs');
        const scene = new T.Group();
        const route = {
            period: 100,
            sample(t, point, heading) { point.set(-72, 0, t * 2); heading.set(0, 0, 1); },
        };
        const eye = new T.Vector3(-55, 20, 10), rest = new T.Vector3(-72, 0, -10);
        const boat = new T.Vector3(-72, 0, 6);
        const h = (x, z, _, time) => z * 0.002 + time * 0.02;
        const wake = buildBoatWake(scene, route, h, rest, 4.5, 2, false);
        assert.equal(wake.mesh.geometry.index.count / 3, 36);
        wake.update(eye, 2, 3, boat);
        assert.equal(wake.mesh.visible, true);
        assert.equal(wake.mesh.material.fog, true);
        const positions = wake.mesh.geometry.getAttribute('position');
        const colors = wake.mesh.geometry.getAttribute('color');
        assert.equal(colors.itemSize, 4);
        assert.equal(positions.count, 40);
        for (let i = 0; i < positions.count; i++) {
            assert.ok(Math.abs(positions.getY(i) - h(positions.getX(i),positions.getZ(i),eye,2) - 0.04) < 1e-7);
            assert.ok(positions.getZ(i) < boat.z - 4);
            assert.ok(colors.getW(i) >= 0 && colors.getW(i) < 0.36);
        }
        assert.ok(Math.abs(colors.getW(0)) < 1e-8 && Math.abs(colors.getW(39)) < 1e-8);
        const previous = positions.getZ(0);
        wake.update(eye, 3, 5, boat);
        assert.ok(Math.abs(positions.getZ(0) - previous - 4) < 1e-6);
        eye.set(800, 3, 10);
        wake.update(eye, 3, 5, boat);
        assert.equal(wake.mesh.visible, false);
    });
});
