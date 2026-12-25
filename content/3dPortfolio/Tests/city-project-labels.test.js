const assert = require('node:assert/strict');

describe('City project labels', () => {
    let projectLabelsEnabled;
    before(async () => {
        ({ projectLabelsEnabled } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-project-label-preview.mjs'));
    });
    it('shows labels by default, remembers a disabled preference, and permits explicit preview comparisons', () => {
        assert.equal(projectLabelsEnabled(null, null), true);
        assert.equal(projectLabelsEnabled('false', null), false);
        assert.equal(projectLabelsEnabled('true', null), true);
        assert.equal(projectLabelsEnabled('false', '1'), true);
        assert.equal(projectLabelsEnabled('true', '0'), false);
    });
});
