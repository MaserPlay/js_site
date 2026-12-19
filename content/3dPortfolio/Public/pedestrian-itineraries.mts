// Finite city itineraries from surveyed Blender paths (ChatGPT-assisted).
import { readVisitPack } from './pedestrian-visit-trips.mjs';
import type { CandidateVisit, Identity, Segment } from './pedestrian-visit-trips.mjs';
import type { PortalTrip } from './pedestrian-corridors.mjs';
import type { PortalCrossing, PortalPause } from './sidewalk-traffic.mjs';

export type ItineraryKind = 'through-two' | 'building-loop' | 'building-to-edge' | 'edge-to-building';
export type PedestrianItinerary = PortalTrip & {
    kind: ItineraryKind;
    waypoints: readonly string[];
    crossings: readonly PortalCrossing[];
    pauses: readonly PortalPause[];
};

const distance = (a: PossibleVector3, b: PossibleVector3) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Only verified interior approach points. Exclude blocked doors and the reserved
// final building. The source export does not identify private residence doors.
const buildings = ['target.01.goal', 'target.02.goal', 'target.03.goal', 'target.05.goal', 'target.07.goal'];
const parks = ['target.park.south', 'target.park.bench'];

function compileItinerary(kind: ItineraryKind, waypoints: readonly string[], legs: readonly number[][],
    segments: readonly Segment[]): PedestrianItinerary | undefined {
    const points: PossibleVector3[] = [];
    const pauses: PortalPause[] = [];
    const crossings: PortalCrossing[] = [];
    let length = 0;
    for (const [index, leg] of legs.entries()) {
        const previousLegEnd = length;
        for (const segment of leg) {
            const { points: path, crossing } = segments[segment];
            if (points.length && distance(points.at(-1)!, path[0]) > 1e-6) return;
            if (!points.length) points.push(path[0]);
            const start = length;
            for (const point of path.slice(1)) {
                const step = distance(points.at(-1)!, point);
                if (step <= 1e-6) continue;
                length += step;
                points.push(point);
            }
            if (crossing) {
                if (length - start < 2 || (crossings.at(-1)?.end ?? 0) + 1.5 > start) return;
                crossings.push({ id: crossing, start, end: length });
            }
        }
        if (length - previousLegEnd < 2) return;
        if (index < legs.length - 1) pauses.push({
            at: length, seconds: waypoints[index + 1].startsWith('target.park.') ? 3.2 : 2.4,
        });
    }
    if (!pauses.length || (crossings.at(-1)?.end ?? 0) + 1.5 > length ||
        pauses.some(({ at }) => crossings.some(({ start, end }) => at >= start - 1.5 && at <= end + 1.5))) return;
    return {
        kind, waypoints, pauses, crossings, corridor: 'blender-visit',
        edge: { id: ['trip:itinerary', kind, ...waypoints].join(':'), from: waypoints[0], to: waypoints.at(-1)!,
            points, widthMetres: 0, mode: 'pedestrian', kind: 'sidewalk' },
    };
}

