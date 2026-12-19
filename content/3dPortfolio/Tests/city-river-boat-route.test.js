// Continuous riverboat routing regression, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Riverboat route clock', () => {
    it('keeps speed and pose consistent at 10/30/60/200 FPS, at 1x and 3x', async () => {
        const T = await import('three');
        const { riverBoatRoute, authoredBoatReach } =
            await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/river-boat-route.mjs');
        for (const [name, z] of [['River v23 • Катер', -26], ['River v23 • Моторная яхта', -105]]) {
            const reach = authoredBoatReach(name);
            const route = riverBoatRoute(reach, z);
            const p = new T.Vector3(), heading = new T.Vector3();
            const q = new T.Vector3(), heading2 = new T.Vector3();
            route.sample(0, p, heading);
            route.sample(route.period, q, heading2);
            assert.ok(p.distanceTo(q) < 1e-8);
            assert.ok(heading.distanceTo(heading2) < 1e-8);
            // Cross the actual modular boundary as well as all straight/arc joins.
            for (let t = 0; t <= route.period + 1; t += 0.005) {
                route.sample(t, p, heading);
                route.sample(t + 0.003, q, heading2);
                assert.ok(p.distanceTo(q) > reach.speed * 0.0029 && p.distanceTo(q) < reach.speed * 0.0031);
                assert.ok(heading.dot(heading2) > 0.99999);
            }
            for (const speed of [1, 3]) {
                route.sample(21 * speed, p, heading);
                for (const fps of [10, 30, 60, 200]) {
                    let elapsed = 0;
                    for (let frame = 0; frame < fps * 21; frame++) {
                        elapsed += speed / fps;
                        route.sample(elapsed, q, heading2);
                    }
                    assert.ok(p.distanceTo(q) < 1e-8, name + ' ' + fps + ' FPS ' + speed + 'x');
                    assert.ok(heading.distanceTo(heading2) < 1e-8);
                }
            }
            route.sample(4, p, heading);
            route.sample(12, q, heading2);
            assert.ok(p.distanceTo(q) > 5);
        }
    });
});
