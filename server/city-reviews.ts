// Public comment reader for the 3D city. Never relay cookies or private upstream fields.
import { Router } from 'express';

const base = 'https://maserplay.ru';
const cityProjects = new Map([
    'Appai', 'ArcadeGames', 'EscapeFromLava', 'FenesyyySupport', 'FlaskSite', 'quickvox', 'Chtgptforpers',
].map(id => [id.toLowerCase(), id]));
const maxInput = 512 * 1024;
const entities: Record<string, string> = Object.assign(Object.create(null), {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014',
});

function publicText(value: unknown, limit: number): string {
    if (typeof value !== 'string') return '';
    // Legacy formatted comments become plain display text, still for textContent only.
    return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<br\b[^>]*>|<\/(?:p|div|li)\s*>/gi, '\n')
        .replace(/<!--[\s\S]*?-->|<\/?[a-z][^<>]*>/gi, '')
        .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, entity: string) => {
            if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? whole;
            const hex = entity[1].toLowerCase() === 'x';
            const cp = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
            return cp > 0 && cp <= 0x10ffff && !(0xd800 <= cp && cp <= 0xdfff)
                ? String.fromCodePoint(cp) : '';
        })
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim().slice(0, limit);
}

async function boundedJSON(response: Awaited<ReturnType<typeof fetch>>): Promise<unknown> {
    if (!response.ok || !response.body) throw new Error('Review list unavailable');
    if (Number(response.headers.get('content-length')) > maxInput) {
        void response.body.cancel().catch(() => undefined);
        throw new Error('Review list too large');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let count = 0, text = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) return JSON.parse(text + decoder.decode());
            count += value.byteLength;
            if (count > maxInput) throw new Error('Review list too large');
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        void reader.cancel().catch(() => undefined);
        reader.releaseLock();
    }
}

export function createCityReviewsRouter(request: typeof fetch = globalThis.fetch): Router {
    const router = Router();
    router.get('/city/reviews/:project', async (req, res) => {
        const project = cityProjects.get(req.params.project.toLowerCase());
        if (!project) {
            res.status(404).json({ error: 'unknown_project' });
            return;
        }
        // The original site owns the comment session; never forward browser cookies or tokens.
        const writeUrl = base + '/Project/' + encodeURIComponent(project) + '#addCommentForm';
        res.set('Cache-Control', 'no-store');
        try {
            const upstream = await request(base + '/api/comment/list', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify({ page: project }),
                redirect: 'error',
                signal: AbortSignal.timeout(7000),
            });
            const raw = await boundedJSON(upstream);
            if (!Array.isArray(raw)) throw new Error('Unexpected review format');
            const reviews = raw.flatMap(value => {
                if (!value || typeof value !== 'object') return [];
                const body = publicText(value.body, 3000);
                if (!body) return [];
                const date = typeof value.createdAt === 'string' && value.createdAt.length <= 64
                    ? new Date(value.createdAt) : undefined;
                const created = date && Number.isFinite(date.getTime()) ? date.toISOString() : '';
                return [{ name: publicText(value.userNickName, 100), body, created }];
            }).sort((a, b) => b.created.localeCompare(a.created)).slice(0, 80);
            res.json({ reviews, writeUrl });
        } catch {
            // Do not log the upstream payload. The review form is reachable independently.
            res.status(502).json({ error: 'reviews_unavailable', writeUrl });
        }
    });
    return router;
}
