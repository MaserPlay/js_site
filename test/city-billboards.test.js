const assert = require('node:assert/strict');
const fs = require('node:fs');
const express = require('express');
const http = require('supertest');
const { createCityBannersRouter } = require('../node_modules/.city-tests/server/city-banners.js');

const cards = [
    { type:'YouTube', order:8, title:'Watch', description:'<p>New videos.</p>',
        button:'Open', linkUrl:'https://youtube.com/@maserplaych',
        image:'http://maserplay.ru/upload/cover.webp', backgroundImage:'https://other.invalid/image.jpg' },
    { type:'Announcement', order:1, title:'Welcome', linkUrl:'/Project/maserplay_ru' },
    { type:'Announcement', order:5, title:'Unsafe URL', linkUrl:'javascript:alert(1)' },
];

describe('City billboards', () => {
    let banner;
    before(async () => { banner = await import('../node_modules/.city-tests/content/3dPortfolio/city-billboards.mjs'); });

    it('distributes all cards without duplicates, rotating only after capacity', () => {
        for(let count=0;count<=12;count++){
            const cards=Array.from({length:count}, (_,i)=>i);
            const decks=banner.distributeBillboards(cards);
            assert.equal(decks.length,Math.min(count,banner.billboardSites.length));
            assert.deepEqual(decks.flat().sort((a,b)=>a-b),cards);
            assert.ok(decks.every((deck,i)=>deck[0]===i));
            assert.ok(decks.every(deck=>deck.length<=Math.ceil(count/banner.billboardSites.length)));
        }
    });

    it('reuses ordered catalog content and allows only safe links and official artwork', () => {
        const feed = banner.cityBannerFeed([...cards, { title:'    ' }, null]);
        assert.deepEqual(feed.map(card => card.title),['Welcome','Unsafe URL','Watch']);
        assert.equal(feed[0].link,'https://maserplay.ru/Project/maserplay_ru');
        assert.equal(feed[1].link,undefined);
        assert.equal(feed[2].description,'New videos.');
        assert.equal(feed[2].image,'/api/city/banner-art/cover.webp');
        assert.equal(feed[2].background,undefined);
        assert.deepEqual(banner.cityBannerFeed(null),[]);
    });

    it('frames both faces front-on and uses a dialog on narrow screens', async () => {
        const { frameBillboard } = await import('../node_modules/.city-tests/content/3dPortfolio/city-billboard-view.mjs');
        const { Vector3, PerspectiveCamera } = await import('three');
        for (const sign of [-1, 1]) for (const aspect of [1, 16 / 9, 2.4]) {
            const normal = new Vector3(.65, 0, .76).normalize().multiplyScalar(sign);
            const center = new Vector3(9.5, 3.5, -62);
            const { width, height } = banner.billboardPanel;
            const panel = {center, normal, width, height};
            const { position, fov } = frameBillboard(panel, aspect);
            const offset = position.clone().sub(center);
            assert.ok(offset.y > 0 && offset.normalize().dot(normal) > .85);
            const camera = new PerspectiveCamera(fov, aspect, .1, 100);
            camera.position.copy(position);
            camera.lookAt(center);
            camera.updateMatrixWorld();
            const horizontal = new Vector3(normal.z, 0, -normal.x);
            for (const x of [-1, 1]) for (const y of [-1, 1]) {
                const corner = center.clone().addScaledVector(horizontal, width * x / 2);
                corner.y += height * y / 2;
                corner.project(camera);
                assert.ok(Math.abs(corner.x) <= .78001 && Math.abs(corner.y) <= .64001);
            }
            assert.equal(frameBillboard(panel, 9 / 16), undefined);
        }
    });

    it('keeps the larger panel proportional to its artwork', () => {
        const { width, height } = banner.billboardPanel;
        assert.equal(width, 6.8);
        assert.ok(Math.abs(width / height - 672 / 402) < 1e-10);
    });

    it('fits a longer illustrated announcement above the action without shrinking the type', () => {
        const context = { measureText: text => ({width:text.length * 11.6}) };
        const card = { title:'Привет!', button:'Подробнее', link:'https://maserplay.ru/',
            description:'Рад видеть тебя на моём сайте! Здесь я рассказываю о своих играх, движке и других проектах. Заходи посмотреть, чем я занят и как всё устроено. Если что-то заинтересовало, дай знать в отзывах, мне будет приятно. Хорошего дня!' };
        const layout = banner.billboardCopyLayout(context, card, true);
        assert.ok(layout.body.length > 4);
        assert.equal(layout.body.join(' '), card.description);
        assert.ok(layout.start + (layout.body.length-1)*layout.step < layout.actionTop - 12);
    });

    it('keeps the posts and panel edges separated from both roads and marked walking paths', () => {
        const file='content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/road-network.json';
        const edges=JSON.parse(fs.readFileSync(file,'utf8')).edges;
        function dist(x,z,a,b){
            const dx=b[0]-a[0],dz=b[2]-a[2];
            const ratio=((x-a[0])*dx+(z-a[2])*dz)/(dx*dx+dz*dz||1);
            const t=Math.max(0,Math.min(1,ratio));
            return Math.hypot(x-a[0]-t*dx,z-a[2]-t*dz);
        }
        for(const site of banner.billboardSites){
            const [x,,z]=site.at;
            const halfWidth = banner.billboardFrameWidth / 2;
            for(let sample = 0; sample <= 32; sample++){
                const shift = halfWidth * (sample / 16 - 1);
                const a=x+Math.cos(site.yaw)*shift,b=z-Math.sin(site.yaw)*shift;
                for (const thickness of [-.069, 0, .069]) for(const edge of edges) {
                    const half=(edge.widthMetres||0)*.5;
                    const clearance=edge.mode==='vehicle'?Math.max(1.45,half):Math.max(.7,half);
                    for(let i=1;i<edge.points.length;i++)
                        assert.ok(dist(a+Math.sin(site.yaw)*thickness,b+Math.cos(site.yaw)*thickness,
                            edge.points[i-1],edge.points[i])>clearance+.2,
                            site.id+' interferes with '+edge.id);
                }
            }
        }
    });

    it('loads the official public catalog through our origin with explicit language and caching', async () => {
        const calls=[];
        const app=express().use('/api',createCityBannersRouter(async (url,options)=>{
            calls.push([url,options.headers['Accept-Language'],options.redirect]);
            return Response.json(cards);
        }));
        const response=await http(app).get('/api/city/banners?lang=en-US').expect(200);
        assert.match(response.headers['cache-control'],/max-age=60/);
        assert.equal(response.body[0].title,'Watch');
        await http(app).get('/api/city/banners?lang=ru-RU').expect(200);
        assert.deepEqual(calls,[
            ['https://maserplay.ru/api/banners','en','error'],
            ['https://maserplay.ru/api/banners','ru','error'],
        ]);
    });

    it('serves only bounded images from the fixed upload host', async () => {
        const calls=[];
        const app=express().use(createCityBannersRouter(async (url, opts) => {
            calls.push([url,opts.redirect]);
            if (url.endsWith('large.webp')) return new Response('body', {headers:{'Content-Type':'image/webp','Content-Length':'9500000'}});
            if (url.endsWith('fake.png')) return new Response('bad', {headers:{'Content-Type':'text/html'}});
            return new Response('image', {headers:{'Content-Type':'image/webp'}});
        }));
        await http(app).get('/city/banner-art/cover.webp').expect('Content-Type',/image\/webp/).expect(200);
        await http(app).get('/city/banner-art/large.webp').expect(413);
        await http(app).get('/city/banner-art/fake.png').expect(404);
        await http(app).get('/city/banner-art/example.svg').expect(404);
        assert.deepEqual(calls.map(x=>x[0]),['cover.webp','large.webp','fake.png'].map(x=>'https://maserplay.ru/upload/'+x));
        assert.ok(calls.every(x=>x[1]==='error'));
    });

    it('does not present malformed or failed upstream data as active announcements', async () => {
        for(const response of [new Response('',{status:500}),Response.json({error:'not an array'})]){
            const app=express().use(createCityBannersRouter(async ()=>response));
            await http(app).get('/city/banners').expect(502);
        }
    });
});
