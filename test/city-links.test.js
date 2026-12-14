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
