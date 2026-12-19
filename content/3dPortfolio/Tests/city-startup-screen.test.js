const assert = require('node:assert/strict');

describe('City loading screen', () => {
    let cityStartupScreen;
    before(async () => {
        ({ cityStartupScreen } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-startup-screen.mjs'));
    });

    function sample() {
        const node = () => ({ dataset: {state:'loading'}, attrs:{}, setAttribute(k,v){ this.attrs[k]=v; } });
        const overlay = node(), canvas = node();
        const screen = cityStartupScreen({ getElementById: id => id === 'canvas' ? canvas : overlay });
        return { overlay, canvas, screen };
    }

    it('releases the page at once after the first frame and keeps it released', () => {
        const { overlay, canvas, screen } = sample();
        assert.equal(overlay.dataset.state, 'loading');
        screen.reveal();
        assert.equal(overlay.dataset.state, 'ready');
        assert.equal(canvas.attrs['aria-busy'], 'false');
        assert.equal(overlay.attrs['aria-hidden'], 'true');
        screen.fail();
        assert.equal(overlay.dataset.state, 'ready');
    });

    it('keeps the reload option accessible on startup failure', () => {
        const { overlay, canvas, screen } = sample();
        screen.fail();
        assert.equal(overlay.dataset.state, 'error');
        assert.equal(canvas.attrs['aria-busy'], 'false');
        assert.equal(overlay.attrs['aria-hidden'], undefined);
        screen.reveal();
        assert.equal(overlay.dataset.state, 'error');
    });
});
