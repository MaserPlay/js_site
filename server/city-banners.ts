import { Router } from 'express';

const BANNERS_ORIGIN = 'https://maserplay.ru/api/banners';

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
    return router;
}
