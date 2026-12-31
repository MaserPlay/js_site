
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ejs = require('ejs');
const { cityViewOptions, cityDebugRequest, cityStreetWalkRequest } = require('../../../node_modules/.city-tests/content/3dPortfolio/Server/view-data.js');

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
        for (const search of ['', '?debug', '?debug=0', '?debugging=1', '?nomini', '?debug=1&debug=0', '?debug=1&debug=1', '?debug%5B%5D=1', '?next=debug%3D1']) {
            assert.equal(debug.cityDebugEnabled(search), false, search);
            assert.equal(cityDebugRequest('/content/3dPortfolio/' + search), false, search);
        }
        assert.equal(debug.cityDebugEnabled('?debug=1&nomini'), true);
        for (const search of ['?debug=1&nomini', '?project=quickvox&debug=1', '?debug=%31']) {
            assert.equal(cityDebugRequest('/content/3dPortfolio/' + search), true);
            assert.equal(debug.cityDebugEnabled(search), true);
        }
    });

    it('permits first-person controls only on the dedicated street=1 URL',async()=>{
        const walk=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-street-walk-input.mjs');
        for(const query of ['', '?street', '?street=0', '?debug=1', '?street=1&street=0', '?street=1&street=1', '?next=street%3D1']){
            assert.equal(cityStreetWalkRequest('/content/3dPortfolio/'+query),false,query);
            assert.equal(walk.cityStreetWalkEnabled(query),false,query);
        }
        for(const query of ['?street=1','?street=%31&debug=1']){
            assert.equal(cityStreetWalkRequest('/content/3dPortfolio/'+query),true,query);
            assert.equal(walk.cityStreetWalkEnabled(query),true,query);
        }
        const original=Object.getOwnPropertyDescriptor(global,'location');
        Object.defineProperty(global,'location',{configurable:true,value:{search:''}});
        try { walk.installCityStreetWalk(undefined,undefined,undefined,()=>{throw Error('bound input on ordinary route')}); }
        finally { if(original) Object.defineProperty(global,'location',original); else delete global.location; }
    });

    it('uses existing translations and never sends debug controls on ordinary requests', () => {
        const template = fs.readFileSync('content/3dPortfolio/index.ejs', 'utf8');
        for (const lang of ['en', 'ru']) {
            const dict = JSON.parse(fs.readFileSync('locales/' + lang + '.json', 'utf8'));
            const missing = [];
            const render = (cityDebugPanel,cityStreetWalk=false) => ejs.render(template, {
                ...cityViewOptions, cityDebugPanel,cityStreetWalk,
                getLocale: () => lang,
                __: key => {
                    if (!Object.hasOwn(dict, key)) missing.push(key);
                    return dict[key] || key;
                },
                js_module_include: name => name + '.mjs',
            });
            const html = render(false), debugHtml = render(true), streetHtml=render(false,true);
            for(const [name,key] of [['transport','City transport'],['pedestrians','City pedestrians'],['water','City detailed water']]){
                assert.ok(!html.includes('data-city-feature="'+name+'"'));
                assert.ok(!streetHtml.includes('data-city-feature="'+name+'"'));
                assert.ok(debugHtml.includes('data-city-feature="'+name+'"'));
                assert.ok(debugHtml.includes(dict[key]));
            }
            for(const id of ['city-settings-panel-experiment','city-walk-start','city-walk-hud','city-walk-reticle']){
                assert.ok(!html.includes('id="'+id+'"'),id);
                assert.ok(!debugHtml.includes('id="'+id+'"'),id);
                assert.ok(streetHtml.includes('id="'+id+'"'),id);
            }
            assert.match(html, /href="\/content\/3dPortfolio\/Public\/city\.css"/);
            assert.match(html, /--city-action-housing-live: url\("data:image\/svg\+xml,/);
            assert.ok(cityViewOptions.settingsPinionPaths.every(p => p.startsWith('M')));
            assert.doesNotMatch(html, /id="(?:debug|debug-fps|city-graphics|simulation-pause|simulation-speed|starting-vehicles-count|pedestrian-count|download-city-diagnostics|city-project-swap)"/);
            assert.match(debugHtml, /id="debug"[^>]+hidden/);
            for (const id of ['debug-fps','city-graphics','simulation-pause','simulation-speed','starting-vehicles-count','pedestrian-count','download-city-diagnostics','city-project-swap']) {
                assert.ok(debugHtml.includes('id="' + id + '"'), id);
            }
            assert.ok(Buffer.byteLength(debugHtml) - Buffer.byteLength(html) > 4000);
            assert.match(html, /id="city-settings"/);
            assert.doesNotMatch(html, /city-button-look|debug-labels/);
            assert.match(debugHtml, /id="debug-fps"/);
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
            const entry = html.match(/<aside id="city-entry-status"[\s\S]*?<\/aside>/)[0];
            assert.match(entry,/<progress[^>]+>/);
            assert.match(entry,/<svg[^>]+aria-hidden="true"/);
            assert.doesNotMatch(entry,/<button|data-ready=|data-entry-action|data-entry-dismiss/);
            assert.ok(entry.includes(dict['City entry offline']));
            assert.ok(html.includes(dict['City quality help']));
            assert.ok(html.includes(dict['City economy quality']));
            assert.ok(html.includes(dict['City maximum quality']));
            assert.deepEqual(missing, [], lang);
        }
    });

    it('latches traffic only after sustained critical FPS at the lowest auto tier', () => {
        const traffic=new graphics.CityTrafficGovernor();
        assert.equal(traffic.sample(0,false,10),false);
        assert.equal(traffic.sample(1000,true,13),false);
        assert.equal(traffic.sample(3000,true,30),false);
        assert.equal(traffic.sample(5000,true,13),false);
        assert.equal(traffic.sample(10000,true,13),false);
        assert.equal(traffic.sample(11000,true,13),true);
        assert.equal(traffic.disabled,true);
        assert.equal(traffic.sample(12000,true,30),false);
    });
    it('applies and remembers fixed visitor modes without changing debug defaults', () => {
        const oldDoc = global.document, oldStorage = global.localStorage;
        const storage = new Map();
        const doc = new EventTarget();
        const select = new EventTarget();
        select.value = 'auto';
        doc.querySelector = () => select;
        doc.getElementById = () => null; // This fixture has no optional quality-help output.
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