export function readPedestrianItineraries(value: unknown, expected: Identity): PedestrianItinerary[] {
    const pack = readVisitPack(value, expected);
    if (!pack) return [];
    const { visits, segments } = pack;
    const byTarget = new Map<string, CandidateVisit[]>();
    for (const visit of visits) {
        const list = byTarget.get(visit.target) ?? [];
        list.push(visit);
        byTarget.set(visit.target, list);
    }
    const segmentLengths = segments.map(({ points }) =>
        points.slice(1).reduce((sum, p, k) => sum + distance(points[k], p), 0));
    const key = (point: PossibleVector3) => point.join(',');
    const ends = segments.map(({ points }) => key(points.at(-1)!));
    const starts = segments.map(({ points }) => key(points[0]));
    const paths = new Map<string, number[] | undefined>();

    // Join only at exact vertices between audited segments, never by snapping
    // nearby pavements at different heights or inventing a diagonal shortcut.
    const between = (from: string, to: string) => {
        const pair = from + '/' + to;
        if (paths.has(pair)) return paths.get(pair);
        let best: number[] | undefined;
        let shortest = 180; // Local errands should not double back via a distant portal.
        for (const { onward } of byTarget.get(from) ?? []) {
            const seams = new Map<string, { i: number; metres: number }>();
            let metres = 0;
            let crossingClearance = 0;
            for (const [i, id] of onward.entries()) {
                metres += segmentLengths[id];
                crossingClearance = segments[id].crossing ? 0 : crossingClearance + segmentLengths[id];
                // Do not turn immediately on a zebra approach or landing.
                if (crossingClearance >= 1.5 && !seams.has(ends[id])) seams.set(ends[id], { i, metres });
            }
            for (const { inbound } of byTarget.get(to) ?? []) {
                let remainder = 0;
                let crossingClearance = 0;
                for (let j = inbound.length - 1; j >= 0; j--) {
                    const id = inbound[j];
                    remainder += segmentLengths[id];
                    crossingClearance = segments[id].crossing ? 0 : crossingClearance + segmentLengths[id];
                    const seam = seams.get(starts[id]);
                    if (!seam || j === 0 || crossingClearance < 1.5 || seam.metres + remainder >= shortest) continue;
                    shortest = seam.metres + remainder;
                    best = [...onward.slice(0, seam.i + 1), ...inbound.slice(j)];
                }
            }
        }
        paths.set(pair, best);
        return best;
    };

    const unique = new Map<string, PedestrianItinerary>();
    const add = (kind: ItineraryKind, stops: string[], legs: (number[] | undefined)[]) => {
        if (legs.some(l => !l)) return;
        const itinerary = compileItinerary(kind, stops, legs as number[][], segments);
        if (itinerary) unique.set(itinerary.edge.id, itinerary);
    };
    for (const [i, building] of buildings.entries()) {
        const choices = [parks[i % parks.length], buildings[(i + 1) % buildings.length], parks[(i + 1) % parks.length]];
        for (const [j, target] of choices.entries()) {
            const local = between(building, target);
            if (!local) continue;
            const walkHome = between(target, building);
            const other = j === 0 ? choices[1] : undefined;
            const onward = other && between(target, other);
            const returnAfterOther = other && between(other, building);
            if (other && onward && returnAfterOther) add('building-loop', [building, target, other, building],
                [local, onward, returnAfterOther]);
            add('building-loop', [building, target, building], [local, walkHome]);

            const origins = byTarget.get(building) ?? [];
            const ends = byTarget.get(target) ?? [];
            for (const origin of origins) {
                for (const end of ends) {
                    if (origin.entrance === end.exit) continue;
                    add('through-two', [origin.entrance, building, target, end.exit], [origin.inbound, local, end.onward]);
                }
            }
            if (ends.length) {
                const portal = ends[(i + j) % ends.length];
                add('building-to-edge', [building, target, portal.exit], [local, portal.onward]);
                const enter = ends[(i + j + 1) % ends.length];
                add('edge-to-building', [enter.entrance, target, building], [enter.inbound, walkHome]);
            }
        }
    }
    return [...unique.values()];
}

// Prefer a short first outing that visibly leaves a surveyed central door, without
// immediately feeding the busiest zebra. Keep longer and through trips in the later mix.
export function chooseStartupItinerary(routes: readonly PedestrianItinerary[]): PedestrianItinerary | undefined {
    let best: PedestrianItinerary | undefined;
    let shortest = Infinity;
    for (const route of routes) {
        if (route.kind !== 'building-loop' || route.crossings.length || !/^target\.0[123]\.goal$/.test(route.edge.from)) continue;
        let length = 0;
        for (let i = 1; i < route.edge.points.length; i++) length += distance(route.edge.points[i - 1], route.edge.points[i]);
        if (length < shortest) { shortest = length; best = route; }
    }
    return best;
}

const weights: readonly [ItineraryKind, number][] = [
    ['building-loop', 4], ['through-two', 2], ['building-to-edge', 2], ['edge-to-building', 2],
];

export function choosePedestrianItinerary(routes: readonly PedestrianItinerary[],
    random = Math.random): PedestrianItinerary | undefined {
    const groups = weights.map(([kind, weight]) => ({ weight, routes: routes.filter(r => r.kind === kind) }))
        .filter(group => group.routes.length > 0);
    let pick = random() * groups.reduce((sum, group) => sum + group.weight, 0);
    for (const group of groups) {
        if (pick < group.weight) return group.routes[Math.floor(random() * group.routes.length)];
        pick -= group.weight;
    }
}
