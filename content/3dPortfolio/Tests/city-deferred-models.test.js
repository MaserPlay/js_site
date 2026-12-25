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
    it('reports real bytes for concurrent subscribers and no invented total for gzip', async () => {
        let writer;
        const first=[],second=[];
        const load=createDeferredCityModelLoader(async bytes=>bytes,0,async()=>new Response(new ReadableStream({start(c){writer=c;}}),{headers:{'content-length':'4'}}));
        const a=load('a',p=>first.push(p));
        await new Promise(r=>setImmediate(r));
        writer.enqueue(new Uint8Array([1,2]));
        await new Promise(r=>setImmediate(r));
        const b=load('a',p=>second.push(p));
        writer.enqueue(new Uint8Array([3,4]));writer.close();
        await Promise.all([a,b]);
        assert(first.some(p=>p.loaded===2&&p.total===4));
        assert.equal(second[0].loaded,2);
        assert.deepEqual(second.at(-1),{loaded:4,total:4,done:true});
        const gzip=[];
        const compressed=createDeferredCityModelLoader(async bytes=>bytes,0,async()=>new Response(new Uint8Array(8),{headers:{'content-length':'3','content-encoding':'gzip'}}));
        await compressed('b',p=>gzip.push(p));
        assert(gzip.some(p=>p.loaded===8&&p.total===undefined));
    });
});
