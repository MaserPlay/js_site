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

/** Read the ordering of the surveyed pair without treating a missing project as last. */
export function isParcelPairReversed(
    order: readonly string[], first: string, second: string,
): boolean | undefined {
    const a = order.indexOf(first.toLowerCase()), b = order.indexOf(second.toLowerCase());
    return a < 0 || b < 0 || a === b ? undefined : a > b;
}
