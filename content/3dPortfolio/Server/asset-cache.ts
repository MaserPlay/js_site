import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { Request } from 'express';
import type { PublicAssetCachePolicy } from '../../../server/content_class';

const cityRoot = path.resolve('content/3dPortfolio');
const versionsPath = path.join(cityRoot, 'Server', 'asset-versions.json');
const hashes = new Map<string, { size: number; mtime: number; ctime: number; hash: Promise<string> }>();
type Versions = Record<string, string>;
let versions: Promise<Versions> | undefined;

/** Built from the actual exported file bytes, so unchanged URLs survive deployment. */
export function cityAssetVersions(): Promise<Versions> {
    return versions ??= fs.readFile(versionsPath, 'utf8').then(value => JSON.parse(value) as Versions)
        .catch(() => ({}));
}

async function contentHash(file: string): Promise<string | undefined> {
    try {
        const stats = await fs.stat(file);
        if (!stats.isFile()) return undefined;
        const existing = hashes.get(file);
        if (existing && existing.size === stats.size && existing.mtime === stats.mtimeMs && existing.ctime === stats.ctimeMs)
            return existing.hash;
        const hash = (async () => {
            const digest = createHash('sha256');
            for await (const chunk of createReadStream(file)) digest.update(chunk);
            return digest.digest('hex');
        })();
        hashes.set(file, { size: stats.size, mtime: stats.mtimeMs, ctime: stats.ctimeMs, hash });
        return await hash;
    } catch { hashes.delete(file); return undefined; }
}

/** Only the city's public files; mutable addresses always revalidate. */
export async function cityAssetCachePolicy(req: Readonly<Request>, relative: string): Promise<PublicAssetCachePolicy | undefined> {
    const parts = relative.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || part.includes('\\') || part.includes(':') || part.startsWith('.')))
        return undefined;
    const list = await cityAssetVersions();
    const known = Object.hasOwn(list, relative) ? list[relative] : undefined;
    // Full builds publish immutable versioned URLs. Unversioned development requests still use a stable ETag.
    const hash = known ?? await contentHash(path.join(cityRoot, 'Public', ...parts));
    if (!hash) return undefined;
    if (typeof req.query.v === 'string' && /^[a-f0-9]{64}$/.test(req.query.v) && req.query.v !== hash) {
        // Do not store newly deployed bytes under a stale content address.
        return { cacheControl: 'no-store', status: 410 };
    }
    return { etag: `W/"sha256-${hash}"`, lastModified: false,
        cacheControl: known && req.query.v === known ? 'public, max-age=259200, immutable' : 'public, no-cache' };
}
