const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const { createCityReviewsRouter } = require('../node_modules/.city-tests/server/city-reviews.js');

function appWith(fetch) {
    const app = express();
    app.use('/api', createCityReviewsRouter(fetch));
    return app;
}
const url = '/api/city/reviews/EscapeFromLava';
const writeUrl = 'https://maserplay.ru/Project/EscapeFromLava#addCommentForm';
const json = (value) => new Response(JSON.stringify(value), {headers:{'content-type':'application/json'}});

describe('City project reviews', () => {
    it('sends only the known project to upstream and returns newest public text without private fields', async () => {
        const app = appWith(async (upstream, opt) => {
            assert.equal(upstream, 'https://maserplay.ru/api/comment/list');
            assert.equal(opt.method, 'POST');
            assert.equal(opt.redirect, 'error');
            assert(!Object.keys(opt.headers).some(key => /cookie|authorization/i.test(key)));
            assert.deepEqual(JSON.parse(opt.body), {page:'EscapeFromLava'});
            return json([
                {userNickName:'First',body:'<p>First line</p><p>Second &amp; final</p>',createdAt:'2026-12-01',userEmail:'private@example.test'},
                {userNickName:'<b>Second</b>',body:'<script>skip me</script>&lt;text&gt;<br>emoji &#x1F680;',createdAt:'2026-12-12',email:'another@example.test',token:'not public'},
                {userNickName:'Blank',body:'<p> </p>'},
            ]);
        });
        const response = await request(app).get('/api/city/reviews/escapefromlava').set('Cookie','session=secret')
            .set('Authorization','Bearer demo').expect(200).expect('Cache-Control','no-store');
        assert.deepEqual(response.body, {writeUrl, reviews:[
            {name:'Second',body:'<text>\nemoji \u{1F680}',created:'2026-12-12T00:00:00.000Z'},
            {name:'First',body:'First line\nSecond & final',created:'2026-12-01T00:00:00.000Z'},
        ]});
    });
    it('uses the exact official form and upstream id in all seven project buildings', async () => {
        const ids = ['Appai', 'ArcadeGames', 'EscapeFromLava', 'FenesyyySupport', 'FlaskSite', 'quickvox', 'Chtgptforpers'];
        for (const id of ids) {
            let calls = 0;
            const app = appWith(async (_url, options) => {
                calls++;
                assert.deepEqual(JSON.parse(options.body), {page:id});
                return json([]);
            });
            const result = await request(app).get('/api/city/reviews/' + id.toLowerCase()).expect(200);
            assert.deepEqual(result.body, {reviews:[], writeUrl:'https://maserplay.ru/Project/'+id+'#addCommentForm'});
            assert.equal(calls, 1);
        }
        const monument = appWith(async () => assert.fail('FinalContact is not a reviewable project'));
        await request(monument).get('/api/city/reviews/FinalContact').expect(404);
    });
    it('never sends unknown identifiers or writes comments through the city server', async () => {
        const app = appWith(async()=>assert.fail('unexpected upstream request'));
        await request(app).get('/api/city/reviews/https%3A%2F%2Fexample.test').expect(404);
        await request(app).get('/api/city/reviews/constructor').expect(404);
        await request(app).post(url).send({body:'never publish'}).expect(404);
    });
    it('bounds response size, accepted records and display text', async () => {
        const list = Array.from({length: 100},()=>({body:'x'.repeat(3200),userNickName:'y'.repeat(110)}));
        const app = appWith(async()=>json(list));
        const response = await request(app).get(url).expect(200);
        assert.equal(response.body.reviews.length, 80);
        assert.equal(response.body.reviews[0].body.length, 3000);
        assert.equal(response.body.reviews[0].name.length, 100);
        for (const oversized of [
            () => new Response('[]', {headers:{'content-length':'9999999'}}),
            () => new Response('x'.repeat(600000)),
        ]) await request(appWith(async()=>oversized())).get(url).expect(502);
    });
    it('retains the official form handoff if upstream is unavailable', async () => {
        const app=appWith(async()=>new Response('unavailable',{status:503}));
        const response=await request(app).get(url).expect(502);
        assert.deepEqual(response.body,{error:'reviews_unavailable',writeUrl});
    });
});
