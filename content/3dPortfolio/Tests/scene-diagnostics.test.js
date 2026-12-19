// Diagnostic download and bounded history regressions, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const { resolveObjectURL } = require('node:buffer');
const modulePath = '../../../node_modules/.city-tests/content/3dPortfolio/Public/scene-diagnostics.mjs';

describe('City diagnostics export', () => {
    it('captures at most 10 times a second and excludes samples older than 8 seconds', async () => {
        const { SceneHistory } = await import(modulePath);
        const history = new SceneHistory();
        let calls = 0;
        for (let now = 0; now <= 12000; now += 10) history.sample(now, () => ({ value: ++calls }));
        assert.equal(calls, 121);
        const report = history.export(12055, () => ({ value: 'fresh click' }));
        assert.equal(report.version, 1);
        assert.equal(report.frames.length, 80);
        assert.equal(report.frames[0].msBeforeCapture, 7955);
        assert.deepEqual(report.frames.at(-1), { msBeforeCapture: 55, state: { value: 121 } });
        assert.deepEqual(report.current, { value: 'fresh click' });
        assert.equal(history.export(25000, () => null).frames.length, 0);
    });

    it('downloads the latest state of a paused scene without a network request', async () => {
        const { bindSceneDiagnosticDownload } = await import(modulePath);
        const viewer = new EventTarget();
        const button = new EventTarget();
        button.disabled = true;
        let blob, filename, appended = 0, removed = 0, currentPosition = 3, currentTime = 500;
        const document = {
            querySelector(id) {
                assert.equal(id, '#download-city-diagnostics');
                return button;
            },
            createElement(tag) {
                assert.equal(tag, 'a');
                return {
                    click() { filename = this.download; blob = resolveObjectURL(this.href); },
                    remove() { removed++; },
                };
            },
            body: { append() { appended++; } },
        };
        bindSceneDiagnosticDownload(viewer, timing => ({ timing, position: currentPosition }), document, () => currentTime);
        assert.equal(button.disabled, false);
        viewer.dispatchEvent(Object.assign(new Event('loop'), { realDelta: 0.016, delta: 0.032 }));
        viewer.dispatchEvent(new Event('beforeRender'));
        currentTime = 650;
        currentPosition = 4;
        viewer.dispatchEvent(Object.assign(new Event('loop'), { realDelta: 0.024, delta: 0 }));
        button.dispatchEvent(new Event('click'));
        assert.equal(appended, 1);
        assert.equal(removed, 1);
        assert.match(filename, /^city-diagnostics-.*\.json$/);
        assert.equal(blob.type, 'application/json');
        const report = JSON.parse(await blob.text());
        assert.deepEqual(report.frames, [{ msBeforeCapture: 150, state: {
            timing: { simulationMs: 32, frameMs: 16, stepMs: 32 }, position: 3,
        } }]);
        assert.deepEqual(report.current, { timing: { simulationMs: 32, frameMs: 24, stepMs: 0 }, position: 4 });
    });
});
