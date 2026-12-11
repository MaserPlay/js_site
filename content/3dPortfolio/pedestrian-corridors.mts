// Audited portal routes keep authored heights and don't introduce a second junction graph (ChatGPT-assisted).
import type { StreetPoint } from './sidewalk-traffic.mjs';

type Corridor = { north: string; south: string; points: StreetPoint[]; reverse: StreetPoint[] };
export type PortalTrip = { readonly corridor: string; readonly edge: RoadEdge; readonly initialFraction?: number };

function isTrack(value: unknown): value is PossibleVector3[] {
    return Array.isArray(value) && value.length >= 2 && value.every(point =>
        Array.isArray(point) && point.length === 3 && point.every(Number.isFinite));
}

// The first population can already be in progress on the riverbank beside
// Project Avenue. Replacements never use this position (ChatGPT-assisted).
function initialFraction(points: readonly StreetPoint[]): number | undefined {
    let length = 0, nearest = Infinity, at: number | undefined;
    for (let i = 1; i < points.length; i++) {
        const [x, y, z] = points[i];
        const from = points[i - 1];
        length += Math.hypot(x - from[0], y - from[1], z - from[2]);
        const delta = Math.abs(z + 65);
        if (x < -40 && x > -100 && delta < 8 && delta < nearest) {
            nearest = delta;
            at = length;
        }
    }
    return at !== undefined && at > 0 && at < length ? at / length : undefined;
}

export function readPortalTrips(value: unknown, expected: Pick<RoadNetworkData, 'exportId' | 'citySha256'>): PortalTrip[] {
    if (!value || typeof value !== 'object') return [];
    const { schemaVersion, corridors, exportId, citySha256 } = value as {
        schemaVersion?: unknown; corridors?: unknown; exportId?: unknown; citySha256?: unknown;
    };
    if (!expected.exportId || !expected.citySha256 || exportId !== expected.exportId || citySha256 !== expected.citySha256 ||
        schemaVersion !== 1 || !Array.isArray(corridors)) return [];

    const routes: PortalTrip[] = [];
    const used = new Set<string>();
    for (const raw of corridors) {
        if (!raw || typeof raw !== 'object') return [];
        const { north, south, points, reverse } = raw as Partial<Corridor>;
        if (typeof north !== 'string' || typeof south !== 'string' || !north || !south || north === south ||
            used.has(north) || used.has(south) || !isTrack(points) || !isTrack(reverse) ||
            !points[0].every((v, i) => v === reverse.at(-1)![i]) ||
            !reverse[0].every((v, i) => v === points.at(-1)![i])) return [];
        used.add(north);
        used.add(south);
        const corridor = north + ':' + south;
        const edge = (from: string, to: string, path: PossibleVector3[]): PortalTrip => ({
            corridor, initialFraction: initialFraction(path),
            // The audit confirmed a 25 cm centerline clearance but did not prove every offset safe.
            edge: { id: 'trip:' + from + ':' + to, from, to, points: path, widthMetres: 0, mode: 'pedestrian', kind: 'sidewalk' },
        });
        routes.push(edge(north, south, points), edge(south, north, reverse));
    }
    return routes;
}

export function randomPortalTrip(trips: readonly PortalTrip[], occupied: ReadonlySet<string>,
    random = Math.random): PortalTrip | undefined {
    const choices = trips.filter(({ corridor }) => !occupied.has(corridor));
    return choices[Math.floor(random() * choices.length)];
}

