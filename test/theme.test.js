const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync('static/index.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

function page(cookieValue, dark = false, script = source) {
    const cookies = new Map([['lang', 'ru']]);
    if (cookieValue !== undefined) cookies.set('theme', cookieValue);
    const node = (mode, initial = []) => {
        const classes = new Set(initial), attrs = new Map(mode ? [['val', mode]] : []);
        return { classes, attrs, classList: {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
        }, getAttribute: name => attrs.get(name) ?? null, setAttribute: (name, value) => attrs.set(name, value), removeAttribute: name => attrs.delete(name) };
    };
    const icon = node(null, ['btn', 'bi', 'bi-patch-question-fill']), root = node(null);
    const options = ['auto_theme', 'light', 'dark'].map(mode => node(mode));
    let reloads = 0, cookieReads = 0;
    const mediaListeners = new Set(), handlers = new Map();
    const media = { matches: dark, addEventListener: (event, callback) => { assert.equal(event, 'change'); mediaListeners.add(callback); } };
    const context = vm.createContext({ console, window: {matchMedia: query => {assert.equal(query, '(prefers-color-scheme: dark)'); return media;}}, document: {
        get cookie() { cookieReads++; return [...cookies].map(([k, v]) => `${k}=${v}`).join('; '); },
        set cookie(value) {
            const [pair, ...attributes] = value.split(';'); const pos = pair.indexOf('=');
            const key = pair.slice(0, pos), val = pair.slice(pos + 1);
            if (attributes.some(part => part.trim() === 'Max-Age=0')) cookies.delete(key); else cookies.set(key, val);
        }, documentElement: root, getElementById: id => id === 'theme-change' ? icon : null,
        querySelectorAll: selector => selector === '.scChngThm' ? options : [], getElementsByClassName: () => [],
        location: { reload: () => { reloads++; } },
    }, $: selector => {
        if (typeof selector !== 'string') return {attr: name => selector.getAttribute(name)};
        const object = { off: event => {handlers.delete(`${selector}:${event}`); return object;}, on: (event, callback) => {handlers.set(`${selector}:${event}`, callback); return object;} };
        return object;
    }, bootstrap: {} });
    vm.runInContext(script, context);
    return { ...context, cookies, icon, root, options, mediaListeners, handlers, get cookieReads() {return cookieReads;}, get reloads() {return reloads;},
        system(isDark) { media.matches = isDark; for (const listener of mediaListeners) listener({matches: isDark}); },
        click(mode) { handlers.get('.scChngThm:click.siteTheme').call(options.find(option => option.getAttribute('val') === mode)); },
        state() { return JSON.parse(JSON.stringify(context.theme())); },
        evaluate(script) { return vm.runInContext(script, context); },
    };
}

describe('Live site theme', () => {
    it('resolves absent/legacy/invalid preference to system theme and explicit modes correctly', () => {
        for (const value of [undefined, 'invalid=value', 'auto_theme', 'auto']) {
            const light = page(value, false), dark = page(value, true);
            assert.deepEqual(light.state(), {mode:'auto',effective:'light'});
            assert.deepEqual(dark.state(), {mode:'auto',effective:'dark'});
            assert.equal(light.cookieReads, 1); assert.equal(dark.cookieReads, 1);
            assert.equal(light.root.attrs.get('data-bs-theme'), 'light');
            assert(light.icon.classes.has('bi-display'));
            assert(light.options[0].classes.has('active'));assert(dark.options[0].classes.has('active'));
        }
        assert.deepEqual(page('dark', false).state(), {mode:'dark',effective:'dark'});
        assert.deepEqual(page('light', true).state(), {mode:'light',effective:'light'});
    });
    it('changes cookie, Bootstrap theme, icon and active menu immediately without reload', () => {
        const p = page(undefined, false);
        p.click('dark'); assert.deepEqual(p.state(), {mode:'dark',effective:'dark'});
        assert.equal(p.cookies.get('theme'), 'dark'); assert.equal(p.root.attrs.get('data-bs-theme'), 'dark');
        assert.deepEqual([...p.icon.classes], ['btn','bi','bi-moon-fill']);
        assert.deepEqual(p.options.map(o => o.classes.has('active')), [false,false,true]);
        assert.equal(p.options[2].attrs.get('aria-current'), 'true');
        p.click('light'); assert.deepEqual([...p.icon.classes], ['btn','bi','bi-sun-fill']);
        p.system(true); assert.equal(p.state().effective,'light');
        p.click('auto_theme'); assert.deepEqual(p.state(), {mode:'auto',effective:'dark'}); assert(!p.cookies.has('theme'));
        assert.deepEqual([...p.icon.classes], ['btn','bi','bi-display']);
        assert.equal(p.options[2].attrs.has('aria-current'),false); assert.equal(p.options[0].attrs.get('aria-current'),'true');
        assert.equal(p.reloads,0); assert.equal(p.mediaListeners.size,1);
    });
    it('notifies only real selected/effective changes, supports immediate delivery and unsubscribe', () => {
        const p = page(undefined, false), seen=[];
        const listener = state => seen.push(`${state.mode}:${state.effective}`);
        const stop = p.onThemeChanged(listener,true); p.onThemeChanged(listener,true);
        p.setTheme('auto'); p.system(false); p.setTheme('light'); p.system(true); p.setTheme('light');
        p.setTheme('auto'); p.system(false); p.setTheme('invalid');
        assert.deepEqual(seen,['auto:light','light:light','auto:dark','auto:light']);
        stop(); p.system(true); assert.equal(seen.length,4);
        assert.equal(p.state().effective,'dark'); assert.equal(p.reloads,0);
    });
    it('selects the actual server-rendered auto_theme option on both system themes', () => {
        const p=page('dark',false);p.click('auto_theme');
        assert.deepEqual(p.state(),{mode:'auto',effective:'light'});
        assert.equal(p.icon.classes.has('bi-display'),true);assert.equal(p.options[0].classes.has('active'),true);assert.equal(p.options[0].attrs.get('aria-current'),'true');
        p.system(true);assert.deepEqual(p.state(),{mode:'auto',effective:'dark'});assert.equal(p.options[0].classes.has('active'),true);
        p.click('light');p.click('auto_theme');assert.deepEqual(p.state(),{mode:'auto',effective:'dark'});
        assert.deepEqual(p.options.map(o=>o.classes.has('active')),[true,false,false]);assert.equal(p.reloads,0);
    });    it('keeps the three public globals usable after the same minifier used by production', () => {
        const result = require('uglify-js').minify(source, {module:false,compress:{drop_debugger:true}});
        assert.ifError(result.error);
        const p=page(undefined,false,result.code);
        assert.equal(typeof p.theme,'function'); assert.equal(typeof p.setTheme,'function'); assert.equal(typeof p.onThemeChanged,'function');
        assert.doesNotMatch(result.code,/\bthemeMedia\b|\bthemeListeners\b|\bcurrentTheme\b/);
        for(const script of [source,result.code]){const isolated=page(undefined,false,script);assert.equal(isolated.evaluate('typeof themeMedia'),'undefined');assert.equal(isolated.evaluate('typeof themeListeners'),'undefined');assert.equal(isolated.evaluate('typeof currentTheme'),'undefined');}
        p.click('dark'); assert.deepEqual(p.state(),{mode:'dark',effective:'dark'});
    });});
