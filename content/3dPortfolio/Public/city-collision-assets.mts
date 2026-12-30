// The audited standalone collision pack is tied to one exact optimized visual manifest.
import type { CityChunkBounds, CityChunkManifest, ChunkFile } from './city-chunks.mjs';
export const cityV3ManifestSha='f651a994180e49d18f47da9683cc1d6a021fd809e37cd3da6736d63845583d28';
const canonicalVisualSha='0102a064381256d7785abbcb32e7b9a304fa89f2ea455edb044bff8116301e61';
const canonicalCollisionSha='8e0eda2207455d0baa35e6d84981d2044edd1609970ca63a7a5b9d378ce0041d';
const originalPartitionSha='803e7c0914ebf8aac62d28f5549c45a7575de8bae6fdba68377322f831f286ca';

// Independent, byte-audited alternative tied to the original v3 core. Do not alter
// the collision/visual manifest contract, or use this with an unverified layout.
export const cityV3LosslessCore:ChunkFile = {
    file:'city-core.lossless.glb',bytes:13057248,gzipBytes:5595409,
    sha256:'90d883344496d9b22acdd056ae8c96526f364b6ab0c574917c974feaf14b336a',
};
export const cityV3ProceduralLawnCore:ChunkFile = {
    file:'city-core.lawn.glb',bytes:12217632,gzipBytes:4755583,
    sha256:'b022533274cbb2cd73b11ddde78a1b65ee4a62a96c0ed8f00970a48f287133fd',
};
export const cityV3LosslessSourceSha='b02e6d28e85cf5becb0ed11fe7e61f5fda076cd929c371b9ba1286f63ebbb3fa';

/** Default on in the visitor view; debug retains original data unless explicitly enabled. */
export function wantsCityLosslessCore(search:string,debug=false):boolean {
    const choice=new URLSearchParams(search).get('core-lossless');
    return choice==='1'||(!debug&&choice!=='0');
}

/** Visitors use the compact shader input by default. Explicit texture and tile
 * modes remain useful for visual comparison; debug keeps the authored default. */
export function cityLawnMode(search:string,debug=false):'shader'|'tile'|'texture' {
    const choice=new URLSearchParams(search).get('city-lawn');
    if (choice==='shader'||choice==='tile') return choice;
    if (choice!==null || debug) return 'texture';
    return 'shader';
}

/** Probe a tiny embedded lossless image; no network requests. Only use the
 * ImageBitmapLoader path that was audited pixel-for-pixel. Older GLTFLoader
 * compatibility branches use TextureLoader, so retain the authored PNG core there. */
export async function supportsCityLosslessWebP(userAgent=typeof navigator==='undefined'?'':navigator.userAgent):Promise<boolean> {
    if(typeof createImageBitmap!=='function'||typeof Blob!=='function')return false;
    const safari=/^((?!chrome|android).)*safari/i.test(userAgent);
    if(safari&&Number(userAgent.match(/Version\/(\d+)/)?.[1]??0)<17)return false;
    const firefox=userAgent.match(/Firefox\/([0-9]+)\./);
    if(firefox&&Number(firefox[1])<98)return false;
    const webp=new Uint8Array([82,73,70,70,28,0,0,0,87,69,66,80,86,80,56,76,15,0,0,0,47,0,0,0,0,7,208,255,136,254,7,34,162,255,1,0]);
    try{
        const bitmap=await createImageBitmap(new Blob([webp],{type:'image/webp'}),{colorSpaceConversion:'none',premultiplyAlpha:'none'});
        const valid=bitmap.width===1&&bitmap.height===1;
        bitmap.close();return valid;
    }catch{return false;}
}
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
