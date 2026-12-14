import { Router } from 'express';

const base = 'https://maserplay.ru';
export function publicContactLinks(data: unknown): { type: string; href: string }[] {
    if (!Array.isArray(data)) return [];
    const items: { type: string; href: string }[] = [];
    const seen = new Set<string>();
    for (const row of data.slice(0,40)) {
        const { type, uri } = row ?? {};
        if (typeof type !== 'string' || !/^[A-Z][A-Z_]{1,39}$/.test(type) || typeof uri !== 'string' || uri.length > 512) continue;
        let href: string;
        if (type === 'MAIL') {
            const address = uri.replace(/^mailto:/i,'');
            if (!/^[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(address)) continue;
            href = 'mailto:' + address;
        } else {
            let url: URL;
            try { url = new URL(uri, base); } catch { continue; }
            if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
            if ((type === 'GITHUB' && url.hostname !== 'github.com') ||
                (type === 'TELEGRAM' && url.hostname !== 't.me') ||
                (type === 'DOCS' && url.origin !== base)) continue;
            href = url.href;
        }
        if (!seen.has(href)) items.push({type,href});
        seen.add(href);
    }
    return items;
}

export function createCityLinksRouter(request: typeof fetch = globalThis.fetch): Router {
    const router = Router();
    router.get('/city/links', async (_req, res) => {
        try {
            const response = await request(base+'/api/links.json', {
                signal: AbortSignal.timeout(6000), redirect:'error',
            });
            if (!response.ok) { res.sendStatus(502); return; }
            const result: unknown = await response.json();
            if (!Array.isArray(result)) { res.sendStatus(502); return; }
            res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
            res.json(publicContactLinks(result));
        } catch { res.sendStatus(502); }
    });
    return router;
}
