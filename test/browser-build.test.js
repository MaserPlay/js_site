// Browser build regression test developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

describe('Browser build', () => {
    it('minifies the client graph and does not touch ordinary imports or server scripts', function () {
        this.timeout(15000);
        const temp = fs.realpathSync(os.tmpdir());
        const fixture = fs.mkdtempSync(path.join(temp, 'js-site-build-test-'));
        const make = (name, value) => {
            const file = path.join(fixture, name);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, value);
        };
        try {
            make('build/stale.txt', 'stale generated output');
            make('tsconfig.json', '{"compilerOptions":{"outDir":"build","types":[]},"files":["server.ts"]}');
            make('server.ts', 'export const start = true;');
            make('static/index.js', 'globalThis.siteStarted = true;');
            make('content/demo/index.mjs', [
                'export { value } from "./nested/lib.mjs";',
                'export const load = () => import("./nested/lazy.mjs");',
                'export const packageLoad = () => import("https://example.com/external.mjs");',
            ].join('\n'));
            make('content/demo/nested/lib.mjs', 'export const value = 42;');
            make('content/demo/nested/lazy.mjs', 'export const value = 43;');
            make('content/demo/server.js', 'module.exports = {};');
            make('content/demo/scripts/tool.mjs', 'export const utility = true;');
            make('content/city/Public/index.mjs', 'export { value } from "./nested/lib.mjs";');
            make('content/city/Public/nested/lib.mjs', 'export const value = 44;');
            make('content/city/Server/router.js', 'module.exports = {};');
            make('content/city/Server/asset-versions.config.json', JSON.stringify({
                publicDirectory: 'Public', include: ['exports'], extensions: ['glb'],
            }));
            make('content/city/Public/exports/fake.glb', 'fake binary data');
            for (const folder of ['Tests', 'Tools', 'Документы']) {
                make(`content/city/${folder}/index.mjs`, 'export const internal = true;');
                make(`content/city/${folder}/nested/example.json`, '{}');
            }

            const repo = path.resolve(__dirname, '..');
            const build = path.join(repo, 'node_modules/.city-tests/build.js');
            execFileSync(process.execPath, [build], {
                cwd: fixture,
                env: {
                    ...process.env,
                    PATH: path.join(repo, 'node_modules', '.bin') + path.delimiter + process.env.PATH,
                },
                encoding: 'utf8',
                timeout: 12000,
            });
            const read = name => fs.readFileSync(path.join(fixture, 'build', name), 'utf8');
            const exists = name => fs.existsSync(path.join(fixture, 'build', name));
            const ordinary = read('content/demo/index.mjs');
            const minified = read('content/demo/index.min.mjs');

            assert.match(ordinary, /\.\/nested\/lib\.mjs/);
            assert.match(ordinary, /\.\/nested\/lazy\.mjs/);
            assert.match(minified, /\.\/nested\/lib\.min\.mjs/);
            assert.match(minified, /\.\/nested\/lazy\.min\.mjs/);
            assert.match(minified, /https:\/\/example\.com\/external\.mjs/);
            assert(exists('content/demo/nested/lib.min.mjs'));
            assert(exists('content/demo/nested/lazy.min.mjs'));
            assert(exists('static/index.min.js'));
            assert(exists('server.js'));
            assert(!exists('stale.txt'));
            assert(!exists('server.min.js'));
            assert(!exists('content/demo/server.min.js'));
            assert(!exists('content/demo/scripts/tool.min.mjs'));

            assert.match(read('content/city/Public/index.mjs'), /\.\/nested\/lib\.mjs/);
            assert.match(read('content/city/Public/index.min.mjs'), /\.\/nested\/lib\.min\.mjs/);
            assert(exists('content/city/Public/nested/lib.min.mjs'));
            assert(exists('content/city/Server/router.js'));
            assert(!exists('content/city/Server/router.min.js'));
            const versions = JSON.parse(read('content/city/Server/asset-versions.json'));
            assert.equal(versions['exports/fake.glb'], createHash('sha256').update('fake binary data').digest('hex'));
            for (const folder of ['Tests', 'Tools', 'Документы']) {
                assert(!exists(`content/city/${folder}`), folder + ' leaked into the build');
            }
        } finally {
            const resolved = fs.realpathSync(fixture);
            assert.equal(path.dirname(resolved), temp);
            assert(path.basename(resolved).startsWith('js-site-build-test-'));
            fs.rmSync(resolved, { recursive: true, force: true });
        }
    });
});
