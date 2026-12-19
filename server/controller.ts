import express from 'express';
import { siteSupport } from './middleware';
import { pagesRouter, errorHandler } from './pages';
import { apiRouter, sitemap } from './api';
import { getPublicAssetDirectory } from './content-registry';

/** Registration order: public files, sitemap, device check, dynamic routes, errors. */
export function registerRoutes(app: express.Express): void {
    app.use('/', express.static('static'));
    const serveContent = express.static('content');
    app.use('/content', async (req, res, next) => {
        const requestPath = req.path;
        let localPath: string;
        try { localPath = decodeURIComponent(requestPath); }
        catch { res.sendStatus(400); return; }
        // Reject ambiguous Windows path spellings before applying the same rule as static file serving.
        const parts = localPath.split('/').filter(Boolean);
        if (localPath.includes('\\') || parts.some(part => part.endsWith('.') || part !== part.trimEnd())) {
            res.sendStatus(404); return;
        }
        const directory = parts.length > 1 ? await getPublicAssetDirectory(parts[0]) : undefined;
        if (!directory || parts[1] === directory) return serveContent(req, res, next);
        if (parts[1].toLowerCase() !== directory.toLowerCase()) {
            res.sendStatus(404); return;
        }

        // Match the on-disk spelling on case-sensitive hosts.
        parts[1] = directory;
        const originalUrl = req.url;
        const trailingSlash = localPath.endsWith('/') ? '/' : '';
        req.url = '/' + parts.map(encodeURIComponent).join('/') + trailingSlash + originalUrl.slice(requestPath.length);
        serveContent(req, res, error => {
            req.url = originalUrl;
            next(error);
        });
    });
    app.get('/sitemap.xml', sitemap);
    app.use(siteSupport);
    app.use(pagesRouter);
    app.use('/api', apiRouter);
    app.use((req, res, next) => { errorHandler(null, req, res, next); });
    app.use(errorHandler);
}
