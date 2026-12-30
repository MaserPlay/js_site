import { takeEarlyCityCatalog } from './city-early-load.mjs';
import { CityResourceCache } from './city-resource-cache.mjs';
import { defaultParcelSort, fetchParcelCatalog, parseParcelSortChoice } from './project-parcel-sort.mjs';

// Keep the overview catalog and photo preferences small; full exhibits load when a room opens.
const catalogCache = new CityResourceCache<string, unknown[]>();
export function peekCityProjectCatalog(): unknown[] | undefined {
    return catalogCache.peek(defaultParcelSort);
}

export function loadCityProjectCatalog(): Promise<unknown[]> {
    return catalogCache.get(defaultParcelSort, async () =>
        (await takeEarlyCityCatalog()) ??
        fetchParcelCatalog(parseParcelSortChoice(defaultParcelSort)!, fetch, AbortSignal.timeout(2500)));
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
