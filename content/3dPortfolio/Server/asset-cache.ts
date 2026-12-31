import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createReadStream, promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { Request } from 'express';
import type { PublicAssetCachePolicy } from '../../../server/content_class';

const cityRoot = path.resolve('content/3dPortfolio');
const versionsPath = path.join(cityRoot, 'Server', 'asset-versions.json');
const hashes = new Map<string, { size: number; mtime: number; ctime: number; hash: Promise<string> }>();
type Versions = Record<string, string>;
let versions: Promise<Versions> | undefined;
// Match compression's negotiation exactly (Chromium lists gzip before br,
// but compression explicitly prefers br on equal q-values). Resolve the
// middleware's own dependency rather than relying on a hoisted package.
const CompressionNegotiator=createRequire(require.resolve('compression'))('negotiator') as new(req:Readonly<Request>)=>{
    encoding(available:string[],preferred:string[]):string|undefined;
};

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

/** Exact known startup-core paths only; ordinary chunk requests never stat a companion. */
export async function selectPrecompressedCityAsset(req:Readonly<Request>,relative:string,known:string|undefined,
    directory=path.join(cityRoot,'Server','.precompressed-brotli')):Promise<Pick<PublicAssetCachePolicy,'encoded'|'varyEncoding'>> {
    if(!known||req.query.v!==known||!/^[a-f0-9]{64}$/.test(known)||
        !/^exports\/actors-runtime-candidate-v13-native-vehicles\/astra-stage1\/chunks-v3\/city-core\.(?:lawn|lossless)\.glb$/.test(relative))return {};
    const result:Pick<PublicAssetCachePolicy,'encoded'|'varyEncoding'>={varyEncoding:true};
    if(req.get('Range')||new CompressionNegotiator(req).encoding(['br','gzip','deflate','identity'],['br','gzip'])!=='br')return result;
    const file=path.join(directory,known+'.br');
    try{const stat=await fs.stat(file);if(stat.isFile()&&stat.size>0)result.encoded={file,encoding:'br',contentType:'model/gltf-binary'};}
    catch{/* Older or development build: ordinary compression remains the fallback. */}
    return result;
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
    const precompressed=await selectPrecompressedCityAsset(req,relative,known);
    return { etag: `W/"sha256-${hash}"`, lastModified: false,...precompressed,
        cacheControl: known && req.query.v === known ? 'public, max-age=259200, immutable' : 'public, no-cache' };
}
