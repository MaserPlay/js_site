import { defaultParcelSort, fetchParcelCatalog, parseParcelSortChoice } from './project-parcel-sort.mjs';
import { cityAssetUrl } from './city-asset-url.mjs';

export const cityStartupPack = 'Public/exports/actors-runtime-candidate-v13-native-vehicles';

export function usesAstraStage1(search: string): boolean {
    return new URLSearchParams(search).get('astra-stage1') !== '0';
}

export function earlyCityAssets(search: string, leanPackSupported: boolean): string[] {
    const params = new URLSearchParams(search);
    if (params.get('debug') === '1' && params.get('startup-early') === '0') return [];
    const stage = usesAstraStage1(search);
    const dir = stage ? 'astra-stage1/' : '';
    return [
        dir + 'road-network.json',
        dir + 'simulation-zones.json',
        ...(stage ? [dir + 'priority-approaches.json'] : []),
        'camera-area.json', 'building-catalog.json', 'building-placements.json',
        // Let the loader choose and verify the pack as usual. Do not fetch an unused fallback.
        ...(stage && leanPackSupported ? [dir + 'chunks-v3/manifest.json',dir + 'chunks-v3/collision.json'] : []),
    ].map(file => cityStartupPack + '/' + file);
}

let startedCatalog: Promise<unknown[] | undefined> | undefined;
export function takeEarlyCityCatalog(): Promise<unknown[] | undefined> | undefined {
    const request = startedCatalog;
    startedCatalog = undefined;
    return request;
}

// This module has no Three.js dependency and runs independently of the CDN.
if (typeof document !== 'undefined' && document.getElementById('city-early-load')) {
    const assets = earlyCityAssets(location.search, !!globalThis.crypto?.subtle && typeof WebAssembly === 'object');
    if (assets.length) {
        for (const asset of assets) {
            const link = document.createElement('link');
            link.rel = 'preload';
            link.as = 'fetch';
            link.crossOrigin = 'anonymous';
            link.href = cityAssetUrl(asset);
            document.head.append(link);
        }
        // An early failure must never prevent the regular loader from retrying.
        startedCatalog = fetchParcelCatalog(parseParcelSortChoice(defaultParcelSort)!, fetch, AbortSignal.timeout(2500))
            .catch(() => undefined);
    }
}
