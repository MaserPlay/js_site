import { takeEarlyCityCatalog } from './city-early-load.mjs';
import { CityResourceCache } from './city-resource-cache.mjs';
import { defaultParcelSort, fetchParcelCatalog, parseParcelSortChoice, parcelOrderFromCatalog } from './project-parcel-sort.mjs';

// Keep the overview catalog and photo preferences small; full exhibits load when a room opens.
const catalogCache = new CityResourceCache<string, unknown[]>();
export function peekCityProjectCatalog(): unknown[] | undefined {
    return catalogCache.peek(defaultParcelSort);
}

const parcelCacheKey='city-parcel-catalog-v1';
const parcelCacheAge=30*24*60*60*1000;
type ParcelMetadata={technical_name:string;name?:string;created?:string|number;last_update?:string|number};
type ParcelStorage=Pick<Storage,'getItem'|'setItem'>;
function smallParcelMetadata(rows:readonly unknown[]):ParcelMetadata[]{
    const seen=new Set<string>(),result:ParcelMetadata[]=[];
    for(const row of rows.slice(0,100)){
        if(!row||typeof row!=='object')continue;
        const r=row as Record<string,unknown>,id=typeof r.technical_name==='string'?r.technical_name.trim().toLowerCase():'';
        if(!id||id.length>128||seen.has(id))continue;
        seen.add(id);
        const name=typeof r.name==='string'?r.name.slice(0,160):undefined;
        const field=(key:string)=>{
            const value=r[key];
            return typeof value==='number'&&Number.isFinite(value)?value:
                typeof value==='string'&&value.length<=80?value:undefined;
        };
        result.push({technical_name:id,name,created:field('created'),last_update:field('last_update')});
    }
    return result;
}
export function saveCachedCityParcelCatalog(rows:readonly unknown[],storage?:ParcelStorage,now=Date.now()):void {
    try{
        storage??=localStorage;
        const metadata=smallParcelMetadata(rows);
        if(metadata.length)storage.setItem(parcelCacheKey,JSON.stringify({savedAt:now,rows:metadata}));
    }catch{/* Storage may be unavailable; the live city still works. */}
}
export function readCachedCityParcelCatalog(storage?:ParcelStorage,now=Date.now()):ParcelMetadata[]|undefined {
    try{
        storage??=localStorage;
        const raw=JSON.parse(storage.getItem(parcelCacheKey)??'null');
        if(!raw||!Number.isFinite(raw.savedAt)||now<raw.savedAt||now-raw.savedAt>parcelCacheAge||!Array.isArray(raw.rows))return;
        const rows=smallParcelMetadata(raw.rows);
        return rows.length?rows:undefined;
    }catch{return;}
}
export type CityStartupOrder={order?:string[];source:'fresh'|'cached'|'authored'};
/** A slow remote catalogue must not delay the first ready geometry frame.
 * Resolve once; a response that arrives later can populate the cache, but it
 * must never move buildings without the visitor pressing a sorting control. */
export async function resolveCityStartupOrder(pending:Promise<unknown[]|undefined>|undefined,
    budget=250,cached=()=>readCachedCityParcelCatalog()):Promise<CityStartupOrder>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    let rows:unknown[]|undefined;
    try{
        if(pending)rows=await Promise.race([pending.catch(()=>undefined),
            new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),budget);})]);
    }finally{if(timer!==undefined)clearTimeout(timer);}
    const fresh=rows&&parcelOrderFromCatalog(rows);
    if(fresh?.length)return {order:fresh,source:'fresh'};
    const saved=cached(),order=saved&&parcelOrderFromCatalog(saved);
    return order?.length?{order,source:'cached'}:{source:'authored'};
}
export function loadCityProjectCatalog(): Promise<unknown[]> {
    return catalogCache.get(defaultParcelSort, async () => {
        const rows=(await takeEarlyCityCatalog())??
            await fetchParcelCatalog(parseParcelSortChoice(defaultParcelSort)!,fetch,AbortSignal.timeout(2500));
        saveCachedCityParcelCatalog(rows);
        return rows;
    });
}

const viewPref = 'city-photo-view-v1';
type PhotoMode = 'scene' | 'fullscreen';
export function preferredPhotoMode(value: string | null, coarsePointer: boolean, reducedMotion: boolean): PhotoMode {
    if (value === 'scene' || value === 'fullscreen') return value;
    return coarsePointer || reducedMotion ? 'fullscreen' : 'scene';
}
export function installPhotoViewSetting(): void {
    const input = document.querySelector<HTMLSelectElement>('#city-photo-view');
    if (!input) return;
    try {
        const stored = localStorage.getItem(viewPref);
        if (stored === 'scene' || stored === 'fullscreen') input.value = stored;
    } catch { /* private browsing can disable storage */ }
    input.addEventListener('change', () => {
        try { localStorage.setItem(viewPref,input.value); } catch { /* still applies for this page */ }
    });
}
export function photoViewSetting(): string | null {
    return document.querySelector<HTMLSelectElement>('#city-photo-view')?.value ?? null;
}
export function photoMode(): PhotoMode {
    return preferredPhotoMode(photoViewSetting(),
        matchMedia('(pointer: coarse)').matches,matchMedia('(prefers-reduced-motion: reduce)').matches);
}
