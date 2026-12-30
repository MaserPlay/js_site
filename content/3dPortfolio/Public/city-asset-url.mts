// Content-addressed HTTP cache keys, without a service worker or persistent app storage.
export type AssetVersions = Readonly<Record<string, string>>;
const prefix = '/content/3dPortfolio/Public/';

export function versionCityAssetUrl(raw: string, versions: AssetVersions, page: string): string {
    try {
        const base = new URL(page);
        // Relative Public/... paths belong to the city, even on a nested project route.
        const url = new URL(raw.startsWith('Public/') ? '/content/3dPortfolio/' + raw : raw, base);
        if (url.origin !== base.origin || !url.pathname.startsWith(prefix)) return raw;
        const name = decodeURIComponent(url.pathname.slice(prefix.length));
        const hash = Object.hasOwn(versions, name) ? versions[name] : undefined;
        if (hash && /^[a-f0-9]{64}$/.test(hash)) url.searchParams.set('v', hash);
        return url.pathname + url.search + url.hash;
    } catch { return raw; }
}

let versions: AssetVersions | undefined;
export function cityAssetVersionsForPage():AssetVersions {
    if(typeof document==='undefined')return {};
    if (!versions) {
        try { versions = JSON.parse(document.getElementById('city-asset-versions')?.textContent ?? '{}'); }
        catch { versions = {}; }
    }
    return versions ?? {};
}
export function cityAssetUrl(url: string): string {
    if (typeof document === 'undefined') return url;
    return versionCityAssetUrl(url, cityAssetVersionsForPage(), document.baseURI);
}
