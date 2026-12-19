// Per-model walk playback regression, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let pedestrianWalkRate, PedestrianGait;
before(async () => {
    ({ pedestrianWalkRate, PedestrianGait } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs'));
});

describe('Pedestrian walk cadence', () => {
    it('synchronizes authored foot travel, including below the old minimum rate', () => {
        const { models } = require('../Public/exports/actors-runtime-candidate-v13-native-vehicles/pedestrian-catalog.json');
        const pace = models.find(model => model.id === 'city-people.amara.default.high').animations.walkCycleSpeedMps;
        assert.equal(pace, 1.1);
        assert.equal(pedestrianWalkRate(pace, pace), 1);
        assert.equal(pedestrianWalkRate(.55, pace), .5);
        assert(Math.abs(pedestrianWalkRate(.11, pace) - .1) < 1e-8);
        assert.equal(pedestrianWalkRate(0, pace), 0);
        assert.equal(pedestrianWalkRate(1.3), 1);
        assert.equal(pedestrianWalkRate(.04), .04 / 1.3);
        assert.equal(pedestrianWalkRate(1.95, pace), 1.95 / pace);
        assert.equal(pedestrianWalkRate(NaN, pace), 0);
    });

    it('preserves stride travel in a slowdown independently of the update rate', () => {
        for (const hz of [10, 30, 60, 200]) {
            const dt = 1 / hz;
            const gait = new PedestrianGait();
            const pace = 1.1;
            let travel = 0;
            let clipTime = 0;
            for (const speed of [1.32, .60, .12, .04]) {
                for (let frame = 0; frame < hz / 5; frame++) {
                    const walking = gait.update(speed, dt);
                    const rate = pedestrianWalkRate(speed, pace);
                    if (speed < 1) assert(walking, 'do not enter Idle during the slow last step');
                    travel += speed * dt;
                    clipTime += rate * dt;
                }
            }
            assert(Math.abs(clipTime * pace - travel) < 1e-10);
            assert.equal(pedestrianWalkRate(0, pace), 0);
            for (let frame = 0; frame < hz * .2; frame++) gait.update(0, dt);
            assert.equal(gait.update(0, dt), false);
        }
    });

    it('does not spin the outgoing Walk action or restart at a different phase', async () => {
        const T = await import('three');
        const { StreetCrowd } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs');
        for (const hz of [10, 30, 60, 200]) {
            const dt = 1 / hz;
            const agent = {
                kind: 'walk', pace: 1.6, radius: .28, halfLength: .3, side: .1,
                edgeId: 'path', distance: 0, offset: 0, speed: 0, yaw: 0, vx: 0, vz: 0,
            };
            let z = 0;
            const crowd = new StreetCrowd({
                update(delta) { z += agent.speed * delta; },
                pose() { return { x: 0, y: 0, z, yaw: 0 }; },
                renderPose() { return this.pose(); },
            }, []);
            const camera = new T.PerspectiveCamera(54, 1.3, .1, 80);
            camera.position.set(6, 4, -3);
            camera.lookAt(0, 0, 8);
            camera.updateMatrixWorld(true);
            const clip = (name, value) => new T.AnimationClip(name, 1, [
                new T.NumberKeyframeTrack('.position[x]', [0, .5, 1], [0, value, 0]),
            ]);
            crowd.createView(agent, {
                source: new T.Group(), walk: clip('Walk', 1), idle: clip('Idle', 0),
                model: { id: 'cadence-test', forwardAxis: '+Z', animations: { walkCycleSpeedMps: 1.3 } },
            }, .11);
            const actor = crowd.views[0];
            const simulate = (speed, frames) => {
                agent.speed = speed;
                for (let frame = 0; frame < frames; frame++) crowd.update(dt, camera);
            };
            simulate(1.3, hz / 2);
            let phase = actor.walk.time;
            simulate(.052, hz / 5);
            assert.equal(actor.active, actor.walk);
            assert(Math.abs((actor.walk.time - phase + 1) % 1 - .008) < 1e-8);
            phase = actor.walk.time;
            simulate(0, .4 * hz);
            assert.equal(actor.active, actor.idle);
            assert.equal(actor.walk.time, phase, 'do not advance while fading out at a stop');
            simulate(1.3, Math.ceil(hz * .076));
            assert.equal(actor.active, actor.walk);
            assert((actor.walk.time - phase + 1) % 1 < .15, 'same phase upon resuming');
        }
    });
});
