import assert from 'node:assert/strict';
import {observeApproachProgress} from '../scripts/pedestrian-approach-progress.mjs';
function follow(values, base) {
    return values.reduce((state, along, i) => observeApproachProgress(state,
        {edge:'walk.west',zebra:'west-to-east',clock:i,along}), base);
}
describe('green approach progress', () => {
    it('detects stepbacks followed by forward steps without net progress', () => {
        const state = follow([2.5, 2.64, 2.41, 2.59, 2.45, 2.55]);
        assert.equal(state.oscillating,true);
        assert(state.switches >= 2 && state.backward >= .22);
    });
    it('ignores jitter, a single yield and separately steady progress', () => {
        for (const sequence of [
            [2.5,2.52,2.47,2.51,2.48,2.52],
            [2.5,2.3,2.3,2.3,2.58,2.66],
            [2.5,2.65,2.55,2.88,2.73,3.38],
        ]) assert.equal(follow(sequence).oscillating,false);
    });
    it('resets on a closed phase or an edge change', () => {
        const old = follow([2.5,2.7,2.4,2.7,2.4]);
        assert.equal(observeApproachProgress(old,undefined),undefined);
        const next = observeApproachProgress(old,{edge:'walk.next',zebra:'west-to-east',clock:5,along:0});
        assert.equal(next.switches,0);
        assert.equal(next.oscillating,false);
    });
});
