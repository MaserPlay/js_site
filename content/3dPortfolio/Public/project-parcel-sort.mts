export const parcelSortKeys = ['created', 'last_update', 'name'] as const;
export const defaultParcelSort = 'created-desc';

export type ParcelSortChoice = {
    key: typeof parcelSortKeys[number];
    descending: boolean;
};

export function parseParcelSortChoice(value: string): ParcelSortChoice | undefined {
    const match = /^(name|created|last_update)-(asc|desc)$/.exec(value);
    if (!match) return;
    return { key: match[1] as ParcelSortChoice['key'], descending: match[2] === 'desc' };
}

export async function fetchParcelCatalog(
    choice: ParcelSortChoice, request = fetch, signal = AbortSignal.timeout(6000),
): Promise<unknown[]> {
    const url = new URL('https://maserplay.ru/api/projects.json');
    url.searchParams.set('sort_by', choice.key);
    url.searchParams.set('sort_by_descend', String(choice.descending));
    const response = await request(url, { credentials: 'omit', signal });
    if (!response.ok) throw new Error('Project catalog unavailable');
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid project catalog');
    return data;
}

export async function fetchParcelOrder(
    choice: ParcelSortChoice, request = fetch, signal = AbortSignal.timeout(6000),
): Promise<string[]> {
    return parcelOrderFromCatalog(await fetchParcelCatalog(choice, request, signal));
}

export function parcelOrderFromCatalog(data: readonly unknown[]): string[] {
    return data.flatMap((entry: unknown) => {
        if (!entry || typeof entry !== 'object' || !('technical_name' in entry) ||
            typeof entry.technical_name !== 'string') return [];
        const id = entry.technical_name.trim().toLowerCase();
        return id ? [id] : [];
    });
}

/** Sort the already downloaded public catalogue. A reversed direction must not
 * depend on another network request, and ties retain the same stable ordering. */
export function sortCachedParcelCatalog(data:readonly unknown[], choice:ParcelSortChoice):string[]|undefined {
    const entries=data.flatMap(item=>{
        if(!item||typeof item!=='object'||!('technical_name' in item)||typeof item.technical_name!=='string')return [];
        const id=item.technical_name.trim().toLowerCase();
        if(!id)return [];
        const value=(item as Record<string,unknown>)[choice.key];
        const sort=choice.key==='name' ? (typeof value==='string'?value.trim():undefined) :
            typeof value==='number'&&Number.isFinite(value)?value:
            typeof value==='string'&&Number.isFinite(Date.parse(value))?Date.parse(value):undefined;
        return [{id,sort}];
    });
    if(!entries.length||entries.some(e=>e.sort===undefined))return;
    const compare=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
    entries.sort((a,b)=>{
        const value=typeof a.sort==='number'&&typeof b.sort==='number'?a.sort-b.sort:
            compare.compare(String(a.sort),String(b.sort));
        return (value||compare.compare(a.id,b.id))*(choice.descending?-1:1);
    });
    return entries.map(e=>e.id);
}

/** Read the ordering of the surveyed pair without treating a missing project as last. */
export function isParcelPairReversed(
    order: readonly string[], first: string, second: string,
): boolean | undefined {
    const a = order.indexOf(first.toLowerCase()), b = order.indexOf(second.toLowerCase());
    return a < 0 || b < 0 || a === b ? undefined : a > b;
}
