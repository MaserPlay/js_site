const assert = require('node:assert/strict');

describe('City deferred interior byte cache', () => {
    let createDeferredCityModelLoader;
    before(async () => {
        ({ createDeferredCityModelLoader } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-deferred-models.mjs'));
    });

    it('shares in-flight downloads, reuses bytes but parses fresh scenes, and evicts least-recently-used buffers', async () => {
        const requests = [];
        const load = createDeferredCityModelLoader(async bytes => ({bytes}), 6, async url => {
            requests.push(url);
            return new Response(new Uint8Array([1,2,3]));
        });
        const [a,b] = await Promise.all([load('a'),load('a')]);
        assert.notEqual(a,b);
        assert.equal(a.bytes,b.bytes);
        await load('b');
        await load('a');
        await load('c');
        await load('a');
        await load('b');
        assert.deepEqual(requests,['a','b','c','b']);
    });

    it('retries failed downloads and invalid GLBs, and does not retain oversized buffers', async () => {
        let requests = 0;
        let parses = 0;
        const load = createDeferredCityModelLoader(async bytes => {
            parses++;
            if (parses === 1) throw Error('invalid GLB');
            return bytes;
        }, 4, async url => {
            requests++;
            if (requests === 1) return new Response(null,{status:503});
            return new Response(new Uint8Array(url==='large' ? 5 : 4));
        });
        await assert.rejects(load('a'), /HTTP 503/);
        await assert.rejects(load('a'), /invalid GLB/);
        await load('a');
        await load('a');
        assert.equal(requests, 3);
        await load('large');
        await load('large');
        assert.equal(requests, 5);
    });
});
