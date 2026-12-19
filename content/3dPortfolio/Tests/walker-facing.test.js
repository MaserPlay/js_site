// Regression: tiny lateral adjustments do not swing the whole body.
// Developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Pedestrian travel heading', () => {
    let heading;
    before(async () => {
        ({pedestrianTravelHeading: heading} = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/sidewalk-traffic.mjs'));
    });

    it('does not alternate left and right during near-stationary avoidance, including a small backstep', () => {
        let angle = .2;
        for (let i=0; i<120; ++i) {
            angle = heading(angle, .2, i%2 ? .4 : -.4, i<60 ? .035 : -.15, i<60 ? .02 : -.15);
            assert.equal(angle,.2);
        }
        assert.equal(heading(angle,.3,0,0,0),angle,'a settled pedestrian does not turn');
    });

    it('can lean into a real diagonal, follows bends and treats equivalent wrapped angles the same', () => {
        const diagonal = heading(0,0,.7,1,1);
        assert(diagonal>=.30 && diagonal<=.34);
        const west = heading(0,-Math.PI,0,-1,1);
        assert(Math.abs(west + Math.PI)<1e-8);
        const bend = heading(0, Math.PI/2,1,0,1);
        assert(Math.abs(bend - Math.PI/2)<1e-8);
    });
});
