const assert = require('node:assert/strict');
const express = require('express');
const http = require('supertest');
const { publicContactLinks, createCityLinksRouter } = require('../node_modules/.city-tests/server/city-links.js');

describe('Final café public links', () => {
    it('handles the real schema, relative docs and public email, and rejects unsafe destinations', () => {
        assert.deepEqual(publicContactLinks([
            {type:'MAIL',uri:'owner@maserplay.ru'},
            {type:'TELEGRAM',uri:'https://t.me/maserplaytg'},
            {type:'GITHUB',uri:'https://github.com/maserplay'},
            {type:'DOCS',uri:'/docs'},
            {type:'MAIL',uri:'mailto:owner@maserplay.ru?body=x'},
            {type:'GITHUB',uri:'https://evil.invalid/github'},
            {type:'DOCS',uri:'javascript:alert(1)'},
            {type:'DOCS',uri:'//evil.invalid/docs'},
            {type:'MAIL',uri:'owner@maserplay.ru'},
        ]),[
            {type:'MAIL',href:'mailto:owner@maserplay.ru'},
            {type:'TELEGRAM',href:'https://t.me/maserplaytg'},
            {type:'GITHUB',href:'https://github.com/maserplay'},
            {type:'DOCS',href:'https://maserplay.ru/docs'},
        ]);
    });

    it('fits all four contacts on one board and gives each a direct click target', async () => {
        const {layoutCafeCards,cafeBoardAction}=await import('../node_modules/.city-tests/content/3dPortfolio/final-contact-links.mjs');
        const {cards,pages}=layoutCafeCards(4,0);
        assert.equal(pages,1);
        assert.equal(cards.length,4);
        for(const [i,tile] of cards.entries()){
            const center=(tile.left+tile.right)/2;
            assert.deepEqual(cafeBoardAction(4,0,center,.5),{card:i});
            assert.equal(cafeBoardAction(4,0,center,.02),undefined);
        }
        assert.equal(cafeBoardAction(4,0,.02,.5),undefined);
        assert.deepEqual(cafeBoardAction(5,0,.95,.5),{turn:1});
        assert.deepEqual(cafeBoardAction(5,1,.05,.5),{turn:-1});
        assert.deepEqual(cafeBoardAction(5,1,.5,.5),{card:4});
    });

    it('paints the resolved links on the first frame and does not repaint on room arrival', async () => {
        const T = await import('three');
        const {loadCafeLinks,addFinalContactLinks} = await import('../node_modules/.city-tests/content/3dPortfolio/final-contact-links.mjs');
        const painted = [];
        const source = [
            {type:'GITHUB',href:'https://github.com/maserplay'},
            {type:'TELEGRAM',href:'https://t.me/maserplaytg'},
            {type:'MAIL',href:'mailto:owner@maserplay.ru'},
            {type:'DOCS',href:'https://maserplay.ru/docs'},
        ];
        const links = await loadCafeLinks(async (url, opts) => {
            assert.equal(url,'/api/city/links');
            assert.equal(opts.credentials,'omit');
            return Response.json([...source,{type:'VK',href:'javascript:alert(1)'}]);
        });
        assert.deepEqual(links,source);
        assert.deepEqual(await loadCafeLinks(async () => { throw new Error('offline'); }), []);
        const previous = global.document;
        const canvas = new EventTarget();
        const button = Object.assign(new EventTarget(),{remove(){}});
        const draw = {fillRect(){},strokeRect(){},fillText:text=>painted.push(text)};
        const room = new T.Group();
        const face = new T.Mesh();
        face.name = 'contact-board';
        face.userData = {web_role:'final-contact-links',surface_name:face.name};
        room.add(face);
        global.document = {
            querySelector: id => id === '#canvas' ? canvas : {dataset:{links:'Ссылки',unavailable:'Нет данных'}},
            createElement: tag => tag === 'canvas' ? {getContext:()=>draw} : button,
            body:{append(){}},
        };
        let arrive;
        const controller = {onRoomReady(_id,fn) { arrive=fn; return ()=>{}; }};
        try {
            for (const [rows, expected] of [[links,['GitHub','Telegram','Email','API documentation']],[[],['Нет данных']]]) {
                painted.length = 0;
                const cleanup = addFinalContactLinks(room,new T.PerspectiveCamera(),controller,rows);
                assert.deepEqual(painted,expected);
                assert.equal(button.hidden,true);
                arrive();
                assert.equal(button.hidden,false);
                assert.deepEqual(painted,expected);
                cleanup();
            }
        } finally {
            if (previous === undefined) delete global.document; else global.document = previous;
        }
    });

    it('serves the fixed public directory without passing user credentials upstream', async () => {
        const app=express().use('/api',createCityLinksRouter(async (url,opts)=>{
            assert.equal(url,'https://maserplay.ru/api/links.json');
            assert.equal(opts.headers,undefined);
            assert.equal(opts.redirect,'error');
            return Response.json([{type:'DOCS',uri:'/docs'}]);
        }));
        const response=await http(app).get('/api/city/links').set('Cookie','sid=test').expect(200);
        assert.deepEqual(response.body,[{type:'DOCS',href:'https://maserplay.ru/docs'}]);
    });
});
