// Shared simulation clock regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('City simulation at different render rates', () => {
    let advance, SidewalkTraffic;
    before(async () => {
        const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
        ({ advanceCitySimulation: advance } = await import(area + 'simulation-step.mjs'));
        ({ SidewalkTraffic } = await import(area + 'sidewalk-traffic.mjs'));
    });

    it('uses the entire interval at 10/30/60/200 FPS, at 1x and 3x, including jitter', () => {
        for (const frames of [[.1], [1/30], [1/60], [1/200], [.005, .093, .015, .034, .027]]) {
            for (const speed of [1,3]) {
                let elapsed = 0, distance = 0, ticks = 0;
                for (let frame = 0; elapsed < 12 - 1e-10; frame++) {
                    const delta = Math.min(12-elapsed, frames[frame % frames.length]);
                    const advanced = advance(delta * speed, step => {
                        assert(step > 0 && step <= 1 / 30 + 1e-10);
                        ticks++;
                        distance += 1.25 * step;
                    });
                    assert.equal(advanced, delta * speed);
                    elapsed += delta;
                }
                assert(ticks > 0);
                assert(Math.abs(distance - 12 * speed * 1.25) < 1e-8);
            }
        }
    });

    it('lets the same simulated pedestrian finish on red after setting out on green', () => {
        const edge = (id, from, to, a, b, kind = 'sidewalk') =>
            ({ id, from, to, points: [a,b], widthMetres: 1.6, kind, mode: 'pedestrian' });
        const roads = { edges: [
            edge('approach', 'a', 'b', [0,0,0], [0,0,10]),
            edge('zebra', 'b', 'c', [0,0,10], [4,0,10], 'crosswalk'),
            edge('exit', 'c', 'd', [4,0,10], [4,0,22]),
        ], controls: [], signalGroups: [] };
        for (const frames of [[.1], [1/30], [1/60], [1/200], [.005,.092,.019,.016,.03]]) {
            for (const speed of [1,3]) {
                let t = 0, green = false, started, cleared;
                const traffic = new SidewalkTraffic(roads, id => id === 'zebra' && green, () => 0);
                const walker = traffic.spawn('approach', .62, 'walk', .5);
                assert(walker);
                for (let frame = 0; t < 14; frame++) {
                    advance(frames[frame % frames.length] * speed, step => {
                        t += step;
                        green = t >= 5 && t < 6.6;
                        traffic.update(step);
                        if (!started && traffic.occupiedCrosswalks.has('zebra')) {
                            assert(green, 'do not enter while the pedestrian indication is red');
                            started = t;
                        }
                        if (started && !cleared && !traffic.occupiedCrosswalks.has('zebra')) cleared = t;
                    });
                }
                assert(started >= 5 && started < 5.85, 'the waiting walker uses the green immediately');
                assert(cleared > 6.6 && cleared < 10, 'finish crossing even after the green ends');
                assert.equal(walker.edgeId, 'exit');
            }
        }
    });

    it('ignores paused/invalid time and limits work after resuming from a long stall', () => {
        for (const delta of [0, -1, NaN, Infinity]) assert.equal(advance(delta, () => assert.fail()), 0);
        const steps = [];
        assert.equal(advance(10, dt => steps.push(dt)), .6);
        assert.equal(steps.length, 18);
    });
});
