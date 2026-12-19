// Debug control regressions developed with ChatGPT assistance.
const assert = require('node:assert/strict');

let bindDebugControls, readSimulationSpeed, readPedestrianCount, MAX_PEDESTRIANS;
before(async () => {
    ({ bindDebugControls, readSimulationSpeed, readPedestrianCount, MAX_PEDESTRIANS } =
        await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/debug-controls.mjs'));
});

function fixture(valueAsNumber, checked) {
    return {
        speed: Object.assign(new EventTarget(), { valueAsNumber }),
        speedOutput: { value: '1\u00d7' },
        markers: Object.assign(new EventTarget(), { checked }),
        overlay: { hidden: false },
    };
}

describe('Debug form state', () => {
    it('synchronizes the crowd count on load and on input without reloading', () => {
        const controls = fixture(1, false);
        controls.crowd = { count: Object.assign(new EventTarget(), { valueAsNumber: 6 }), output: { value: '' } };
        bindDebugControls(controls, new EventTarget());
        assert.equal(controls.crowd.output.value, '6');
        controls.crowd.count.valueAsNumber = 0;
        controls.crowd.count.dispatchEvent(new Event('input'));
        assert.equal(controls.crowd.output.value, '0');
    });

    it('uses the same raised crowd limit in the debug UI and simulation', () => {
        const source = require('node:fs').readFileSync('content/3dPortfolio/index.ejs', 'utf8');
        assert.equal(Number(source.match(/id="pedestrian-count"[^>]*max="(\d+)"/)[1]), MAX_PEDESTRIANS);
        assert.equal(readPedestrianCount({ valueAsNumber: 40 }), MAX_PEDESTRIANS);
        assert.equal(readPedestrianCount({ valueAsNumber: NaN }), 6);
    });

    it('leaves the marker checkbox off in a fresh page', () => {
        const source = require('node:fs').readFileSync('content/3dPortfolio/index.ejs', 'utf8');
        const input = source.match(/<input\b[^>]*\bid="debug-labels"[^>]*>/);
        assert(input);
        assert.doesNotMatch(input[0], /\bchecked\b/);
    });

    it('starts the simulation at 1x despite a previously restored slider value', () => {
        const controls = fixture(0.5, false);
        bindDebugControls(controls, new EventTarget());
        assert.equal(controls.speedOutput.value, '1\u00d7');
        assert.equal(readSimulationSpeed(controls.speed), 1);
        assert.equal(controls.overlay.hidden, true);
    });

    it('keeps restored settings and input changes synchronized', () => {
        const page = new EventTarget();
        const controls = fixture(1, true);
        bindDebugControls(controls, page);
        assert.equal(controls.overlay.hidden, false);

        controls.speed.valueAsNumber = 0.5;
        controls.markers.checked = false;
        page.dispatchEvent(new Event('pageshow'));
        assert.equal(controls.speedOutput.value, '1\u00d7');
        assert.equal(controls.overlay.hidden, true);
        controls.speed.valueAsNumber = 0.5;
        page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        assert.equal(controls.speedOutput.value, '0.5\u00d7');

        controls.speed.valueAsNumber = 3;
        controls.speed.dispatchEvent(new Event('input'));
        controls.markers.checked = true;
        controls.markers.dispatchEvent(new Event('change'));
        assert.equal(controls.speedOutput.value, '3\u00d7');
        assert.equal(readSimulationSpeed(controls.speed), 3);
        assert.equal(controls.overlay.hidden, false);
    });
});
