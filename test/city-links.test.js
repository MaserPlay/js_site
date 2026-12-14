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
