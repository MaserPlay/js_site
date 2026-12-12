import express from 'express';
import { siteSupport } from './middleware';
import { pagesRouter, errorHandler } from './pages';
import { apiRouter, sitemap } from './api';

/** Registration order: public files, sitemap, device check, dynamic routes, errors. */
export function registerRoutes(app: express.Express): void {
    app.use('/', express.static('static'));
    app.use('/content', express.static('content', {
        setHeaders(response, filename) {
            // Hash-addressed shared actor textures can be reused without revalidation.
            if (/[\\/]actor-motion-2026-12-12-compact[\\/]shared-images[\\/][a-f0-9]{64}\.png$/.test(filename)) {
                response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
        },
    }));
    app.get('/sitemap.xml', sitemap);
    app.use(siteSupport);
    app.use(pagesRouter);
    app.use('/api', apiRouter);
    app.use((req, res, next) => { errorHandler(null, req, res, next); });
    app.use(errorHandler);
}
