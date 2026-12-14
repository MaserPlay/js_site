import { Router } from 'express';

const BANNERS_ORIGIN = 'https://maserplay.ru/api/banners';
const ART_BASE = 'https://maserplay.ru/upload/';
const ART_LIMIT = 2 * 1024 * 1024;
const validArtwork = /^[a-z0-9][a-z0-9_-]{0,80}\.(webp|png|jpe?g|avif)$/i;
const artType = /^image\/(webp|png|jpeg|avif)$/i;

export function createCityBannersRouter(request: typeof fetch = globalThis.fetch): Router {
    const router = Router();
    router.get('/city/banners', async (req, res) => {
        const rawLang = typeof req.query.lang === 'string' ? req.query.lang : 'ru';
        const lang = /^en(?:-[a-zA-Z0-9]+)*$/i.test(rawLang) && rawLang.length <= 35 ? 'en' : 'ru';
        try {
            const response = await request(BANNERS_ORIGIN, {
                headers: { 'Accept-Language': lang },
                redirect: 'error',
                signal: AbortSignal.timeout(5000),
            });
            if (!response.ok) { res.sendStatus(502); return; }
            const banners: unknown = await response.json();
            if (!Array.isArray(banners)) { res.sendStatus(502); return; }
            res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
            res.json(banners.slice(0,40));
        } catch {
            res.sendStatus(502);
        }
    });
    // Images use our origin even when the browser cannot reach the upload host directly.
    // This is a fixed public image path, not a forwarder for arbitrary URLs.
    router.get('/city/banner-art/:name', async (req, res) => {
        const name = req.params.name;
        if (!validArtwork.test(name)) { res.sendStatus(404); return; }
        try {
            const response = await request(ART_BASE + encodeURIComponent(name), {
                redirect: 'error', signal: AbortSignal.timeout(6000),
            });
            const type = response.headers.get('Content-Type')?.split(';',1)[0]?.trim() ?? '';
            if (!response.ok || !response.body || !artType.test(type)) { res.sendStatus(404); return; }
            if (Number(response.headers.get('Content-Length')) > ART_LIMIT) { res.sendStatus(413); return; }
            const reader = response.body.getReader(), chunks: Buffer[] = [];
            let length = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                length += value.byteLength;
                if (length > ART_LIMIT) { void reader.cancel(); res.sendStatus(413); return; }
                chunks.push(Buffer.from(value));
            }
            res.set({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'public, max-age=3600' });
            res.send(Buffer.concat(chunks,length));
        } catch { res.sendStatus(502); }
    });
    return router;
}
