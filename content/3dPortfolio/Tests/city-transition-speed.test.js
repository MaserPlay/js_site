const assert = require('node:assert/strict');
const THREE = require('three');

describe('City transition speed', () => {
    let CityCameraController, installTransitionSpeedSetting;
    before(async () => {
        ({ CityCameraController } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/camera.mjs'));
        ({ installTransitionSpeedSetting } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-transition-speed.mjs'));
    });

    it('saves the next transition speed and restores it when reopening the city', () => {
        const document = global.document, storage = global.localStorage;
        const select = Object.assign(new EventTarget(), { value: '1' });
        const saved = new Map();
        const speeds = [];
        global.document = { querySelector: () => select };
        global.localStorage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
        try {
            const controller = { setTransitionSpeed: speed => speeds.push(speed) };
            installTransitionSpeedSetting(controller);
            select.value = '2';
            select.dispatchEvent(new Event('change'));
            select.value = '1';
            installTransitionSpeedSetting(controller);
            assert.equal(select.value, '2');
            assert.deepEqual(speeds, [1, 2, 2]);
        } finally {
            if (document === undefined) delete global.document; else global.document = document;
            if (storage === undefined) delete global.localStorage; else global.localStorage = storage;
        }
    });

    it('takes half the time for the same staircase and leaves manual orbit unchanged', () => {
        const window = global.window;
        global.window = new EventTarget();
        try {
            const vector = (x, y, z) => new THREE.Vector3(x, y, z);
            for (const speed of [1, 1.5, 2]) {
                const camera = new THREE.PerspectiveCamera();
                camera.position.set(0, 0, 10);
                const orbitDeltas = [];
                const orbit = Object.assign(new EventTarget(), {
                    object: camera.clone(), target: vector(0, 0, 0),
                    update: delta => orbitDeltas.push(delta),
                });
                const canvas = Object.assign(new EventTarget(), { style: {} });
                const controller = new CityCameraController(camera, orbit, canvas, null);
                controller.setTransitionSpeed(speed);
                controller.update(0.1);
                assert.deepEqual(orbitDeltas, [0.1]);
                assert.ok(controller.enterBuilding(vector(0, 0, 3), vector(0, 0, 0), vector(0, 0, -1)));
                controller.update(1);
                const route = [vector(0, 0, 1.6), vector(0, 2.4, 3.4)];
                let arrivals = 0;
                assert.ok(controller.moveWithinRoom(route, vector(0, 2.4, 0), () => arrivals++));
                controller.update(0.99 / speed);
                assert.equal(arrivals, 0);
                controller.update(0.02 / speed);
                assert.equal(arrivals, 1);
                assert.ok(camera.position.distanceTo(route[1]) < 1e-8);
                assert.ok(controller.moveWithinRoom(route.slice().reverse(), vector(0, 0, 0), () => arrivals++));
                controller.update(1.01 / speed);
                assert.equal(arrivals, 2);
            }
        } finally {
            if (window === undefined) delete global.window; else global.window = window;
        }
    });
});
