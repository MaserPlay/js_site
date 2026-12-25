const assert = require('node:assert/strict');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';

describe('City project data preloading', () => {
    it('reuses requests and decoded resources, retries failure, and keeps last good value if refresh fails', async () => {
        const { CityResourceCache } = await import(area + 'city-resource-cache.mjs');
        const cache = new CityResourceCache(2);
        let release, calls = 0;
        const load = () => { calls++; return new Promise(resolve => { release = resolve; }); };
        const first = cache.get('photos',load);
        assert.equal(cache.get('photos',load),first);
        await Promise.resolve();
        release('cover');
        assert.equal(await first,'cover');
        assert.equal(cache.peek('photos'),'cover');
        assert.equal(await cache.get('photos',load),'cover');
        assert.equal(calls,1);
        const fail = async () => { throw Error('offline'); };
        await assert.rejects(cache.get('photos',fail,true));
        assert.equal(await cache.get('photos',load),'cover');
        await assert.rejects(cache.get('reviews',fail));
        assert.equal(await cache.get('reviews',async()=> 'new review'),'new review');
        assert.equal(await cache.get('reviews',async()=> 'posted review',true),'posted review');
        await cache.get('photos',load);
        await cache.get('other photo',async()=> 'another cover');
        assert.equal(cache.peek('reviews'),undefined);
        assert.equal(cache.peek('photos'),'cover');
    });

    it('shares the startup catalogue, reviews and café links with first and later room visits', async () => {
        const { loadCityProjectCatalog, warmProjectExhibits, prepareProjectExhibitData, beginProjectExhibitData } = await import(area + 'project-exhibits.mjs');
        const { parcelOrderFromCatalog } = await import(area + 'project-parcel-sort.mjs');
        const { prepareCafeLinks } = await import(area + 'final-contact-links.mjs');
        const previous = { fetch:global.fetch, document:global.document };
        const requests=[];
        global.document={documentElement:{lang:'ru'}};
        global.fetch=async (input,opts)=>{
            const url=String(input);
            requests.push(url);
            if(url.startsWith('https://maserplay.ru/api/projects.json?')) {
                assert.match(url,/sort_by=created&sort_by_descend=true$/);
                assert.equal(opts.credentials,'omit');
                return Response.json([{technical_name:'QuickVox',name:'QuickVox',description:'Project info',
                    media:[{image:'/uploads/qv.webp'}]}]);
            }
            if(url==='https://maserplay.ru/api/links.json') return Response.json([{type:'DOCS',uri:'/docs'}]);
            assert.equal(url,'https://maserplay.ru/api/comment/list');
            assert.equal(opts.credentials,'omit');
            assert.deepEqual(JSON.parse(opts.body),{page:'QuickVox'});
            return Response.json([{userNickName:'Visitor',body:'Public review',createdAt:''}]);
        };
        try {
            const catalog=loadCityProjectCatalog();
            const cafe=prepareCafeLinks();
            warmProjectExhibits(['QuickVox'],false);
            // Entry does not wait for the slow public requests; the same promises supply panels later.
            const entering=beginProjectExhibitData('QuickVox');
            assert.deepEqual(entering.photos, []);
            assert.equal(entering.reviews, undefined);
            assert.ok(entering.pendingCatalog instanceof Promise);
            assert.ok(entering.pendingReviews instanceof Promise);
            const first=await prepareProjectExhibitData('QuickVox');
            assert.deepEqual(await entering.pendingCatalog, {photos:first.photos, info:first.info});
            assert.deepEqual(await entering.pendingReviews, first.reviews);
            const second=await prepareProjectExhibitData('quickvox');
            assert.deepEqual(first,second);
            assert.equal(first.info.description,'Project info');
            assert.deepEqual(first.photos,['https://maserplay.ru/uploads/qv.webp']);
            assert.equal(first.reviews.reviews[0].body,'Public review');
            assert.deepEqual(parcelOrderFromCatalog(await catalog),['quickvox']);
            assert.deepEqual(await prepareCafeLinks(),await cafe);
            const revisiting=beginProjectExhibitData('QuickVox');
            assert.equal(revisiting.pendingCatalog,undefined);
            assert.equal(revisiting.pendingReviews,undefined);
            assert.deepEqual(revisiting.photos,first.photos);
            assert.deepEqual(revisiting.reviews,first.reviews);
            assert.equal(requests.length,3);
        } finally {
            global.fetch=previous.fetch;
            if(previous.document===undefined) delete global.document; else global.document=previous.document;
        }
    });
});
