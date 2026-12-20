
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ejs = require('ejs');
const { cityViewOptions } = require('../../../node_modules/.city-tests/content/3dPortfolio/Server/view-data.js');

describe('City visitor settings', () => {
    let debug, graphics;
    before(async () => {
        debug = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/debug-controls.mjs');
        graphics = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-quality.mjs');
    });

    it('can be imported by the Node traffic simulation without browser globals', async () => {
        const runtime = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/debug.mjs');
        assert.equal(runtime.modificateDelta(.25), .25);
        assert.equal(runtime.getPedestrianCount(),6);
    });

    it('requires an explicit debug=1 link', () => {
        for (const search of ['', '?debug', '?debug=0', '?debugging=1', '?nomini', '?debug=1&debug=0']) {
            assert.equal(debug.cityDebugEnabled(search), false, search);
        }
        assert.equal(debug.cityDebugEnabled('?debug=1&nomini'), true);
    });

    it('uses the existing shared EJS translations and starts with debug hidden', () => {
        const template = fs.readFileSync('content/3dPortfolio/index.ejs', 'utf8');
        for (const lang of ['en', 'ru']) {
            const dict = JSON.parse(fs.readFileSync('locales/' + lang + '.json', 'utf8'));
            const missing = [];
            const html = ejs.render(template, {
                ...cityViewOptions,
                getLocale: () => lang,
                __: key => {
                    if (!Object.hasOwn(dict, key)) missing.push(key);
                    return dict[key] || key;
                },
                js_module_include: name => name + '.mjs',
            });
            assert.match(html, /href="\/content\/3dPortfolio\/Public\/city\.css"/);
            assert.match(html, /--city-action-housing-live: url\("data:image\/svg\+xml,/);
            assert.ok(cityViewOptions.settingsPinionPaths.every(p => p.startsWith('M')));
            assert.match(html, /id="debug"[^>]+hidden/);
            assert.match(html, /id="city-settings"/);
            assert.doesNotMatch(html, /city-button-look|debug-labels/);
            assert.match(html, /id="debug-fps"/);
            assert.match(html, /id="city-public-quality" aria-describedby="city-quality-help"/);
            const guide = html.match(/<aside id="city-camera-guide"[\s\S]*?<\/aside>/)[0];
            for (const [row, gesture, action] of [
                ['move', dict['City camera touch pan'], 'pan'],
                ['rotate', dict['City camera touch rotate'], 'rotate'],
                ['zoom', dict['City camera touch zoom'], 'zoom'],
            ]) {
                const item = guide.match(new RegExp('<li class="camera-guide-' + row + '">[\\s\\S]*?<\\/li>'))[0];
                assert.match(item, /<kbd class="camera-guide-touch"><svg [^>]+aria-hidden="true"><path fill="currentColor"/);
                assert.ok(item.includes('<span>' + gesture + '</span></kbd>'));
                assert.ok(item.includes('<span>' + dict['City camera ' + action] + '</span>'));
            }
            assert.ok(html.includes(dict['City quality help']));
            assert.ok(html.includes(dict['City economy quality']));
            assert.ok(html.includes(dict['City maximum quality']));
            assert.deepEqual(missing, [], lang);
        }
    });

    it('applies and remembers fixed visitor modes without changing debug defaults', () => {
        const oldDoc = global.document, oldStorage = global.localStorage;
        const storage = new Map();
        const doc = new EventTarget();
        const select = new EventTarget();
        select.value = 'auto';
        doc.querySelector = () => select;
        global.document = doc;
        global.localStorage = {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
        };
        try {
            let ratio = 1, applied;
            const renderer = {getPixelRatio: () => ratio, setPixelRatio: v => { ratio = v; }};
            const scene = {};
            graphics.installCityGraphics(scene, renderer, null);
            graphics.observeCityGraphics(scene, state => { applied = state; });
            assert.equal(applied.shadows, true);
            select.value = 'economy';
            select.dispatchEvent(new Event('change'));
            assert.equal(applied.shadows, false);
            assert.equal(ratio, .65);
            assert.equal(storage.get('city-visitor-quality'), 'economy');
            select.value = 'auto';
            graphics.installCityGraphics(scene, renderer, null);
            assert.equal(select.value, 'economy');
            const controller = graphics.installCityGraphics(scene, renderer, null);
            graphics.observeCityGraphics(scene, state => { applied = state; });
            select.value = 'maximum';
            select.dispatchEvent(new Event('change'));
            assert.equal(applied.shadowSize, 2048);
            assert.equal(applied.shadowHz, 60);
            assert.equal(applied.shadows, true);
            assert.equal(ratio, 1);
            // Sustained 20 FPS must not make Maximum blurry.
            for (let ms = 0; ms < 30000; ms += 50) controller.update(ms);
            assert.equal(applied.shadowSize, 2048);
            assert.equal(ratio, 1);
            assert.equal(storage.get('city-visitor-quality'), 'maximum');
            select.value = 'auto';
            graphics.installCityGraphics(scene, renderer, null);
            assert.equal(select.value, 'maximum');
            doc.querySelector = () => null;
            graphics.installCityGraphics({}, renderer, null);
            assert.equal(ratio, 1);
        } finally {
            if (oldDoc === undefined) delete global.document; else global.document = oldDoc;
            if (oldStorage === undefined) delete global.localStorage; else global.localStorage = oldStorage;
        }
    });
});
