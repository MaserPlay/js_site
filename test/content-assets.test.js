const express = require('express');
const request = require('supertest');
const { registerRoutes } = require('../node_modules/.city-tests/server/controller.js');

describe('Public project assets', () => {
    const app = express();
    registerRoutes(app);
    const city = '/content/3dPortfolio';

    it('serves the same CSS for any spelling of the Public directory', async () => {
        const getCss = folder => request(app).get(city + '/' + folder + '/city.css?v=1')
            .expect(200).expect('Content-Type', /text\/css/);
        const canonical = await getCss('Public');
        for (const folder of ['public', 'PUBLIC', 'pUbLiC']) {
            await getCss(folder).expect(canonical.text);
        }
    });

    it('does not expose project server files or the view', async () => {
        await request(app).get(city + '/Server/server.ts').expect(404);
        await request(app).get(city + '/sErVeR/server.ts').expect(404);
        await request(app).get(city + '/index.ejs').expect(404);
    });
});
