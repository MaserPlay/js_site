const express = require('express');
const request = require('supertest');
const assert = require('node:assert/strict');
const { registerRoutes } = require('../node_modules/.city-tests/server/controller.js');
const { getContentClass } = require('../node_modules/.city-tests/server/content-registry.js');
const { pagesRouter } = require('../node_modules/.city-tests/server/pages.js');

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

    it('revalidates mutable city assets by content, rather than build timestamps', async () => {
        const result = await request(app).get(city + '/Public/city.css').expect(200)
            .expect('Cache-Control', 'public, no-cache').expect('ETag', /^W\/"sha256-[a-f0-9]{64}"$/);
        await request(app).get(city + '/Public/city.css')
            .set('If-None-Match', result.headers.etag).expect(304);
        await request(app).get(city + '/Public/city.css?v=' + '0'.repeat(64))
            .expect(410).expect('Cache-Control', 'no-store');
        await request(app).get(city + '/Server/asset-versions.json').expect(404);
    });

    it('lets another Content subclass define asset and page cache policies', async () => {
        const content = await getContentClass('CsvReader');
        assert(content);
        const asset = '/content/CsvReader/index.ts';
        await request(app).get(asset).expect(200).expect('Cache-Control', 'public, max-age=0');
        const originalAssetPolicy = content.publicAssetCachePolicy;
        const originalPagePolicy = content.pageCacheControl;
        try {
            content.publicAssetCachePolicy = async (_req, path) => {
                assert.equal(path, 'index.ts');
                return { cacheControl: 'public, max-age=600' };
            };
            content.pageCacheControl = () => 'private, max-age=30';
            await request(app).get(asset).expect(200).expect('Cache-Control', 'public, max-age=600');
            // Exercise the actual page router without EJS/i18n configuration.
            const pages = express();
            pages.use((req, res, next) => {
                res.__ = value => value;
                res.render = () => res.send('page');
                next();
            });
            pages.use(pagesRouter);
            await request(pages).get('/content/CsvReader').expect(200).expect('Cache-Control', 'private, max-age=30');
            await request(pages).get(city).expect(200).expect('Cache-Control', 'private, no-cache');
        } finally {
            content.publicAssetCachePolicy = originalAssetPolicy;
            content.pageCacheControl = originalPagePolicy;
        }
    });
});
