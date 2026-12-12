// Turn audited Blender legs into finite, signal-aware visits (ChatGPT-assisted).
import type { PortalTrip } from './pedestrian-corridors.mjs';
import type { PortalCrossing } from './sidewalk-traffic.mjs';

export type Segment = { points: PossibleVector3[]; crossing?: string };
export type CandidateVisit = { entrance: string; exit: string; target: string; inbound: number[]; onward: number[] };
export type PortalVisit = PortalTrip & {
    readonly target: string;
    readonly haltAt: number;
    readonly crossings: PortalCrossing[];
};

export type Identity = Pick<RoadNetworkData, 'exportId' | 'citySha256'>;

function nonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

function isPoint(point: unknown): point is PossibleVector3 {
    return Array.isArray(point) && point.length === 3 && point.every(Number.isFinite);
}

function distance(a: PossibleVector3, b: PossibleVector3): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function readVisit(visit: unknown, segments: readonly Segment[]): PortalVisit | undefined {
    if (!visit || typeof visit !== 'object') return;
    const { entrance, exit, target, inbound, onward } = visit as Partial<CandidateVisit>;
    if (!nonEmptyString(entrance) || !nonEmptyString(exit) || entrance === exit || !nonEmptyString(target) ||
        !Array.isArray(inbound) || !inbound.length || !Array.isArray(onward) || !onward.length) return;
    const points: PossibleVector3[] = [];
    const crossings: PortalCrossing[] = [];
    let length = 0;
    let haltAt = 0;
    let previewAt: number | undefined;
    // Seed the first population in the visible district rather than waiting five
    // minutes for its first walk from the far edge. The rest start at a portal.
    const previewPoints: { point: PossibleVector3; at: number }[] = [];
    for (const keys of [inbound, onward]) {
        for (const key of keys) {
            if (!Number.isSafeInteger(key) || !segments[key]) return;
            const { points: leg, crossing } = segments[key];
            if (points.length && distance(points.at(-1)!, leg[0]) > 1e-6) return;
            const start = length;
            if (!points.length) points.push(leg[0]);
            for (let i = 1; i < leg.length; i++) {
                const step = distance(points.at(-1)!, leg[i]);
                if (step <= 1e-6) continue;
                length += step;
                points.push(leg[i]);
                if (keys === inbound) previewPoints.push({ point: leg[i], at: length });
            }
            if (crossing) {
                if (length - start < 2 || start < 1.5 || (crossings.at(-1)?.end ?? 0) + 1.5 > start) return;
                crossings.push({ id: crossing, start, end: length });
            }
        }
        if (keys === inbound) haltAt = length;
    }
    if (haltAt < 2 || length - haltAt < 2 || crossings.some(({ start, end }) => haltAt >= start - 1.5 && haltAt <= end + 1.5) ||
        (crossings.at(-1)?.end ?? 0) + 1.5 > length) return;
    for (const { point: [x, , z], at } of previewPoints) {
        if (haltAt - at < 8 || haltAt - at > 18 || Math.abs(x) > 23 || z < -38 || z > -12 ||
            crossings.some(({ start, end }) => at >= start - 3 && at <= end + 3)) continue;
        previewAt = at;
        break;
    }
    return {
        corridor: 'blender-visit',
        target, haltAt, crossings, initialFraction: previewAt !== undefined ? previewAt / length : undefined,
        edge: { id: ['trip:visit', entrance, target, exit].join(':'), from: entrance, to: exit,
            points, widthMetres: 0, mode: 'pedestrian', kind: 'sidewalk' }
    };
}

export function readVisitPack(value: unknown, expected: Identity):
    { segments: Segment[]; visits: CandidateVisit[]; trips: PortalVisit[] } | undefined {
    if (!value || typeof value !== 'object') return;
    const pack = value as { schemaVersion?: unknown; exportId?: unknown; citySha256?: unknown;
        segments?: unknown[]; visits?: unknown[] };
    if (!expected.exportId || !expected.citySha256 || pack.schemaVersion !== 1 ||
        pack.exportId !== expected.exportId || pack.citySha256 !== expected.citySha256 ||
        !Array.isArray(pack.segments) || !Array.isArray(pack.visits)) return;
    const segments: Segment[] = [];
    for (const segment of pack.segments) {
        if (!segment || typeof segment !== 'object') return;
        const { points, crossing } = segment as Partial<Segment>;
        if (!Array.isArray(points) || points.length < 2 || !points.every(isPoint) ||
            (crossing !== undefined && !nonEmptyString(crossing))) return;
        segments.push({ points, crossing });
    }
    const trips: PortalVisit[] = [];
    const ids = new Set<string>();
    for (const record of pack.visits) {
        const trip = readVisit(record, segments);
        if (!trip || ids.has(trip.edge.id)) return;
        ids.add(trip.edge.id);
        trips.push(trip);
    }
    // readVisit checked every field and all segment references before casting.
    return { segments, visits: pack.visits as CandidateVisit[], trips };
}

export function readPortalVisits(value: unknown, expected: Identity): PortalVisit[] {
    return readVisitPack(value, expected)?.trips ?? [];
}