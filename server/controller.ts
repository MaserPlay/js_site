import express from 'express';
import { siteSupport } from './middleware';
import { pagesRouter, errorHandler } from './pages';
import { apiRouter, sitemap } from './api';
import { getContentAssetAccess } from './content-registry';

/** Registration order: public files, sitemap, device check, dynamic routes, errors. */
export function registerRoutes(app: express.Express): void {
    // The city ships an exact, pinned copy and doesn't need a third-party CDN to reach Three.js.
    app.use('/vendor/three-0.186.1', express.static('static/vendor/three-0.186.1', { immutable: true, maxAge: '30d' }));
    app.use('/vendor/city-ui-v1', express.static('static/vendor/city-ui-v1', { immutable: true, maxAge: '30d' }));
    app.use('/', express.static('static'));
    const serveContent = express.static('content');
    const serveWithoutLastModified = express.static('content', { lastModified: false });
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
        if (parts.length < 2) return serveContent(req, res, next);
        const { content, directory } = await getContentAssetAccess(parts[0]);
        if (directory && parts[1].toLowerCase() !== directory.toLowerCase()) {
            res.sendStatus(404); return;
        }

        const relative = parts.slice(directory ? 2 : 1).join('/');
        const policy = relative && (req.method === 'GET' || req.method === 'HEAD')
            ? await content?.publicAssetCachePolicy(req, relative) : undefined;
        const serve = policy?.lastModified === false ? serveWithoutLastModified : serveContent;
        const oldCacheControl = res.getHeader('Cache-Control');
        const oldEtag = res.getHeader('ETag');
        if (policy?.cacheControl !== undefined) res.setHeader('Cache-Control', policy.cacheControl);
        if (policy?.etag !== undefined) res.setHeader('ETag', policy.etag);
        if(policy?.varyEncoding)res.vary('Accept-Encoding');
        if (policy?.status !== undefined) { res.sendStatus(policy.status); return; }

        const originalUrl = req.url;
        // Match the on-disk spelling on case-sensitive hosts.
        if (directory && parts[1] !== directory) {
            parts[1] = directory;
            const trailingSlash = localPath.endsWith('/') ? '/' : '';
            req.url = '/' + parts.map(encodeURIComponent).join('/') + trailingSlash + originalUrl.slice(requestPath.length);
        }
        const serveOriginal=()=>serve(req, res, error => {
            req.url = originalUrl;
            // A missing asset may fall through to a dynamic/error page. Do not give that page an asset policy.
            if (policy?.cacheControl !== undefined) {
                if (oldCacheControl === undefined) res.removeHeader('Cache-Control');
                else res.setHeader('Cache-Control', oldCacheControl);
            }
            if (policy?.etag !== undefined) {
                if (oldEtag === undefined) res.removeHeader('ETag');
                else res.setHeader('ETag', oldEtag);
            }
            next(error);
        });
        if(policy?.encoded){
            const oldEncoding=res.getHeader('Content-Encoding'),oldType=res.getHeader('Content-Type');
            res.vary('Accept-Encoding');
            res.setHeader('Content-Encoding',policy.encoded.encoding);
            res.setHeader('Content-Type',policy.encoded.contentType);
            // compression middleware sees the existing coding and never recompresses it.
            // sendFile provides the encoded length and original weak ETag, including HEAD/304.
            res.sendFile(policy.encoded.file,{dotfiles:"allow",acceptRanges:false,lastModified:false,cacheControl:false},error=>{
                if(!error)return;
                if(res.headersSent){next(error);return;}
                if(oldEncoding===undefined)res.removeHeader('Content-Encoding');else res.setHeader('Content-Encoding',oldEncoding);
                if(oldType===undefined)res.removeHeader('Content-Type');else res.setHeader('Content-Type',oldType);
                res.removeHeader('Content-Length');
                serveOriginal();
            });
        }else serveOriginal();
    });
    app.get('/sitemap.xml', sitemap);
    app.use(siteSupport);
    app.use(pagesRouter);
    app.use('/api', apiRouter);
    app.use((req, res, next) => { errorHandler(null, req, res, next); });
    app.use(errorHandler);
}
