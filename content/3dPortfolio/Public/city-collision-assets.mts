// The audited standalone collision pack is tied to one exact optimized visual manifest.
import type { CityChunkBounds, CityChunkManifest } from './city-chunks.mjs';
export const cityV3ManifestSha='f651a994180e49d18f47da9683cc1d6a021fd809e37cd3da6736d63845583d28';
const canonicalVisualSha='0102a064381256d7785abbcb32e7b9a304fa89f2ea455edb044bff8116301e61';
const canonicalCollisionSha='8e0eda2207455d0baa35e6d84981d2044edd1609970ca63a7a5b9d378ce0041d';
const originalPartitionSha='803e7c0914ebf8aac62d28f5549c45a7575de8bae6fdba68377322f831f286ca';
export type CityCollisionManifest={version:1;visualSha256:string;baseSha256:string;walkable:{file:'walkable.glb';bytes:number;gzipBytes:number;sha256:string};coords:{id:string;sourceRoot:number;colliders:CityChunkBounds[]}[]};
export async function citySha256(bytes:BufferSource):Promise<string> {
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
const jsonHash=(value:unknown)=>citySha256(new TextEncoder().encode(JSON.stringify(value)));
export async function readCityCollisionManifest(raw:unknown, visual:CityChunkManifest):Promise<CityCollisionManifest|undefined> {
    if(!globalThis.crypto?.subtle || !raw || typeof raw!=='object')return;
    const c=raw as Partial<CityCollisionManifest>;
    if(c.version!==1 || c.visualSha256!==cityV3ManifestSha || c.baseSha256!==originalPartitionSha ||
        c.walkable?.file!=='walkable.glb' || c.walkable.bytes!==660464 || c.walkable.gzipBytes!==167451 ||
        !/^[a-f0-9]{64}$/.test(c.walkable.sha256) || !Array.isArray(c.coords) || c.coords.length!==58)return;
    const seen=new Set<string>();
    for(const entry of c.coords){
        if(!entry || !/^node-\d+(?:-visual)?$/.test(entry.id)||seen.has(entry.id)||!Number.isSafeInteger(entry.sourceRoot)||
            !Array.isArray(entry.colliders)||entry.colliders.length!==1||!entry.colliders.every(b=>Array.isArray(b)&&b.length===6&&b.every(Number.isFinite)&&b.slice(0,3).every((v,i)=>v<=b[i+3]!)))return;
        seen.add(entry.id);
    }
    // Canonical hashes also cover all GLB digests, source roots, original nav and placement linkage.
    if(await jsonHash(visual)!==canonicalVisualSha||await jsonHash(raw)!==canonicalCollisionSha)return;
    return c as CityCollisionManifest;
}
