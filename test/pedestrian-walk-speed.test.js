// Per-model walk playback regression, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Pedestrian walk cadence', () => {
    it('synchronizes authored foot travel without changing the existing default', async () => {
        const { pedestrianWalkRate } = await import('../node_modules/.city-tests/content/3dPortfolio/street-crowd.mjs');
        const { models } = require('../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/pedestrian-catalog.json');
        const amara = models.find(model => model.id === 'city-people.amara.default.high');
        const pace = amara.animations.walkCycleSpeedMps;
        assert.equal(pace, 1.1);
        assert.equal(pedestrianWalkRate(pace, pace), 1);
        assert.equal(pedestrianWalkRate(.55, pace), .5);
        assert(Math.abs(pedestrianWalkRate(.11, pace) - .1) < 1e-8);
        assert.equal(pedestrianWalkRate(0, pace), 0);
        assert.equal(pedestrianWalkRate(1.3), 1);
        assert.equal(pedestrianWalkRate(.04), .25);
    });
});