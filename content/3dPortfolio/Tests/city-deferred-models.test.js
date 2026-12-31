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
    it('aborts a cancelled sole subscriber, but retains a shared transfer and retries an aborted URL',async()=>{
        const tick=()=>new Promise(resolve=>setImmediate(resolve));
        const requests=[];
        const load=createDeferredCityModelLoader(async bytes=>bytes,10,async(url,{signal})=>new Promise((resolve,reject)=>{
            requests.push({url,signal,resolve});signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        }));
        const a=new AbortController(),b=new AbortController();
        const first=load('shared',undefined,a.signal),second=load('shared',undefined,b.signal);
        const cancelled=assert.rejects(first,error=>error.name==='AbortError');
        await tick();assert.equal(requests.length,1);a.abort();await cancelled;
        assert.equal(requests[0].signal.aborted,false);requests[0].resolve(new Response(new Uint8Array([1,2])));
        await second;assert.equal(requests.length,1);
        const c=new AbortController(),third=load('next',undefined,c.signal),stop=assert.rejects(third,error=>error.name==='AbortError');
        await tick();c.abort();await stop;await tick();assert.equal(requests[1].signal.aborted,true);
        const retry=load('next');await tick();assert.equal(requests.length,3);
        requests[2].resolve(new Response(new Uint8Array([3])));await retry;
    });

    it('warms compressed bytes only and promotes an in-flight warm without a duplicate fetch or parse',async()=>{
        let requests=0,parses=0,complete;
        const load=createDeferredCityModelLoader(async bytes=>{parses++;return bytes;},10,async()=>{requests++;return new Promise(r=>complete=r);});
        const warm=load.prefetch('room');await new Promise(r=>setImmediate(r));
        const foreground=load('room');assert.equal(requests,1);assert.equal(parses,0);
        complete(new Response(new Uint8Array([1,2,3])));await warm;await foreground;
        assert.equal(requests,1);assert.equal(parses,1);await load('room');assert.equal(requests,1);assert.equal(parses,2);
    });
});
