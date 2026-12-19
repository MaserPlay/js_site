const assert = require('node:assert/strict');

describe('City project reviews from the public API', () => {
    let client;
    before(async () => { client = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-exhibits.mjs'); });

    it('reads the public API directly without credentials and maps only display text', async () => {
        const result = await client.fetchPublicReviews('EscapeFromLava', async (url, opts) => {
            assert.equal(url, 'https://maserplay.ru/api/comment/list');
            assert.equal(opts.method, 'POST');
            assert.equal(opts.credentials, 'omit');
            assert.equal(opts.redirect, 'error');
            assert.deepEqual(JSON.parse(opts.body), {page:'EscapeFromLava'});
            return Response.json([
                {userNickName:'First',body:'<p>First line</p><p>Second &amp; final</p>',createdAt:'2026-12-01',email:'private@example.test'},
                {userNickName:'<b>Second</b>',body:'<script>skip me</script>&lt;text&gt;<br>emoji &#x1F680;',createdAt:'2026-12-12',token:'not public'},
                {userNickName:'Blank',body:'<p> </p>'},
            ]);
        });
        assert.deepEqual(result, {writeUrl:'https://maserplay.ru/Project/EscapeFromLava#addCommentForm', reviews:[
            {name:'Second',body:'<text>\nemoji \u{1F680}',created:'2026-12-12T00:00:00.000Z'},
            {name:'First',body:'First line\nSecond & final',created:'2026-12-01T00:00:00.000Z'},
        ]});
    });
    it('uses the canonical project and preserves the official form handoff', async () => {
        for(const id of ['Appai','ArcadeGames','EscapeFromLava','FenesyyySupport','FlaskSite','quickvox','Chtgptforpers']) {
            const result = await client.fetchPublicReviews(id, async (_url, opts) => {
                assert.deepEqual(JSON.parse(opts.body), {page:id});
                return Response.json([]);
            });
            assert.deepEqual(result, {reviews:[],writeUrl:'https://maserplay.ru/Project/'+id+'#addCommentForm'});
        }
    });
    it('bounds anonymous response bytes, record count and display text', async () => {
        const list = Array.from({length: 100},()=>({body:'x'.repeat(3200),userNickName:'y'.repeat(110)}));
        const result = await client.fetchPublicReviews('quickvox',async () => Response.json(list));
        assert.equal(result.reviews.length, 80);
        assert.equal(result.reviews[0].body.length, 3000);
        assert.equal(result.reviews[0].name.length, 100);
        for (const response of [new Response('[]',{headers:{'content-length':'9999999'}}),new Response('x'.repeat(600000)),new Response('',{status:503})]) {
            await assert.rejects(client.fetchPublicReviews('quickvox',async () => response));
        }
    });
});
