import { defaultParcelSort, fetchParcelCatalog, parseParcelSortChoice } from './project-parcel-sort.mjs';
import { cityAssetUrl, cityAssetVersionsForPage, type AssetVersions } from './city-asset-url.mjs';
import { cityLawnMode, cityV3LosslessCore, cityV3ProceduralLawnCore, cityV3ManifestSha, supportsCityLosslessWebP } from './city-collision-assets.mjs';

export const cityStartupPack = 'Public/exports/actors-runtime-candidate-v13-native-vehicles';

export function usesAstraStage1(search: string): boolean {
    return new URLSearchParams(search).get('astra-stage1') !== '0';
}

export function earlyCityAssets(search: string, leanPackSupported: boolean, reducedMotion = false): string[] {
    const params = new URLSearchParams(search);
    if (params.get('debug') === '1' && params.get('startup-early') === '0') return [];
    const stage = usesAstraStage1(search);
    const dir = stage ? 'astra-stage1/' : '';
    const projectSplit=params.get('project-lod')!=='0';
    const debugPair=params.get('debug')==='1'&&params.get('project-swap')==='1';
    return [
        dir + 'road-network.json',
        dir + 'simulation-zones.json',
        ...(stage ? [dir + 'priority-approaches.json'] : []),
        'camera-area.json', 'building-catalog.json', 'building-placements.json', 'vehicle-catalog.json',
        ...(projectSplit ? ['project-interiors-v1/manifest.json',
            ...(!debugPair&&!reducedMotion ? ['project-interiors-v1/shell-bounds.json'] : [])] : []),
        // The audited walkable proxy is only 164 KiB gzip and gates every v3 start.
        // Get it in flight during JS loading, but never preload the heavy visual fallback packs.
        ...(stage && leanPackSupported ? [dir + 'chunks-v3/manifest.json',dir + 'chunks-v3/collision.json',dir + 'chunks-v3/walkable.glb'] : []),
    ].map(file => cityStartupPack + '/' + file);
}

// A speculative multi-megabyte core is only safe when the page's complete
// startup layout and collision metadata advertise the exact audited bytes.
const earlyCorePrerequisites:Readonly<Record<string,string>>={
    'building-catalog.json':'3f232fb6dede43f50da2a89df0b2049948dd55f6ec637890ad71d7244964a424',
    'building-placements.json':'9ff161958f7654c1f15a24acd070c15814464e38c6d220deafccf3a97c3d6e17',
    'camera-area.json':'3108aadf33d003a6c1701337a628525f6cbcab0679c126c9e2378d6692812b54',
    'astra-stage1/road-network.json':'a013f56959d773b4e91016edfbdc2568ad739f3a658b3bf330462a0256d48bba',
    'astra-stage1/priority-approaches.json':'54c0558805054a2435c086239927edfcd8378545c0f0337ef9bd3cfd8067ef7f',
    'astra-stage1/chunks-v3/manifest.json':cityV3ManifestSha,
    'astra-stage1/chunks-v3/collision.json':'8e0eda2207455d0baa35e6d84981d2044edd1609970ca63a7a5b9d378ce0041d',
    'astra-stage1/chunks-v3/walkable.glb':'136cf69322a6ba03c3a88d81bae66275d199f8481a47ec2d53787f6e18fe8939',
};
export function earlyCoreFile(search:string,versions:AssetVersions,supported:boolean):string|undefined {
    const params=new URLSearchParams(search);
    const preload=params.get('startup-core-preload');
    if(!supported||preload==='0'||(preload!=='1'&&params.get('city-network-priority')==='0')||params.has('debug')||
        !usesAstraStage1(search)||params.get('core-lossless')==='0')return;
    const prefix=cityStartupPack.slice('Public/'.length)+'/';
    if(Object.entries(earlyCorePrerequisites).some(([file,sha])=>versions[prefix+file]!==sha))return;
    const core=cityLawnMode(search)==='texture'?cityV3LosslessCore:cityV3ProceduralLawnCore;
    const file='astra-stage1/chunks-v3/'+core.file;
    return versions[prefix+file]===core.sha256?cityStartupPack+'/'+file:undefined;
}

let startedCatalog: Promise<unknown[] | undefined> | undefined;
export function takeEarlyCityCatalog(): Promise<unknown[] | undefined> | undefined {
    const request = startedCatalog;
    startedCatalog = undefined;
    return request;
}

function preloadCityAsset(asset:string):void {
    const link=document.createElement('link');
    link.rel='preload';
    link.as='fetch';
    link.crossOrigin='anonymous';
    link.href=cityAssetUrl(asset);
    document.head.append(link);
}
// This module has no Three.js dependency and runs independently of the CDN.
if (typeof document !== 'undefined' && document.getElementById('city-early-load')) {
    const assets = earlyCityAssets(location.search, !!globalThis.crypto?.subtle && typeof WebAssembly === 'object',
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (assets.length) {
        for (const asset of assets) preloadCityAsset(asset);
        const core=earlyCoreFile(location.search,cityAssetVersionsForPage(),
            !!globalThis.crypto?.subtle && typeof WebAssembly==='object');
        if(core)void supportsCityLosslessWebP().then(supported=>{
            if(supported){performance.mark('city-core-preload');preloadCityAsset(core);}
        });
        // An early failure must never prevent the regular loader from retrying.
        if(new URLSearchParams(location.search).get('city-network-priority')==='0')startedCatalog = fetchParcelCatalog(parseParcelSortChoice(defaultParcelSort)!, fetch, AbortSignal.timeout(2500))
            .catch(() => undefined);
    }
}
