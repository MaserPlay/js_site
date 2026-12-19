import express from 'express';
import { siteSupport } from './middleware';
import { pagesRouter, errorHandler } from './pages';
import { apiRouter, sitemap } from './api';
import { getPublicAssetDirectory } from './content-registry';

/** Registration order: public files, sitemap, device check, dynamic routes, errors. */
export function registerRoutes(app: express.Express): void {
    app.use('/', express.static('static'));
    app.use('/content', async (req, res, next) => {
        let localPath: string;
        try { localPath = decodeURIComponent(req.path); }
        catch { res.sendStatus(400); return; }
        // Reject ambiguous Windows path spellings before applying the same rule as static file serving.
        const parts = localPath.split('/').filter(Boolean);
        if (localPath.includes('\\') || parts.some(part => part.endsWith('.') || part !== part.trimEnd())) {
            res.sendStatus(404); return;
        }
        try {
            const directory = parts.length > 1 ? await getPublicAssetDirectory(parts[0]) : undefined;
            if (directory && parts[1] !== directory) { res.sendStatus(404); return; }
        } catch (error) { next(error); return; }
        next();
    }, express.static('content'));
    app.get('/sitemap.xml', sitemap);
    app.use(siteSupport);
    app.use(pagesRouter);
    app.use('/api', apiRouter);
    app.use((req, res, next) => { errorHandler(null, req, res, next); });
    app.use(errorHandler);
}
