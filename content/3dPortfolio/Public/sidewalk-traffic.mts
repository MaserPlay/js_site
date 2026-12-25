// Sidewalk traffic and signal-aware movement developed with ChatGPT assistance.

export type StreetUser = 'walk' | 'scooter';
export type StreetPoint = readonly [number, number, number];
type Point = StreetPoint;
export type WalkableSurface = (x: number, z: number, referenceY: number) => number | undefined;
type Bounds = readonly [number, number];
const clip = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
type Landing = { approach: StreetPose; curb: StreetPose; pavement: StreetPose };
type CrossingLane = { entrant: StreetAgent; sections: readonly Landing[] };
export type PortalCrossing = { id: string; start: number; end: number };
type Crossing = PortalCrossing & { landing: Landing; band?: true };
export type PortalPause = { readonly at: number; readonly seconds: number };
type PortalStop = { at: number; remaining: number };
const landingDepth = 1.15;
const lookaroundRows = [-2, 2, 4] as const;
// The exported Y55 paint is 2.8m across. Both live sidewalk routes lie
// 0.5m toward their own bank from the divider, with this half on their right.
const surveyedCity = 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab';
// The v13 avenue crosswalk has two staggered curb turns, not one shared axis.
const lowerAvenue = ['edge.avenue.pedestrian.inner.bottom', 'edge.avenue.pedestrian.outer.bottom'] as const;
const lowerExitDepth = 3.6;
const lowerPlatoonSize = 3; // Limit admissions until the short receiving pavement drains.
const bankDepth = 2.65;
const bankReach = 0.86;
const waitingOffset = 0.48;
// Carry the lateral waiting room through the first part of the paved turn.
// Tapering to zero immediately before the curb can pin the lead between bodies.
const curbBankShare = .60;
const bankTurnDepth = .92;
const retreatSpeed = .65;
const sideBySideStrip = /^edge\.y55\.crosswalk\.[EW]\.[01]$/;
const pedestrianBand = (radius: number): Bounds => [-.5 + radius + .025, .9 - radius - .025];
const shifted = (p: StreetPose, offset: number): StreetPose => ({
    ...p, x: p.x + offset * Math.cos(p.yaw), z: p.z - offset * Math.sin(p.yaw),
});
function passesAuditedY55Band(path: Footpath, span: Crossing, surface: WalkableSurface): boolean {
    if (!sideBySideStrip.test(span.id) || span.start < 1.2 || path.length - span.end < 1.2) return false;
    const first = path.pose(span.start), last = path.pose(span.end);
    if (Math.abs(first.x - last.x) > .035 || ![5,6].some(x => Math.abs(Math.abs(first.x) - x) < .035) ||
        Math.abs(Math.min(first.z, last.z) + 60.2) > .035 || Math.abs(Math.max(first.z, last.z) + 49.8) > .035) return false;
    for (const d of [0.3, 0.6, 1.15]) for (const at of [span.start - d, span.end + d]) {
        const center = path.pose(at);
        for (const u of [-.50, -.25, 0, .25, .50, .70, .90]) {
            const p = shifted(center, u), height = surface(p.x, p.z, center.y);
            if (height === undefined || Math.abs(height - center.y) > .10) return false;
        }
    }
    return true;
}

// ChatGPT-assisted: reserve the actual width of the exit and the extra space
// needed in front of a walker or scooter, not a scooter-length radius sideways.
function landingClearance(point: StreetPose, other: StreetAgent, { approach, curb, pavement }: Landing, entrant: StreetAgent): number {
    if (Math.abs(point.y - curb.y) > 0.55) return Infinity;
    const distanceTo = (a: StreetPose, b: StreetPose) => {
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 1e-6) return Infinity;
        const ux = dx / length, uz = dz / length;
        const x = point.x - a.x, z = point.z - a.z;
        const along = x * ux + z * uz;
        const across = x * uz - z * ux;
        const longitudinal = Math.max(0, -along, along - length);
        const alignment = Math.abs(Math.sin(point.yaw) * ux + Math.cos(point.yaw) * uz);
        // Keep the side-to-side margin even for a pedestrian briefly facing sideways.
        const turn = Math.sqrt(Math.max(0, 1 - alignment * alignment));
        const otherLength = Math.max(other.halfLength, 0.35);
        const foreGap = Math.max(entrant.halfLength, 0.35) + Math.hypot(otherLength * alignment, other.radius * turn) + 0.07;
        const sideGap = entrant.radius + Math.hypot(other.radius * alignment, otherLength * turn) + 0.07;
        return Math.hypot(longitudinal / foreGap, across / sideGap);
    };
    return Math.min(distanceTo(approach, curb), distanceTo(curb, pavement));
}
type Visit = { at: number; street: Footpath; outing: Footpath; returnDistance: number };
export type StreetDestination = {
    id: string;
    sidewalkId: string;
    waypoints: PossibleVector3[];
    /** A narrow ramp can have a lower path directly beside or beneath it. */
    followCenterline?: boolean;
};
// Face along the route, not every correction of the personal-space solver.
// Heading is visual; changing it must not alter positions or reservations.
// Developed with ChatGPT assistance.
export function pedestrianTravelHeading(previous: number, along: number, vx: number, vz: number, forward: number): number {
    if (forward <= .26) return Math.hypot(vx, vz) > .12 ? along : previous;
    const relative = Math.atan2(vx, vz) - along;
    const turn = Math.atan2(Math.sin(relative), Math.cos(relative));
    return along + clip(turn, -.34, .34) * clip((forward - .26) / .42, 0, 1);
}

export type StreetPose = { x: number; y: number; z: number; yaw: number };

class Footpath {
    readonly distances: number[] = [0];
    readonly crossings: Crossing[] = [];
    startFunnel = false;
    endFunnel = false;
    waitingBank = false;
    bankAtEnd = false;
    bankAtStart = false;
    readonly length: number;
    private readonly pavedWidths: Bounds[] = [];

    constructor(readonly edge: RoadEdge, private readonly surface?: WalkableSurface,
        private readonly canStepAside?: (pose: StreetPose) => boolean) {
        for (let i = 1; i < edge.points.length; i++) {
            const a = edge.points[i - 1], b = edge.points[i];
            this.distances.push(this.distances[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
        }
        this.length = this.distances.at(-1)!;
        if (!surface || this.canStepAside || edge.kind !== 'sidewalk' || this.length <= 1) return;
        // Find continuous pavement on each side of the route. Stop at the first gap;
        // a second strip beyond grass or a carriageway is not part of this sidewalk.
        const half = edge.widthMetres / 2;
        for (let i = 0; i <= Math.ceil(this.length * 2); i++) {
            const center = this.pose(i / 2);
            const reach = (sign: number) => {
                let last = 0;
                for (let d = 0; d <= 2.45; d += 0.15) {
                    const x = center.x + Math.cos(center.yaw) * d * sign;
                    const z = center.z - Math.sin(center.yaw) * d * sign;
                    if (surface(x, z, center.y) === undefined) break;
                    last = d;
                }
                // The exported routes already include crossings and intentionally small seams.
                return Math.max(last, half);
            };
            this.pavedWidths.push([-reach(-1), reach(1)]);
        }
    }

    // Only the shared public pavement is wide enough to yield. Sample it on
    // demand instead of scanning every part of all 34 visits at startup.
    private widthAt(row: number): Bounds | undefined {
        if (!this.canStepAside || !this.surface || row < 0 || row > Math.ceil(this.length * 2)) return this.pavedWidths[row];
        if (this.pavedWidths[row]) return this.pavedWidths[row];
        const at = row / 2;
        const center = this.pose(at);
        const ground = this.surface;
        if (!this.canStepAside(center) || this.crossings.some(c => at >= c.start - .60 && at <= c.end + .40))
            return this.pavedWidths[row] = [0,0];
        const reach = (sign: number) => {
            let last = 0;
            for (let d = .16; d <= 1.44; d += .16) {
                const y = ground(center.x + Math.cos(center.yaw) * d * sign,
                    center.z - Math.sin(center.yaw) * d * sign, center.y);
                if (y === undefined || Math.abs(y - center.y) > .085) break;
                last = d;
            }
            return last;
        };
        return this.pavedWidths[row] = [-reach(-1), reach(1)];
    }

    bounds(distance: number, radius: number): Bounds {
        const half = this.edge.kind === 'crosswalk' ? Math.min(0.5, this.edge.widthMetres / 2) : this.edge.widthMetres / 2;
        const row = distance * 2, lower = Math.floor(row), upper = Math.ceil(row);
        const t = row - lower, a = this.widthAt(lower), b = this.widthAt(upper);
        const scale = clip(Math.min(distance, this.length - distance) / 1.65, 0, 1);
        let left = a && b ? a[0] + (b[0] - a[0]) * t : -half;
        let right = a && b ? a[1] + (b[1] - a[1]) * t : half;
        // ChatGPT-assisted: interpolate lookaround probes too. Rounding them to a
        // new half-metre row made a curb approach narrow faster than a body can turn.
        if (a && b) for (const step of lookaroundRows) {
            const from = this.widthAt(lower + step);
            const to = upper === lower ? from : this.widthAt(upper + step);
            if (!from || !to) continue;
            const margin = Math.abs(step) * 0.21;
            left = Math.max(left, from[0] + (to[0] - from[0]) * t - margin);
            right = Math.min(right, from[1] + (to[1] - from[1]) * t + margin);
        }
        // Separate incoming and outgoing foot traffic at nearby opposing curbs.
        const curbReach = (d: number) => 0.59 + 0.09 * d + 0.65 * Math.max(0, d - 1.65);
        const pinch = Math.min(this.startFunnel ? curbReach(distance) : Infinity,
            this.endFunnel ? curbReach(this.length - distance) : Infinity);
        left = Math.max(left, -pinch);
        right = Math.min(right, pinch);
        for (const span of this.crossings) {
            const toCrossing = Math.max(0, span.start - distance, distance - span.end);
            const reach = 0.425 + 0.12 * toCrossing + 0.65 * Math.max(0, toCrossing - 1.3);

            // Keep the proven entry/exit funnels unchanged. Spread the group
            // over the painted half only after the curb, and regroup before landing.
            const depth = Math.min(distance - span.start, span.end - distance);
            const blend = span.band ? clip((depth - 0.9) / 1.3, 0, 1) : 0;
            if (blend) {
                left = Math.max(left, -reach) * (1 - blend) - .5 * blend;
                right = Math.min(right, reach) * (1 - blend) + .9 * blend;
            } else {
                left = Math.max(left, -reach);
                right = Math.min(right, reach);
            }
        }
        const radialMargin = radius + 0.035;
        const rightLimit = Math.max(0, right - radialMargin) * scale;
        if (this.waitingBank) {
            const d = this.length - distance;
            const mouth = this.bankAtEnd ? curbBankShare + (1 - curbBankShare) * clip(d / .20, 0, 1)
                : clip((d - .06) / .36, 0, 1);
            const blend = mouth * clip((bankDepth - d) / .50, 0, 1);
            return [Math.min(0, left + radialMargin) * scale,
                Math.max(rightLimit, (bankReach - radialMargin) * blend)];
        }
        const entryWidth = this.bankAtStart
            ? (bankReach - radialMargin) * curbBankShare * clip(1 - distance / bankTurnDepth, 0, 1) : 0;
        return [Math.min(0, left + radialMargin) * scale, Math.max(rightLimit, entryWidth)];
    }

    pose(distance: number, offset = 0): StreetPose {
        const s = Math.min(this.length, Math.max(0, distance));
        let low = 1, high = this.distances.length - 1;
        while (low < high) {
            const mid = (low + high) >>> 1;
            if (this.distances[mid] < s) low = mid + 1;
            else high = mid;
        }
        const from = this.edge.points[low - 1], to = this.edge.points[low];
        const interval = this.distances[low] - this.distances[low - 1];
        const t = interval > 1e-6 ? (s - this.distances[low - 1]) / interval : 0;
        const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
        const x = from[0] + (to[0] - from[0]) * t + Math.cos(yaw) * offset;
        const y = from[1] + (to[1] - from[1]) * t;
        const z = from[2] + (to[2] - from[2]) * t - Math.sin(yaw) * offset;
        // Roads and marked crossings keep their authored height. Follow the actual
        // paving when stepping sideways on the sidewalk instead of floating above it.
        return { x, y: offset && this.edge.kind === 'sidewalk' ? this.surface?.(x, z, y) ?? y : y, z, yaw };
    }

    project(point: Point, from = 0, to = this.length): { distance: number; error: number } {
        let distance = 0, error = Infinity;
        for (let i = 1; i < this.edge.points.length; i++) {
            const a = this.edge.points[i - 1], b = this.edge.points[i];
            const x = b[0] - a[0], z = b[2] - a[2];
            if (x * x + z * z < 1e-8) continue;
            const start = this.distances[i - 1], end = this.distances[i];
            if (end < from || start > to || end - start < 1e-8) continue;
            const t = clip(((point[0] - a[0]) * x + (point[2] - a[2]) * z) / (x * x + z * z),
                Math.max(0, (from - start) / (end - start)), Math.min(1, (to - start) / (end - start)));
            const d = Math.hypot(point[0] - a[0] - t * x, point[2] - a[2] - t * z);
            if (d >= error) continue;
            error = d;
            distance = this.distances[i - 1] + t * (this.distances[i] - this.distances[i - 1]);
        }
        return { distance, error };
    }
}

export type ParcelArrival = { route: string; distance: number; offset: number };
export type ParcelLanding = { arrival: ParcelArrival; pose: StreetPose };

export interface StreetAgent {
    readonly kind: StreetUser;
    readonly pace: number;
    readonly radius: number;
    readonly halfLength: number;
    readonly side: number;
    edgeId: string;
    distance: number;
    offset: number;
    speed: number;
    yaw: number;
    vx: number;
    vz: number;
    crossing: Crossing | undefined;
    diagnosticMotion?: 'pause-at-destination' | 'waiting-at-crossing' | 'advance' | 'sidestep' | 'no-progress' | 'next-segment-occupied';
}

export class SidewalkTraffic {
    private readonly paths = new Map<string, Footpath>();
    private readonly explicitRoutes = new WeakMap<StreetAgent, ReadonlyMap<string, string>>();
    readonly readyPriorityCrosswalks = new Set<string>();
    private readonly outgoing = new Map<string, Footpath[]>();
    private readonly portalTrips = new Set<string>();
    private readonly portalStops = new Map<string, readonly PortalPause[]>();
    private readonly stops = new WeakMap<StreetAgent, PortalStop[]>();
    private readonly visits = new Map<string, Visit[]>();
    private readonly destinations = new Map<string, Visit>();
    private readonly activeVisits = new Map<StreetAgent, Visit>();
    private readonly streetAfterVisit = new WeakMap<StreetAgent, string>();
    private readonly positions = new Map<StreetAgent, StreetPose>();
    private readonly zebraLandings = new Map<string, Landing>();
    private readonly signaledCrossings: ReadonlySet<string>;
    private readonly reversedZebras = new Map<string, string>();
    private readonly staggeredZebras = new Map<string, string>();
    private readonly yieldingUpperZebras = new Map<string, string>();
    private releaseDirection = new Set<string>();
    private readonly dischargingSidewalk = new Set<StreetAgent>();
    private readonly lowerExits = new WeakMap<StreetAgent, Footpath>();
    private readonly yieldingEastQueue = new Set<StreetAgent>();
    private readonly stalledInCrossing = new WeakMap<StreetAgent, number>();
    private readonly exitFlow = new Set<StreetAgent>();
    private readonly upperDepartures = new WeakMap<StreetAgent, {edge: string, depth: number}>();
    private readonly givingWayToExit = new Set<StreetAgent>();
    private readonly protectedCrossingLanes: CrossingLane[] = [];
    private continuousLowerEntry = false;
    private readonly yieldRequests = new Map<StreetAgent, Landing[]>();
    private readonly greenExitWait = new WeakMap<StreetAgent, { crossing: string; seconds: number }>();
    private readonly greenApproachWait = new WeakMap<StreetAgent, { crossing: string; seconds: number; tick: number }>();
    private approachTick = 0;
    private readonly yieldingTaper = new Set<StreetAgent>();
    private readonly upperBacking = new WeakMap<StreetAgent, { edge: string; id: string; target: number; seconds: number; }>();
    private readonly visualYaws = new WeakMap<StreetAgent, number>();
    private readonly blockedVisitors = new WeakMap<StreetAgent, number>();
    private readonly clearing = new WeakMap<StreetAgent, { id: string; landing: Landing }>();
    private readonly reservedLandings = new Map<StreetAgent, Landing>();
    private parcelGate?: (agent: StreetAgent, here: StreetPose, next: StreetPose) => boolean;
    private parcelRiders: ReadonlySet<StreetAgent> = new Set();
    readonly agents: StreetAgent[] = [];
    readonly occupiedCrosswalks = new Set<string>();

    constructor(network: RoadNetworkData, private readonly mayCross: (edgeId: string) => boolean,
        private readonly surface?: WalkableSurface, private readonly priorityCrossings: ReadonlySet<string> = new Set()) {
        this.signaledCrossings = new Set(network.signalGroups.flatMap(group => group.controlledEdgeIds));
        for (const edge of network.edges) {
            if (edge.mode !== 'pedestrian' || edge.points.length < 2) continue;
            // These audited stage paths are driven with an explicit, centerline-only route.
            // Sampling empty lateral lanes on them would do startup work no actor can use.
            const explicitCenterline = this.priorityCrossings.size > 0 && edge.id.startsWith('edge.walk.s1.');
            const path = new Footpath(edge, explicitCenterline ? undefined : this.surface);
            if (!(path.length > 0)) continue;
            this.paths.set(edge.id, path);
            const exits = this.outgoing.get(edge.from) ?? [];
            exits.push(path);
            this.outgoing.set(edge.from, exits);
        }
        for (const path of this.paths.values()) {
            if (path.edge.kind !== 'crosswalk') continue;
            const exit = this.outgoing.get(path.edge.to)?.[0];
            if (exit?.edge.kind === 'sidewalk') {
                this.zebraLandings.set(path.edge.id, { approach: path.pose(path.length - landingDepth), curb: path.pose(path.length), pavement: exit.pose(landingDepth) });
            }
        }
        const marked = [...this.signaledCrossings].flatMap(id => {
            const path = this.paths.get(id);
            return path?.edge.kind === 'crosswalk' ? [path] : [];
        });
        const coincides = (a: StreetPose, b: StreetPose) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.12;
        for (const zebra of marked) {
            const opposite = marked.find(other => other !== zebra && coincides(zebra.pose(0), other.pose(other.length)) &&
                coincides(zebra.pose(zebra.length), other.pose(0)));
            if (opposite) this.reversedZebras.set(zebra.edge.id, opposite.edge.id);
        }
        const nearCurb = (a: StreetPose, b: StreetPose) =>
            Math.abs(a.y - b.y) < 0.55 && Math.hypot(a.x - b.x, a.z - b.z) < 2;
        const zebras = [...this.zebraLandings.keys()].map(id => this.paths.get(id)!);
        const paired = new Set(zebras.filter(path => zebras.some(other => other !== path &&
            nearCurb(path.pose(0), other.pose(other.length)) &&
            nearCurb(path.pose(path.length), other.pose(0)))).map(path => path.edge.id));
        const [lowerInner, lowerOuter] = lowerAvenue.map(id => this.paths.get(id));
        const eastWaiting = lowerOuter && [...this.paths.values()].find(path =>
            path.edge.kind === 'sidewalk' && path.edge.to === lowerOuter.edge.from);
        if (network.citySha256 === surveyedCity && this.surface && lowerInner && lowerOuter && eastWaiting &&
            lowerAvenue.every(id => paired.has(id) && this.signaledCrossings.has(id))) {
            const ground = this.surface;
            // A short parking bay beside the approach supplies waiting room.
            // Check that it actually narrows afterward; the general solver is
            // preferable on an uninterrupted sidewalk or a different layout.
            const narrowAt = eastWaiting.length - 3.0;
            const center = eastWaiting.pose(narrowAt), shoulder = eastWaiting.pose(narrowAt, bankReach);
            const centerHeight = ground(center.x, center.z, center.y);
            const shoulderHeight = ground(shoulder.x, shoulder.z, shoulder.y);
            const hasApron = centerHeight !== undefined && Math.abs(centerHeight - center.y) < .08 &&
                (shoulderHeight === undefined || Math.abs(shoulderHeight - shoulder.y) >= .08);
            const paved = hasApron && Array.from({ length: 25 }, (_, i) => 0.1 + i * 0.1).every(d => {
                const s = eastWaiting.length - d;
                const center = eastWaiting.pose(s);
                return [.18, .35, .5, bankReach].every(offset => {
                    const p = eastWaiting.pose(s, offset);
                    const y = ground(p.x, p.z, center.y);
                    return y !== undefined && Math.abs(y - center.y) < .08;
                });
            });
            if (paved) {
                eastWaiting.waitingBank = true;
                // Only carry the lane offset over joined, level pavement. If a
                // future export changes the apron, leave the original taper intact.
                const supports = (path: Footpath, at: number) => {
                    const center = path.pose(at);
                    return [.15, .4, .65, bankReach].every(offset => {
                        const p = path.pose(at, offset);
                        const y = ground(p.x, p.z, center.y);
                        return y !== undefined && Math.abs(y - center.y) < .08;
                    });
                };
                const end = eastWaiting.pose(eastWaiting.length), begin = lowerOuter.pose(0);
                this.continuousLowerEntry = Math.hypot(end.x - begin.x, end.y - begin.y, end.z - begin.z) < .025 &&
                    Math.abs(Math.sin(end.yaw - begin.yaw)) < .035 &&
                    [0, .05, .10].every(d => supports(eastWaiting, eastWaiting.length - d)) &&
                    Array.from({ length: 11 }, (_, i) => i * bankTurnDepth / 10).every(d => supports(lowerOuter, d));
                eastWaiting.bankAtEnd = this.continuousLowerEntry;
                lowerOuter.bankAtStart = this.continuousLowerEntry;
                this.staggeredZebras.set(lowerInner.edge.id, lowerOuter.edge.id);
                this.staggeredZebras.set(lowerOuter.edge.id, lowerInner.edge.id);
            }
        }
        // In the surveyed Stage1 scene the upper curbs share receiving pavement.
        // Reuse only the demand to yield, never the lower pair's admission/discharge class.
        const [upperA, upperB] = ['edge.avenue.pedestrian.inner.top', 'edge.avenue.pedestrian.outer.top'];
        if (network.citySha256 === surveyedCity && this.surface && this.priorityCrossings.size === 8 && [upperA, upperB].every(id => paired.has(id) && this.signaledCrossings.has(id))) {
            this.yieldingUpperZebras.set(upperA,upperB);
            this.yieldingUpperZebras.set(upperB,upperA);
        }
        for (const path of this.paths.values()) {
            if (path.edge.kind !== 'sidewalk') continue;
            const next = this.outgoing.get(path.edge.to)?.[0];
            path.endFunnel = next !== undefined && paired.has(next.edge.id);
        }
        for (const zebra of zebras) if (paired.has(zebra.edge.id)) {
            this.outgoing.get(zebra.edge.to)![0].startFunnel = true;
        }
        // Some authored sidewalks pass straight through a junction. Map their signal
        // controls to the parallel marked crossing so the next vehicle phase can wait.
        for (const control of network.controls) {
            const path = this.paths.get(control.edgeId);
            if (!path || path.edge.kind !== 'sidewalk' || control.distanceAlongMetres >= path.length - 0.9) continue;
            const group = network.signalGroups.find(group => group.id === control.signalGroupId);
            let best: Crossing | undefined;
            let bestScore = Infinity;
            for (const id of group?.controlledEdgeIds ?? []) {
                const marked = this.paths.get(id);
                if (!marked || marked.edge.kind !== 'crosswalk') continue;
                const start = path.project(marked.edge.points[0]);
                const end = path.project(marked.edge.points.at(-1)!);
                const score = start.error + end.error + Math.abs(start.distance - control.distanceAlongMetres);
                if (start.error > 1.5 || end.error > 1.5 || end.distance < start.distance + marked.length * 0.65 ||
                    Math.abs(start.distance - control.distanceAlongMetres) > 1.5 || score >= bestScore) continue;
                best = { id, start: start.distance, end: end.distance,
                    landing: { approach: path.pose(end.distance - landingDepth), curb: path.pose(end.distance), pavement: path.pose(end.distance + landingDepth) } };
                bestScore = score;
            }
            if (best) {
                if (network.citySha256 === surveyedCity && this.surface && passesAuditedY55Band(path, best, this.surface))
                    best.band = true;
                path.crossings.push(best);
            }
        }
        for (const path of this.paths.values()) path.crossings.sort((a, b) => a.start - b.start);
    }

    /** A local foot-only trip must stay on connected paving and rejoin without crossing a signal. */
    addDestination({ id, sidewalkId, waypoints, followCenterline }: StreetDestination): boolean {
        const street = this.paths.get(sidewalkId);
        if (!street || street.edge.kind !== 'sidewalk' || this.paths.has(id) || !this.surface || waypoints.length < 2) return false;
        const start = street.project(waypoints[0]), end = street.project(waypoints.at(-1)!);
        if (start.error > 0.1 || end.error > 0.1 || end.distance < start.distance + 0.7 ||
            street.crossings.some(span => start.distance < span.end + 1.5 && end.distance > span.start - 1.5)) return false;
        const points: PossibleVector3[] = [];
        for (let i = 1; i < waypoints.length; i++) {
            const a = waypoints[i - 1], b = waypoints[i];
            const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.16);
            if (!steps) continue;
            for (let k = points.length === 0 ? 0 : 1; k <= steps; k++) {
                const t = k / steps;
                const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
                const y = this.surface(x, z, points.at(-1)?.[1] ?? a[1]);
                if (y === undefined) return false;
                points.push([x, y, z]);
            }
        }
        if (points.length < 2) return false;
        const outing = new Footpath({ id, from: '', to: '', points, kind: 'sidewalk', mode: 'pedestrian',
            widthMetres: followCenterline ? 0 : 0.75 }, followCenterline ? undefined : this.surface);
        const visits = this.visits.get(sidewalkId) ?? [];
        const visit = { at: start.distance, street, outing, returnDistance: end.distance };
        visits.push(visit);
        this.destinations.set(id, visit);
        this.visits.set(sidewalkId, visits.sort((a, b) => a.at - b.at));
        this.paths.set(id, outing);
        return true;
    }

    spawn(edgeId: string, fraction: number, kind: StreetUser, variation: number, accept?: (pose:StreetPose)=>boolean): StreetAgent | undefined {
        const path = this.paths.get(edgeId);
        const destination = this.destinations.get(edgeId);
        if (!path || path.edge.kind !== 'sidewalk' || (kind !== 'walk' && this.portalStops.has(edgeId)) || (destination &&
            (kind !== 'walk' || [...this.activeVisits.values()].includes(destination)))) return;
        const radius = kind === 'scooter' ? 0.34 : 0.26 + 0.07 * variation;
        let distance = path.length * fraction;
        for (const span of path.crossings) {
            if (distance > span.start - 1 && distance < span.end + 1) distance = span.start - 1.4;
        }
        distance = clip(distance, 0, Math.max(0, path.length - 0.6));
        if (this.agents.some(agent => agent.edgeId === edgeId && Math.abs(agent.distance - distance) < 1.25)) return;
        const side = variation * 2 - 1;
        const [left, right] = path.bounds(distance, radius);
        const agent: StreetAgent = {
            kind, edgeId, distance, radius, side,
            pace: kind === 'scooter' ? 2.35 + variation * 0.6 : 0.88 + variation * 0.88,
            halfLength: kind === 'scooter' ? 0.69 : 0.3,
            offset: edgeId.startsWith('edge.walk.s1.') ? 0 : left + (right - left) * (0.12 + 0.76 * variation),
            speed: 0, crossing: undefined, yaw: path.pose(distance).yaw, vx: 0, vz: 0,
        };
        const position = this.pose(agent);
        if ((accept && !accept(position)) || this.parcelGate?.(agent, position, position) || this.agents.some(other => {
            const landing = this.activeLanding(other);
            if (landing && landingClearance(position, agent, landing, other) < 1) return true;
            const there = this.pose(other);
            return Math.abs(there.y - position.y) < 0.5 &&
                Math.hypot(there.x - position.x, there.z - position.z) < agent.radius + other.radius + 0.19;
        })) return;
        this.agents.push(agent);
        if (destination) this.activeVisits.set(agent, destination);
        const pauses = this.portalStops.get(edgeId)?.filter(({ at }) => at > distance);
        if (pauses?.length) this.stops.set(agent, pauses.map(({ at, seconds }) => ({ at, remaining: seconds })));
        return agent;
    }

    remove(agent: StreetAgent): void {
        const index = this.agents.indexOf(agent);
        if (index < 0) return;
        this.agents.splice(index, 1);
        this.activeVisits.delete(agent);
        this.positions.delete(agent);
        this.clearing.delete(agent);
        this.reservedLandings.delete(agent);
        this.updateOccupancy();
    }

    // Register a terminal trip in the same actor/avoidance simulation without giving the
    // local circuit new arbitrary exits or adding a second copy of any zebra (ChatGPT-assisted).
    addPortalTrip(edge: RoadEdge, crossings: readonly PortalCrossing[] = [],
        haltAt?: number | readonly PortalPause[]): boolean {
        if (edge.mode !== 'pedestrian' || edge.kind !== 'sidewalk' || edge.widthMetres !== 0 ||
            edge.points.length < 2 || this.paths.has(edge.id) || this.outgoing.has(edge.to)) return false;
        const authored = new Footpath(edge);
        if (!Number.isFinite(authored.length) || authored.length < 2) return false;
        // Reuse the existing directional lanes where an authored sidewalk already
        // crosses this zebra. Blend to the lane inside the marked approaches.
        // New interior and park paths stay on the surveyed centerline.
        const shifts: { start: number; end: number; dx: number; dz: number }[] = [];
        for (const span of crossings) {
            const local = [...this.paths.values()].find(p => !this.portalTrips.has(p.edge.id) &&
                p.crossings.some(s => s.id === span.id));
            const lane = local?.crossings.find(s => s.id === span.id);
            if (!local || !lane) continue;
            const matched = local.pose(lane.start), original = authored.pose(span.start);
            const dx = matched.x - original.x, dz = matched.z - original.z;
            if (Math.hypot(dx, dz) <= 0.65) shifts.push({ start: span.start, end: span.end, dx, dz });
        }
        const realSidewalks = haltAt === undefined ? [] : [...this.paths.values()].filter(p =>
            p.edge.kind === 'sidewalk' && !this.portalTrips.has(p.edge.id) && !this.destinations.has(p.edge.id));
        const points = shifts.length ? edge.points.map(([x,y,z], i) => {
            const s = authored.distances[i];
            for (const shift of shifts) {
                const blend = clip(1 - Math.max(0, shift.start - s, s - shift.end) / 2.7, 0, 1);
                if (blend) { x += shift.dx * blend; z += shift.dz * blend; }
            }
            return [x,y,z] as PossibleVector3;
        }) : edge.points;
        const path = haltAt === undefined ? authored : new Footpath({ ...edge, points }, this.surface, pose =>
            realSidewalks.some(sidewalk => {
                const { distance, error } = sidewalk.project([pose.x, pose.y, pose.z]);
                return error < .95 && Math.abs(sidewalk.pose(distance).y - pose.y) < .07;
            }));
        const positionAt = (metres: number): number => {
            const index = authored.distances.findIndex(s => s >= metres - 1e-6);
            return index >= 0 ? path.distances[index] : NaN;
        };
        // Reuse the actual signal and vehicle occupancy IDs.
        let lastEnd = 0;
        for (const span of crossings) {
            const road = this.paths.get(span.id);
            if (road?.edge.kind !== 'crosswalk' || !this.signaledCrossings.has(span.id) ||
                !Number.isFinite(span.start) || !Number.isFinite(span.end) ||
                span.start < lastEnd + landingDepth || span.end <= span.start || span.end + landingDepth > authored.length) return false;
            const entry = authored.pose(span.start), endOfZebra = authored.pose(span.end);
            const matches = (a: StreetPose, b: StreetPose) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.15;
            if (!matches(entry, road.pose(0)) || !matches(endOfZebra, road.pose(road.length))) return false;
            const start = positionAt(span.start), end = positionAt(span.end);
            path.crossings.push({ id: span.id, start, end, landing: { approach: path.pose(end - landingDepth),
                curb: path.pose(end), pavement: path.pose(end + landingDepth) } });
            lastEnd = span.end;
        }
        if (haltAt !== undefined) {
            const pauses = typeof haltAt === 'number' ? [{ at: haltAt, seconds: 1.2 }] : haltAt;
            const stops: PortalPause[] = [];
            if (!pauses.length) return false;
            for (const { at, seconds } of pauses) {
                const stop = positionAt(at);
                if (!Number.isFinite(stop) || !Number.isFinite(seconds) || seconds <= 0 ||
                    stop <= (stops.at(-1)?.at ?? 0) || stop >= path.length || path.crossings.some(({start,end}) =>
                        stop >= start - landingDepth && stop <= end + landingDepth)) return false;
                stops.push({ at: stop, seconds });
            }
            this.portalStops.set(edge.id, stops);
        }
        this.paths.set(edge.id, path);
        this.portalTrips.add(edge.id);
        return true;
    }

    setParcelGate(gate?: (agent: StreetAgent, here: StreetPose, next: StreetPose) => boolean): void {
        this.parcelGate = gate;
    }

    setParcelRiders(riders: ReadonlySet<StreetAgent> = new Set()): void {
        this.parcelRiders = riders;
        for (const agent of riders) agent.speed = agent.vx = agent.vz = 0;
    }

    canBoardParcel(agent: StreetAgent): boolean {
        return !agent.crossing && !this.clearing.has(agent) && this.paths.get(agent.edgeId)?.edge.kind === 'sidewalk';
    }

    /** Rejoin an audited exit, not the old route at a different world position. */
    planCityParcelLanding(agent: StreetAgent, point: StreetPoint, valid: (pose: StreetPose) => boolean,
        reserved: (pose: StreetPose) => boolean, maxError: number, portalOnly: boolean): ParcelLanding | undefined {
        let result: ParcelLanding | undefined, best = Infinity;
        for (const [id, path] of this.paths) {
            if (path.edge.kind !== 'sidewalk' || this.destinations.has(id)) continue;
            const portal = id.startsWith('trip:visit:');
            if (portal ? agent.kind !== 'walk' : portalOnly || this.portalTrips.has(id) || id.startsWith('edge.walk.s1.')) continue;
            const from = portal ? (this.portalStops.get(id)?.[0]?.at ?? path.length) + .015 : 0;
            const to = Math.min(path.length - .85, portal ? from + 16 : Infinity);
            if (to <= from) continue;
            const near = path.project(point, from, to);
            if (near.error > maxError) continue;
            for (const delta of [0, .74, -.74, 1.5, -1.5, 2.4, -2.4, 3.4, -3.4]) {
                const distance = clip(near.distance + delta, from, to);
                if (path.crossings.some(span => distance >= span.start - 1.1 && distance <= span.end + 1.1)) continue;
                const center = path.pose(distance);
                const [lo, hi] = path.bounds(distance, agent.radius);
                const lateral = (point[0] - center.x) * Math.cos(center.yaw) - (point[2] - center.z) * Math.sin(center.yaw);
                const offset = clip(lateral, lo, hi);
                const pose = path.pose(distance, offset);
                const error = Math.hypot(pose.x - point[0], pose.z - point[2]);
                const score = error + (portal ? 0 : .4);
                if (error > maxError || score >= best || !valid(pose) || reserved(pose)) continue;
                best = score;
                result = { arrival: { route: id, distance, offset }, pose };
            }
        }
        return result;
    }

    planParcelArrival(agent: StreetAgent, point: StreetPoint, target: string): ParcelArrival | undefined {
        const source = this.portalStops.get(agent.edgeId)?.[0];
        if (!source || agent.crossing || this.clearing.has(agent) || !agent.edgeId.startsWith('trip:visit:')) return;
        const pastStop = agent.distance > source.at + .005;
        let best: ParcelArrival | undefined, bestError = Infinity;
        for (const [id, stops] of this.portalStops) {
            if (!id.startsWith('trip:visit:') || !id.includes(':' + target + ':')) continue;
            const path = this.paths.get(id)!;
            const at = stops[0]!.at;
            const near = path.project(point, pastStop ? at : 0, pastStop ? path.length : at);
            if (near.error > .34 || near.error >= bestError ||
                path.crossings.some(span => near.distance >= span.start - 1 && near.distance <= span.end + 1)) continue;
            const center = path.pose(near.distance);
            if (Math.abs(center.y - point[1]) > .28) continue;
            // Keep the rider on the original side of the door approach where possible.
            const offset = (point[0] - center.x) * Math.cos(center.yaw) - (point[2] - center.z) * Math.sin(center.yaw);
            const [left, right] = path.bounds(near.distance, agent.radius);
            best = { route: id, distance: near.distance, offset: clip(offset, left, right) };
            bestError = near.error;
        }
        return best;
    }

    applyParcelArrival(agent: StreetAgent, arrival: ParcelArrival, yaw?: number): void {
        agent.edgeId = arrival.route;
        agent.distance = arrival.distance;
        agent.offset = arrival.offset;
        agent.speed = agent.vx = agent.vz = 0;
        if (yaw !== undefined) {
            agent.yaw = yaw;
            this.visualYaws.set(agent, yaw);
            this.explicitRoutes.delete(agent);
            this.upperDepartures.delete(agent);
            this.lowerExits.delete(agent);
            this.upperBacking.delete(agent);
            this.reservedLandings.delete(agent);
        }
        this.activeVisits.delete(agent);
        this.streetAfterVisit.delete(agent);
        this.blockedVisitors.delete(agent);
        const stops = this.portalStops.get(arrival.route)?.filter(({ at }) => at > arrival.distance + .001);
        if (stops?.length) this.stops.set(agent, stops.map(({ at, seconds }) => ({ at, remaining: seconds })));
        else this.stops.delete(agent);
        this.positions.delete(agent);
    }

    finishedPortalTrip(agent: StreetAgent): boolean {
        return !this.parcelRiders.has(agent) && this.portalTrips.has(agent.edgeId) && agent.distance >= this.paths.get(agent.edgeId)!.length;
    }
    pose(agent: StreetAgent): StreetPose {
        return { ...this.paths.get(agent.edgeId)!.pose(agent.distance, agent.offset), yaw: agent.yaw };
    }

    renderPose(agent: StreetAgent): StreetPose {
        const pose = this.pose(agent);
        return { ...pose, yaw: this.visualYaws.get(agent) ?? pose.yaw };
    }

    setDirectedRoute(agent: StreetAgent, ids: readonly string[], repeat = false): boolean {
        if (ids.length < 2 || ids[0] !== agent.edgeId || new Set(ids).size !== ids.length) return false;
        const nextById = new Map<string, string>();
        for (let i = 0; i < ids.length - (repeat ? 0 : 1); i++) {
            const from = this.paths.get(ids[i]), to = this.paths.get(ids[(i + 1) % ids.length]);
            if (!from || !to || from.edge.to !== to.edge.from) return false;
            const a = from.pose(from.length), b = to.pose(0);
            if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > .05) return false;
            nextById.set(from.edge.id, to.edge.id);
        }
        nextById.set(ids.at(-1)!, repeat ? ids[0] : '');
        this.explicitRoutes.set(agent, nextById);
        return true;
    }

    private nextForAgent(path: Footpath, agent: StreetAgent): Footpath | undefined {
        const choices = this.explicitRoutes.get(agent);
        if (choices) {
            const explicit = choices.get(path.edge.id);
            return explicit ? this.paths.get(explicit) : undefined;
        }
        // New stage edges need a checked choice, not whichever edge was exported first.
        return this.outgoing.get(path.edge.to)?.find(next =>
            !this.priorityCrossings.has(next.edge.id) && !next.edge.id.startsWith('edge.walk.s1.'));
    }

    // Keep the reservation on the actual route, including an apron shorter than the clearance distance.
    // Developed with ChatGPT assistance.
    private exitPose(path: Footpath, agent: StreetAgent, distance: number, exact = false): StreetPose | undefined {
        let exit = this.nextForAgent(path, agent);
        let last: StreetPose | undefined;
        let seen: Set<string> | undefined;
        while (exit?.edge.kind === 'sidewalk' && !seen?.has(exit.edge.id)) {
            if (distance <= exit.length) return exit.pose(distance);
            (seen ??= new Set()).add(exit.edge.id);
            last = exit.pose(exit.length);
            distance -= exit.length;
            exit = this.nextForAgent(exit, agent);
        }
        return exact ? undefined : last;
    }

    private landingForAgent(path: Footpath, agent: StreetAgent): Landing | undefined {
        if (!this.priorityCrossings.has(path.edge.id)) return this.zebraLandings.get(path.edge.id);
        const pavement = this.exitPose(path, agent, landingDepth, true);
        if (!pavement) return undefined;
        return { approach: path.pose(path.length - landingDepth), curb: path.pose(path.length), pavement };
    }

    readonly waitingCrosswalks = new Set<string>();

    update(delta: number): void {
        if (!(delta > 0) || !Number.isFinite(delta)) return;
        this.waitingCrosswalks.clear();
        this.readyPriorityCrosswalks.clear();
        // Don't teleport through a corner or a red light after a long browser stall.
        const step = Math.min(delta, 0.12);
        this.positions.clear();
        this.reservedLandings.clear();
        this.yieldRequests.clear();
        for (const agent of this.agents) {
            this.positions.set(agent, this.pose(agent));
            this.updateLanding(agent);
            // A stalled return from a project can pin the street queue on
            // both sides of a marked crossing. Request room on the sidewalk,
            // without giving anyone access to the road on red.
            const visit = this.activeVisits.get(agent);
            if (visit && this.priorityCrossings.size > 0 && visit.outing.edge.widthMetres === 0 &&
                !agent.crossing && !this.clearing.has(agent) && visit.outing.length - agent.distance <= 1.25 && (this.blockedVisitors.get(agent) ?? 0) > .5) {
                const green = visit.street.crossings.some(span => span.start >= visit.returnDistance &&
                    span.start - visit.returnDistance < 2.7 && this.mayCross(span.id));
                if (green) this.yieldRequests.set(agent, [{
                    approach: visit.outing.pose(agent.distance, agent.offset),
                    curb: visit.street.pose(visit.returnDistance),
                    pavement: visit.street.pose(visit.returnDistance + .78),
                }]);
            }
            if (!this.portalStops.has(agent.edgeId)) continue;
            const path = this.paths.get(agent.edgeId)!;
            const s = agent.distance;
            const crossing = agent.crossing ?? path.crossings.find(span => span.start >= s && span.start - s < 1.8);
            const requests = crossing ? [crossing.landing] : [];
            const stop = this.stops.get(agent)?.[0];
            let extra = Math.min(s + 1.5, path.length);
            if (crossing) extra = Math.min(extra, crossing.start - 0.36);
            if (!agent.crossing && (this.blockedVisitors.get(agent) ?? 0) > 0.5 && extra - s > .28 && (!stop || stop.at - s > .12)) {
                requests.push({ approach: path.pose(s), curb: path.pose((s + extra) / 2), pavement: path.pose(extra) });
            }
            if (requests.length) this.yieldRequests.set(agent, requests);
        }
        this.requestOpenCrossingExits(step);
        this.requestOpenCrossingApproaches(step);
        this.requestRoomForLowerExits();
        this.prepareEastReceivingLane();
        this.prepareCrossingDischarge(step);
        const ordered = [...this.agents].sort((a, b) => {
            const backA = this.yieldingEastQueue.has(a) || this.givingWayToExit.has(a) || this.yieldingTaper.has(a);
            const backB = this.yieldingEastQueue.has(b) || this.givingWayToExit.has(b) || this.yieldingTaper.has(b);
            // The tail makes space first; otherwise every safe backstep could
            // be rejected by the stationary walker directly behind it.
            if (backA && backB) return a.distance - b.distance;
            return Number(backB) - Number(backA) ||
                Number(this.reservedLandings.has(b)) - Number(this.reservedLandings.has(a)) || b.distance - a.distance;
        });
        for (const agent of ordered) {
            if (this.parcelRiders.has(agent)) continue;
            this.move(agent, step);
            this.positions.set(agent, this.pose(agent));
            this.updateLanding(agent);
            if (this.portalStops.has(agent.edgeId) || this.activeVisits.has(agent))
                this.blockedVisitors.set(agent, agent.speed < .15 ? Math.min(2, (this.blockedVisitors.get(agent) ?? 0) + step) : 0);
            else this.blockedVisitors.delete(agent);
        }
        this.updateOccupancy();
    }

    /** Protect the actual exit lane, then clear it if an admitted walker is pinned. */
    private prepareCrossingDischarge(step: number): void {
        this.exitFlow.clear();
        this.givingWayToExit.clear();
        this.protectedCrossingLanes.length = 0;
        for (const agent of this.agents) {
            const claim = this.upperDepartures.get(agent);
            if (!claim) continue;
            if (claim.edge !== agent.edgeId || agent.distance >= claim.depth) this.upperDepartures.delete(agent);
            else this.exitFlow.add(agent);
        }
        const front = new Map<string, { actor: StreetAgent; path: Footpath; end: number; blocked: boolean }>();
        for (const actor of this.agents) {
            const path = this.paths.get(actor.edgeId)!;
            const span = actor.crossing;
            const id = span?.id ?? (path.edge.kind === 'crosswalk' ? path.edge.id : undefined);
            const end = span?.end ?? path.length;
            if (!id || this.staggeredZebras.has(id) || actor.distance < (span?.start ?? 0) + .4 ||
                end - actor.distance > 4.25) {
                this.stalledInCrossing.delete(actor);
                continue;
            }
            const stalled = this.stalledInCrossing.get(actor) ?? 0;
            this.stalledInCrossing.set(actor, actor.speed < .30 ? Math.min(.6, stalled + step) : Math.max(0, stalled - step));
            const key = path.edge.id + '|' + id;
            if ((front.get(key)?.actor.distance ?? -Infinity) < actor.distance)
                front.set(key, { actor, path, end, blocked: stalled >= .19 });
        }

        for (const { actor, path, end, blocked } of front.values()) {
            const s = actor.distance, next = this.nextForAgent(path, actor);
            const separate = path.edge.kind === 'crosswalk';
            const here = this.positions.get(actor)!;
            const ahead = path.pose(Math.min(end, s + 1), actor.offset * .70);
            const curb = path.pose(end);
            const exitAt = (distance: number) => separate ? this.exitPose(path, actor, distance) ?? curb : path.pose(end + distance);
            const sections = [
                { approach: here, curb: ahead, pavement: curb },
                { approach: s < end - .1 ? curb : here, curb: exitAt(1.15), pavement: exitAt(2.5) },
            ];
            // A side trip can cut across the approach to a painted lane even
            // when its own signal is farther along its route.
            this.protectedCrossingLanes.push({ entrant: actor, sections });
            if (!blocked) continue;
            this.yieldRequests.set(actor, sections);
            const retreats: { head: StreetAgent; incoming: Footpath }[] = [];
            for (const [other, pose] of this.positions) {
                if (other === actor || other.crossing || this.exitFlow.has(other)) continue;
                const incoming = this.paths.get(other.edgeId)!;
                const nextIn = this.nextForAgent(incoming, other);
                const approaching = nextIn?.edge.kind === 'crosswalk' && incoming.length - other.distance < 3.25;
                const visitor = this.portalStops.has(other.edgeId) || (this.yieldingUpperZebras.has(path.edge.id) && this.activeVisits.has(other));
                if (!visitor && !approaching) continue;
                const clearance = Math.min(...sections.map(l => landingClearance(pose, other, l, actor)));
                if (clearance >= 1.4) continue;
                this.givingWayToExit.add(other);
                this.yieldRequests.delete(other);
                if (approaching && !visitor) retreats.push({ head: other, incoming });
            }
            // Let the followers behind a waiting blocker make room first too.
            for (const { head, incoming } of retreats) for (const follower of this.agents) {
                if (follower.edgeId === incoming.edge.id && !follower.crossing &&
                    follower.distance <= head.distance && head.distance - follower.distance < 4.5) {
                    this.givingWayToExit.add(follower);
                    this.yieldRequests.delete(follower);
                }
            }
            for (const other of this.agents) {
                if (other === actor) continue;
                if ((!separate && other.edgeId === path.edge.id && other.distance > s && other.distance < end + 4) ||
                    (separate && next && other.edgeId === next.edge.id && other.distance < 4)) this.exitFlow.add(other);
            }
        }
    }

    /** Clear the receiving sidewalk both before entry and while the group is crossing. */
    private prepareEastReceivingLane(): void {
        this.yieldingEastQueue.clear();
        if (!this.continuousLowerEntry) return;
        const id = lowerAvenue[0], crossing = this.paths.get(id)!;
        const requesting = [...this.yieldRequests].some(([lead, landings]) =>
            lead.edgeId === 'edge.avenue.pedestrian.inner.west' && landings.length > 1);
        const usingExit = this.agents.some(agent => agent.crossing?.id === id || agent.edgeId === id ||
            this.lowerExits.get(agent)?.edge.from === crossing.edge.to);
        if (!requesting && !usingExit) return;
        for (const [agent, pose] of this.positions) {
            const path = this.paths.get(agent.edgeId)!;
            if (!path.waitingBank || agent.crossing) continue;
            const toCurb = path.length - agent.distance;
            // Keep the surveyed exit and the connected queue clear. Actors at
            // the head of the opposite stripe are outside this pocket.
            if (toCurb > 2.25 && toCurb < 7.5 && pose.x < 6.3) this.yieldingEastQueue.add(agent);
        }
    }

    /** The lane must keep flowing past the bend, not stop immediately after leaving the stripe. */
    private requestRoomForLowerExits(): void {
        if (!this.staggeredZebras.size) return;
        for (const agent of this.agents) {
            const path = this.paths.get(agent.edgeId)!;
            const far = this.lowerExits.get(agent);
            if (far && (far !== path || agent.distance > lowerExitDepth)) this.lowerExits.delete(agent);
            if (this.staggeredZebras.has(path.edge.id) && path.length - agent.distance < 2.4) {
                const exit = this.outgoing.get(path.edge.to)?.[0];
                if (exit) this.yieldRequests.set(agent, [
                    { approach: path.pose(agent.distance), curb: path.pose(path.length), pavement: exit.pose(1) },
                    { approach: exit.pose(.9), curb: exit.pose(1.8), pavement: exit.pose(3) },
                ]);
            } else if (far === path && agent.distance < lowerExitDepth) {
                const s = agent.distance;
                this.yieldRequests.set(agent, [{ approach: path.pose(s), curb: path.pose(s + .6),
                    pavement: path.pose(s + 1.34) }]);
            }
        }
    }

    /** ChatGPT-assisted: opposing sidewalk queues can block both directions of one zebra. */
    private requestOpenCrossingExits(step: number): void {
        const selected = new Map<string, { agent: StreetAgent; landing: Landing; remaining: number; opposite?: string }>();
        for (const agent of this.agents) {
            const path = this.paths.get(agent.edgeId)!;
            if (agent.crossing || this.clearing.has(agent) || path.edge.kind !== 'sidewalk' || this.portalStops.has(agent.edgeId)) {
                this.greenExitWait.delete(agent);
                continue;
            }
            const marked = path.crossings.find(c => c.start >= agent.distance && c.start - agent.distance <= 1.1);
            const next = this.outgoing.get(path.edge.to)?.[0];
            const crossing = marked?.id ?? (next?.edge.kind === 'crosswalk' ? next.edge.id : undefined);
            const remaining = (marked?.start ?? path.length) - agent.distance;
            // Pair only the same marked zebra, either exactly reversible or
            // the separately surveyed staggered curb turns of the lower avenue.
            const exact = crossing !== undefined && this.reversedZebras.has(crossing);
            const opposite = crossing ? this.staggeredZebras.get(crossing) ?? this.yieldingUpperZebras.get(crossing) : undefined;
            const delay = exact ? .30 : .60;
            if (!crossing || (!exact && !opposite) || !this.signaledCrossings.has(crossing) ||
                remaining > agent.halfLength + 0.21 || !this.mayCross(crossing)) {
                this.greenExitWait.delete(agent);
                continue;
            }
            const landing = marked?.landing ?? this.zebraLandings.get(crossing);
            if (!landing) continue;
            const previous = this.greenExitWait.get(agent);
            const waited = previous?.crossing === crossing ? previous.seconds : 0;
            // Keep a small margin until entry commits; do not flicker requests
            // when a sidestep just reaches the minimum safe clearance.
            const threshold = waited >= delay ? 1.1 : 1;
            let blocked = false;
            for (const [other, position] of this.positions) {
                if (other !== agent && (exact || !this.reservedLandings.has(other)) &&
                    landingClearance(position, other, landing, agent) < threshold) {
                    blocked = true;
                    break;
                }
            }
            if (!blocked) {
                this.greenExitWait.delete(agent);
                continue;
            }
            const seconds = Math.min(delay + step, waited + step);
            this.greenExitWait.set(agent, { crossing, seconds });
            if (seconds >= delay && (selected.get(crossing)?.remaining ?? Infinity) > remaining) {
                selected.set(crossing, { agent, landing, remaining, opposite });
            }
        }
        // One lead request per direction. It changes sidewalk steering only;
        // canEnter still requires a green signal and a genuinely clear landing.
        this.dischargingSidewalk.clear();
        const nowReleasing = new Set<string>();
        const blockers = (agent: StreetAgent, landing: Landing) =>
            [...this.positions].filter(([other, p]) => other !== agent && landingClearance(p, other, landing, agent) < 1).length;
        for (const [id, { agent, landing, opposite }] of selected) {
            if (!opposite) {
                this.yieldRequests.set(agent, [landing]);
                continue;
            }
            // Lock the direction while both approaches ask for the same pavement.
            // Otherwise the two sets of actors can undo each other's sidesteps.
            if (this.releaseDirection.has(opposite) && !this.releaseDirection.has(id)) continue;
            const reverse = selected.get(opposite);
            if (reverse && !this.releaseDirection.has(id)) {
                const ours = blockers(agent, landing), theirs = blockers(reverse.agent, reverse.landing);
                if (ours > theirs || (ours === theirs && id > opposite)) continue;
            }
            nowReleasing.add(id);
            const across = this.paths.get(id)!;
            const exit = this.outgoing.get(across.edge.to)?.[0];
            if (exit?.edge.kind === 'sidewalk') {
                for (const other of this.agents) {
                    if (other !== agent && other.edgeId === exit.edge.id && other.distance <= 7)
                        this.dischargingSidewalk.add(other);
                }
                this.yieldRequests.set(agent, [landing, { approach: exit.pose(1.15), curb: exit.pose(2.4), pavement: exit.pose(4) }]);
            } else this.yieldRequests.set(agent, [landing]);
        }
        this.releaseDirection = nowReleasing;
    }

    /** ChatGPT-assisted: let the front actor reach a green curb when a taper pins the queue. */
    private requestOpenCrossingApproaches(step: number): void {
        const tick = ++this.approachTick;
        this.yieldingTaper.clear();
        for (const agent of this.agents) {
            const back = this.upperBacking.get(agent);
            if (!back) continue;
            if (agent.edgeId !== back.edge || agent.crossing || this.clearing.has(agent)) { this.upperBacking.delete(agent); continue; }
            back.seconds = Math.max(0, back.seconds - step);
            if (back.seconds > 0 && this.mayCross(back.id) && agent.distance > back.target) this.yieldingTaper.add(agent);
        }
        const leaders = new Map<string, { agent: StreetAgent; path: Footpath; span: Crossing; remaining: number }>();
        for (const agent of this.agents) {
            const path = this.paths.get(agent.edgeId)!;
            if (agent.crossing || this.clearing.has(agent) || path.edge.kind !== 'sidewalk' || this.portalStops.has(agent.edgeId)) continue;
            const nearMark = path.crossings.find(c => c.start >= agent.distance && c.start - agent.distance <= 2.45 &&
                this.reversedZebras.has(c.id) && this.mayCross(c.id));
            const outbound = !nearMark && this.yieldingUpperZebras.size && path.length - agent.distance <= 3.2
                ? this.nextForAgent(path, agent) : undefined;
            const upper = outbound && this.yieldingUpperZebras.has(outbound.edge.id) &&
                path.length - agent.distance <= 3.2 ? this.zebraLandings.get(outbound.edge.id) : undefined;
            const span = nearMark ?? (upper && outbound && this.canEnter(agent, outbound.edge.id, upper)
                ? { id: outbound.edge.id, start: path.length, end: path.length, landing: upper } : undefined);
            if (!span) continue;
            const remaining = span.start - agent.distance;
            if (remaining < agent.halfLength + 0.55) continue;
            if ((leaders.get(span.id)?.remaining ?? Infinity) > remaining) leaders.set(span.id, { agent, path, span, remaining });
        }
        for (const { agent, path, span } of leaders.values()) {
            if (agent.speed > 0.20) continue;
            const position = agent.distance;
            const end = Math.min(position + 1.25, span.start - agent.halfLength - 0.32);
            // A long scooter leaves less usable space in the audited east taper.
            const eastScooter = span.band && span.id === 'edge.y55.crosswalk.E.0' && agent.kind === 'scooter';
            if (end - position < (eastScooter ? 0.28 : 0.40)) continue;
            // Keep the entire request on the near pavement, clear of the curb.
            const lane = (distance: number) => {
                if (!this.yieldingUpperZebras.has(span.id)) return path.pose(distance);
                const [lo, hi] = path.bounds(distance, agent.radius);
                return path.pose(distance, clip(agent.offset, lo, hi));
            };
            const approach = { approach: lane(position), curb: lane((position + end) / 2), pavement: lane(end) };
            let blocked = false;
            for (const [other, pose] of this.positions) {
                if (other !== agent && !this.reservedLandings.has(other) && landingClearance(pose, other, approach, agent) < 1.02) {
                    blocked = true;
                    break;
                }
            }
            if (!blocked) continue;
            const previous = this.greenApproachWait.get(agent);
            const delay = eastScooter ? 1.5 : .45;
            const seconds = Math.min(delay + .1, (previous?.crossing === span.id && previous.tick === tick - 1 ? previous.seconds : 0) + step);
            this.greenApproachWait.set(agent, { crossing: span.id, seconds, tick });
            if (seconds >= delay) {
                this.yieldRequests.set(agent, [approach]);
                // A short retreat gives both squeezed sidewalk users room to pass.
                // Limit it to one attempt per approach; never sweep a settled queue.
                if (this.yieldingUpperZebras.has(span.id) && !this.upperBacking.has(agent) && span.start - position < 3.2 && span.start - position > 1.8) {
                    this.upperBacking.set(agent, { edge: agent.edgeId, id: span.id, target: Math.max(0, agent.distance - .62), seconds: 2.4 });
                    this.yieldingTaper.add(agent);
                }
                // The matching E.0 and W.0 curb tapers can wedge two bodies side by side
                // even with a clear far exit. Let the following part of this
                // queue make a short backstep first; never reserve the street
                // or alter either body clearance or authored pavement.
                if ((span.id === 'edge.y55.crosswalk.W.0' || eastScooter) &&
                    this.canEnter(agent, span.id, span.landing)) {
                    const neighbor = this.agents.find(other => other !== agent && other.edgeId === agent.edgeId &&
                        !other.crossing && !this.clearing.has(other) && other.speed <= .19 &&
                        other.distance <= agent.distance && agent.distance - other.distance < .35 &&
                        Math.abs(other.offset - agent.offset) < other.radius + agent.radius + .16 &&
                        Math.abs(other.offset - agent.offset) > .33);
                    if (neighbor) for (const other of this.agents) {
                        if (other !== agent && !other.crossing && !this.clearing.has(other) && other.edgeId === agent.edgeId &&
                            other.distance <= neighbor.distance && other.distance > neighbor.distance - 4) this.yieldingTaper.add(other);
                    }
                }
            }
        }
    }

    private activeLanding(agent: StreetAgent): Landing | undefined {
        return agent.crossing?.landing ?? this.clearing.get(agent)?.landing ?? this.landingForAgent(this.paths.get(agent.edgeId)!, agent);
    }

    private updateLanding(agent: StreetAgent): void {
        const landing = this.activeLanding(agent);
        if (landing) this.reservedLandings.set(agent, landing);
        else this.reservedLandings.delete(agent);
    }

    private canEnter(agent: StreetAgent, edge: string, landing: Landing | undefined): boolean {
        if (!landing || !this.mayCross(edge)) return false;
        const reverse = this.reversedZebras.get(edge);
        if (this.staggeredZebras.has(edge)) {
            const end = this.paths.get(edge)!.edge.to;
            const receivingId = this.outgoing.get(end)?.[0]?.edge.id;
            // Apply backpressure only when pedestrians were already occupying
            // the receiving sidewalk; an empty exit can take a wider platoon.
            const backedUp = this.agents.filter(other => other.edgeId === receivingId &&
                other.distance < 4 && !this.lowerExits.has(other)).length >= 2;
            let reserved = 0;
            for (const other of this.agents) {
                if (other === agent) continue;
                if (other.edgeId === edge || other.crossing?.id === edge || this.lowerExits.get(other)?.edge.from === end) {
                    if (++reserved >= lowerPlatoonSize && (backedUp || this.continuousLowerEntry)) return false;
                }
            }
        }
        for (const [other, position] of this.positions) {
            // A visitor may turn across the other lane after clearing the curb.
            // Do not start an opposing crossing until this visitor has cleared.
            if (reverse && (this.portalStops.has(agent.edgeId) || this.portalStops.has(other.edgeId)) &&
                other !== agent && other.crossing?.id === reverse) return false;
            if (other !== agent && landingClearance(position, other, landing, agent) < 1) return false;
        }
        return true;
    }

    private updateOccupancy(): void {
        this.occupiedCrosswalks.clear();
        for (const agent of this.agents) {
            const clearing = this.clearing.get(agent);
            if (agent.crossing) this.occupiedCrosswalks.add(agent.crossing.id);
            else if (clearing) this.occupiedCrosswalks.add(clearing.id);
            else if (this.paths.get(agent.edgeId)!.edge.kind === 'crosswalk') this.occupiedCrosswalks.add(agent.edgeId);
        }
    }

    private move(agent: StreetAgent, delta: number): void {
        const path = this.paths.get(agent.edgeId)!;
        const start = agent.distance;
        if (this.parcelGate && !agent.crossing && !this.clearing.has(agent)) {
            const here = this.positions.get(agent)!;
            const ahead = path.pose(Math.min(path.length, start + .22 + 2 * agent.pace * delta), agent.offset);
            if (this.parcelGate(agent, here, ahead)) {
                agent.speed = agent.vx = agent.vz = 0;
                return;
            }
        }
        const next = this.nextForAgent(path, agent);
        const active = this.activeVisits.get(agent);
        const clearing = this.clearing.get(agent);
        const committed = !!agent.crossing || path.edge.kind === 'crosswalk' || !!clearing;
        const visit = agent.kind === 'walk' && !committed && !active && this.streetAfterVisit.get(agent) !== path.edge.id
            ? this.visits.get(path.edge.id)?.find(v => v.at >= start && (agent.side < 0.45 || agent.side > 0.84) &&
                (v.at - start > 0.2 || Math.abs(agent.offset) < 0.18) &&
                ![...this.activeVisits.values()].includes(v))
            : undefined;
        const stop = this.stops.get(agent)?.[0];
        if (stop && start >= stop.at) {
            stop.remaining -= delta;
            agent.diagnosticMotion = 'pause-at-destination';
            agent.speed = agent.vx = agent.vz = 0;
            if (stop.remaining <= 0) {
                const stops = this.stops.get(agent)!;
                stops.shift();
                if (!stops.length) this.stops.delete(agent);
            }
            return;
        }
        let limit = visit?.at ?? stop?.at ?? path.length;
        // Keep the leading foot/wheel just behind the curb, with a little variation.
        const waitingGap = agent.halfLength + 0.09 + (agent.side + 1) * 0.05;
        let entering: Crossing | undefined;
        let waitingForClearance = false;
        let stopLine: number | undefined;
        let waitYaw: number | undefined;
        const upcoming = path.crossings.find(span => span.start >= start - 1e-6);
        const brakingDistance = 0.9;
        let closedSignal = false;
        if (!committed) {
            if (upcoming && start + agent.pace * delta >= upcoming.start - waitingGap) {
                if (this.canEnter(agent, upcoming.id, upcoming.landing)) entering = upcoming;
                else {
                    closedSignal = !this.mayCross(upcoming.id);
                    waitingForClearance = true;
                    stopLine = upcoming.start;
                    waitYaw = path.pose(upcoming.start).yaw;
                    limit = Math.min(limit, Math.max(start, upcoming.start - waitingGap));
                }
            }
        }
        const nextCrossing = next?.edge.kind === 'crosswalk' ? next.edge.id : undefined;
        const nextLanding = nextCrossing ? this.landingForAgent(next!, agent) : undefined;
        if (!committed) {
            if (nextCrossing && nextLanding && this.priorityCrossings.has(nextCrossing) &&
                path.length - start < waitingGap + .20 &&
                [...this.positions].every(([other, pose]) => other === agent ||
                    landingClearance(pose, other, nextLanding, agent) >= 1))
                this.readyPriorityCrosswalks.add(nextCrossing);
            if (upcoming && upcoming.start - start < waitingGap + 0.8) this.waitingCrosswalks.add(upcoming.id);
            if (nextCrossing && path.length - start < waitingGap + 0.8) this.waitingCrosswalks.add(nextCrossing);
        }
        const canEnterNext = !nextCrossing || agent.crossing?.id === nextCrossing ||
            (start > path.length - 2.45 && this.canEnter(agent, nextCrossing, nextLanding));
        if (nextCrossing && !canEnterNext && !committed) {
            waitingForClearance ||= start >= path.length - waitingGap - 0.014;
            if (stopLine === undefined || path.length < stopLine) {
                stopLine = path.length;
                closedSignal = !this.mayCross(nextCrossing);
                waitYaw = next!.pose(0).yaw;
            }
            limit = Math.min(limit, Math.max(start, path.length - waitingGap));
        }
        const here = this.positions.get(agent)!;
        // Ask pavement traffic to make room near a blocked route or far curb.
        // A request does not reserve the road or give permission to enter on red.
        const exitingLowerAvenue = this.lowerExits.has(agent);
        const yieldingToCrossing = this.givingWayToExit.has(agent);
        const yieldingEastQueue = this.yieldingEastQueue.has(agent) || yieldingToCrossing;
        const yieldLandings = committed || exitingLowerAvenue || this.exitFlow.has(agent) ? [] : [...this.yieldRequests]
            .filter(([visitor]) => visitor !== agent)
            .flatMap(([visitor, landings]) => landings.map(landing => ({ visitor, landing,
                room: landingClearance(here, agent, landing, visitor) })))
            .filter(({ room }) => room < 1.24);
        // A red signal stays a wait on the pavement except for a clearance step.
        const holdingBank = !committed && path.waitingBank && path.length - start < bankDepth &&
            (!canEnterNext || yieldLandings.length > 0);
        const bankTarget = Math.min(waitingOffset, holdingBank ? path.bounds(start, agent.radius)[1] : 0);
        const towardBank = holdingBank && bankTarget - agent.offset > .018;
        // Ignore small changes to a settled queue target, never small per-tick travel.
        const settledAtRed = !committed && closedSignal && agent.kind === 'walk' && agent.speed < .065 &&
            agent.diagnosticMotion === 'waiting-at-crossing' && limit - start <= .09;
        if (!yieldLandings.length && !towardBank && (settledAtRed || waitingForClearance && limit - start < .014)) {
            agent.diagnosticMotion = 'waiting-at-crossing';
            agent.speed = agent.vx = agent.vz = 0;
            if (waitYaw !== undefined) {
                agent.yaw = waitYaw;
                this.visualYaws.set(agent, waitYaw);
            }
            return;
        }

        // A queued actor can still make a deliberate sidestep, but small avoidance
        // score changes should not make it step back and forth (ChatGPT-assisted).
        const advancingIntoGreen = path.waitingBank && !committed &&
            (canEnterNext && !!nextCrossing || !!entering) && !stop && !visit;
        const nearZebra = !committed && ((upcoming?.start ?? Infinity) - start < 3.3 ||
            (nextCrossing !== undefined && path.length - start < 3.3));
        const onCrossing = path.edge.kind === 'crosswalk' || (!!agent.crossing &&
            start >= agent.crossing.start && start < agent.crossing.end);
        const merging = path.edge.kind === 'crosswalk' || !!agent.crossing ||
            (start > path.length - 2.45 && canEnterNext);
        if (merging) {
            for (const other of this.agents) {
                if (other === agent || other.edgeId !== agent.edgeId) continue;
                if (other.distance > start + 0.06 ||
                    (Math.abs(other.distance - start) <= 0.06 && other.side < agent.side)) {
                    const gap = agent.halfLength + other.halfLength + 0.16;
                    limit = Math.min(limit, Math.max(start, other.distance - gap));
                }
            }
        }
        // Ease the last few steps before a closed curb by distance, not rendered frames.
        const remaining = Math.max(0, limit - start);
        const braking = !committed && closedSignal && agent.kind === 'walk' && remaining < brakingDistance &&
            ![...this.positions].some(([other, p]) => other !== agent && Math.abs(p.y - here.y) < .55 &&
                Math.hypot(p.x - here.x, p.z - here.z) < 2.4);
        const approach = committed ? agent.pace : Math.min(agent.pace,
            braking ? Math.min(remaining * 5, Math.sqrt(2 * 1.15 * remaining)) : remaining * 5);
        const upperHold = this.upperBacking.get(agent);
        const receivingOpposite = upperHold?.id === 'edge.avenue.pedestrian.outer.top' ? 'edge.avenue.pedestrian.inner.west' : 'edge.avenue.pedestrian.outer.east';
        const holdingPocket = !!upperHold && this.mayCross(upperHold.id) && start <= upperHold.target + .04 &&
            this.agents.some(other => other !== agent && other.edgeId === receivingOpposite && other.distance < 3.5 &&
                Math.hypot(this.positions.get(other)!.x - here.x,this.positions.get(other)!.z - here.z) < 3.2);
        const advance = holdingPocket ? start : Math.min(limit, start + approach * delta);
        const [left, right] = path.bounds(advance, agent.radius);
        const travelYaw = path.pose(start).yaw;
        const lateralSpeed = agent.kind === 'walk' ? 0.78 : 0.6;
        const drift = Math.sin(start * 0.19 + agent.side * 8) * 0.12;
        const preferred = clip(0.5 + agent.side * 0.34 + drift, 0.12, 0.88);
        // Steer toward the narrowing before reaching it, rather than getting pinned
        // against its edge and missing an otherwise clear green phase.
        const [aimLeft, aimRight] = nearZebra ? path.bounds(Math.min(path.length, advance + 0.8), agent.radius) : [left, right];

        const upperWest = path.edge.id === 'edge.avenue.pedestrian.outer.west' ||
            path.edge.id === 'edge.avenue.pedestrian.inner.west';
        const upperEast = path.edge.id === 'edge.avenue.pedestrian.inner.east' ||
            path.edge.id === 'edge.avenue.pedestrian.outer.east';
        const upperIncoming = path.edge.id === 'edge.avenue.pedestrian.outer.west' ||
            path.edge.id === 'edge.avenue.pedestrian.inner.east';
        const upperDepth = upperIncoming ? path.length - start : start;
        const upperLane = this.yieldingUpperZebras.size > 0 && (upperWest || upperEast)
            ? clip((7 - upperDepth) / 2.5, 0, 1) : 0;
        const naturalOffset = (aimLeft + (aimRight - aimLeft) * preferred) * (1 - upperLane);
        const band = agent.crossing?.band && agent.kind === 'walk' && onCrossing;
        const [bandLeft, bandRight] = pedestrianBand(agent.radius);
        const bodyOffset = agent.side < -.03 ? bandLeft : bandRight;
        // Try a small sideways step only inside the width audited against the
        // paint; other crossings keep their original single walking line.
        const sidestepOnStripe = !!band && (this.stalledInCrossing.get(agent) ?? 0) >= .19;
        const freeTarget = band ? clip(sidestepOnStripe ? 0 : bodyOffset, left, right) :
            (path.edge.kind === 'crosswalk' || agent.crossing ? 0 :
                (holdingBank && !upperLane ? bankTarget : naturalOffset) * (visit ? clip((visit.at - start) / 1.4, 0, 1) : 1));
        const neighbors: { other: StreetAgent; position: StreetPose }[] = [];
        for (const [other, position] of this.positions) {
            if (other !== agent && Math.abs(position.y - here.y) < 0.55 &&
                Math.abs(position.x - here.x) < 4.5 && Math.abs(position.z - here.z) < 4.5) neighbors.push({ other, position });
        }
        const landingStops = committed || exitingLowerAvenue || this.exitFlow.has(agent) ? [] : [...this.reservedLandings]
            .map(([entrant, landing]) => ({ entrant, landing, before: landingClearance(here, agent, landing, entrant) }))
            .filter(({ before }) => before < 1.65);
        const protectedLanes = !committed && this.portalStops.has(agent.edgeId)
            ? this.protectedCrossingLanes.flatMap(({ entrant, sections }) => sections.map(landing => ({
                entrant, landing, before: landingClearance(here, agent, landing, entrant),
            }))).filter(row => row.before < 1.6) : [];
        let distance = start;
        let offset = agent.offset;
        let best = -Infinity;
        // Try diagonal, passing and waiting moves over the paved surface; score
        // clearance in world XZ, including actors on a nearby or opposing route.
        const stride = advance - start;
        const steps = [stride, stride * 0.65, stride * 0.3];
        const ordinarySteps = steps.length;
        // At a narrowing curb, the shortest ordinary stride can still require
        // more sideways travel than this actor can make. Try smaller forward
        // steps on the approach rather than parking in the other side's exit.
        if (nearZebra && stride > 0) steps.push(stride * 0.17, stride * 0.085);
        steps.push(0);
        // At a merge the losing walker can yield one small step, never reverse through a crossing.
        if ((yieldingEastQueue || merging || yieldLandings.length || this.portalStops.has(agent.edgeId)) &&
            !committed && path.edge.kind === 'sidewalk' && start > 0.8)
            steps.push(-(yieldingEastQueue ? retreatSpeed : .45) * delta);
        const yieldingTaper = this.yieldingTaper.has(agent) && !committed;
        if (yieldingTaper && !holdingPocket) steps.push(-.40 * delta, -.20 * delta, -.07 * delta);
        if (yieldingEastQueue) steps.push(-.22 * delta, -.1 * delta);
        if (yieldingToCrossing) steps.push(-.05 * delta);
        const draining = this.dischargingSidewalk.has(agent) || this.exitFlow.has(agent);
        for (let i = 0; i < steps.length; i++) {
            const step = steps[i];
            if (i >= ordinarySteps && step > 0 && distance > start + 1e-6) continue;
            const s = limit - start - step < 0.014 && step === steps[0] ? limit : start + step;
            if (s < 0 || s > path.length || (s < start && committed)) continue;
            const [lo, hi] = this.explicitRoutes.has(agent) ? [0,0] : path.bounds(s, agent.radius);
            const minOffset = Math.max(lo, agent.offset - lateralSpeed * delta);
            const maxOffset = Math.min(hi, agent.offset + lateralSpeed * delta);
            if (minOffset > maxOffset) continue;
            // The same zebra can also be represented by a span on a sidewalk edge.
            // In either encoding, stop trying alternate passing lanes in the road.
            const targets = onCrossing && !sidestepOnStripe ? (s > start ? [freeTarget, agent.offset] : [agent.offset])
                : [freeTarget, agent.offset, minOffset, maxOffset];
            for (const u of targets) {
                const lateral = clip(u, minOffset, maxOffset);
                const there = path.pose(s, lateral);
                if (!committed && this.parcelGate?.(agent, here, there)) continue;
                if (protectedLanes.some(({ entrant, landing, before }) =>
                    landingClearance(there, agent, landing, entrant) < Math.min(before, 1) - 1e-4)) continue;
                if (landingStops.some(({ entrant, landing, before }) =>
                    landingClearance(there, agent, landing, entrant) < Math.min(before, 1) - 1e-4)) continue;
                const forwardSpeed = (s - start) / delta;
                const paceWeight = yieldingTaper ? -5 : yieldingEastQueue ? -4.5 : draining ? 1.8 : 1;
                const aim = yieldingToCrossing ? 0 : yieldingEastQueue ? agent.offset : freeTarget;
                let score = forwardSpeed * paceWeight - Math.abs(lateral - aim) * (yieldingToCrossing ? 3.3 : .21);
                for (const { visitor, landing, room } of yieldLandings) {
                    const after = landingClearance(there, agent, landing, visitor);
                    score += 3.25 * (Math.min(1.22, after) - room) / delta;
                }
                if (upperLane) score += 1.8 * upperLane * (Math.abs(agent.offset) - Math.abs(lateral)) / delta;
                if (towardBank && !upperLane)
                    score += 3.2 * (Math.abs(agent.offset - bankTarget) - Math.abs(lateral - bankTarget)) / delta;
                if (!yieldingEastQueue && !advancingIntoGreen &&
                    !towardBank && !upperLane && !yieldLandings.length && nearZebra && forwardSpeed < 0.25) score -= 1.2 * Math.abs(lateral - agent.offset) / delta;
                for (const { other, position } of neighbors) {
                    const lateralGap = agent.radius + other.radius + 0.06;
                    const foreGap = agent.halfLength + other.halfLength + 0.12;
                    const sep = (x: number, z: number) => {
                        const longitudinal = x * Math.sin(travelYaw) + z * Math.cos(travelYaw);
                        const sideways = x * Math.cos(travelYaw) - z * Math.sin(travelYaw);
                        return Math.hypot(longitudinal / foreGap, sideways / lateralGap);
                    };
                    const before = sep(here.x - position.x, here.z - position.z);
                    const after = sep(there.x - position.x, there.z - position.z);
                    if (after < Math.min(0.98, before) - 1e-4) { score = -Infinity; break; }
                    const stepX = (there.x - here.x) / delta;
                    const stepZ = (there.z - here.z) / delta;
                    // An admitted pedestrian keeps moving through the zebra. Still
                    // enforce body clearance; don't wait for speculative avoidance.
                    if (sidestepOnStripe && before < 1.5)
                        score += 1.55 * (Math.min(1.5, after) - before) / delta;
                    if (committed || yieldingEastQueue || (yieldingTaper && s < start) ||
                        ((advancingIntoGreen || exitingLowerAvenue || draining) && s > start + 1e-6)) continue;
                    for (const horizon of (merging ? [0.35, 0.7] : [0.55, 1.2])) {
                        const separation = sep(there.x - position.x + (stepX - other.vx) * horizon,
                            there.z - position.z + (stepZ - other.vz) * horizon);
                        score -= Math.max(0, 1.38 - separation) * 0.78;
                    }
                }
                if (score > best) { distance = s; offset = lateral; best = score; }
            }
        }
        agent.offset = offset;
        if (entering && distance >= entering.start - agent.halfLength) agent.crossing = entering;
        // A body whose front has already entered does not wait across the
        // stripe just because its centre is still on the approach edge.
        if (!agent.crossing && nextCrossing && nextLanding && canEnterNext && distance >= path.length - agent.halfLength) {
            agent.crossing = { id: nextCrossing, start: path.length, end: path.length, landing: nextLanding };
        }
        if (clearing && distance >= agent.halfLength) this.clearing.delete(agent);
        if (agent.crossing && distance >= agent.crossing.end + agent.halfLength) agent.crossing = undefined;
        const arrived = path.pose(distance, agent.offset);
        agent.vx = (arrived.x - here.x) / delta;
        agent.vz = (arrived.z - here.z) / delta;
        agent.speed = Math.hypot(agent.vx, agent.vz);
        agent.diagnosticMotion = distance > start + 0.12 * delta ? 'advance'
            : agent.speed >= 0.12 ? 'sidestep' : 'no-progress';
        const facingZebra = !committed && Math.min((upcoming?.start ?? Infinity) - start,
            nextCrossing ? path.length - start : Infinity) < 5.8;
        const displayedYaw = this.visualYaws.get(agent) ?? agent.yaw;
        if (onCrossing) {
            if (distance > start) agent.yaw = arrived.yaw;
        } else if (facingZebra && distance - start < 0.26 * delta) {
            agent.yaw = waitYaw ?? (upcoming ? path.pose(upcoming.start).yaw : nextCrossing ? next!.pose(0).yaw : travelYaw);
        } else if (agent.speed > 0.12 && (distance > start + 0.003 || (!merging && path.edge.kind === 'sidewalk'))) {
            agent.yaw = Math.atan2(agent.vx, agent.vz);
        }
        // Landing safety still uses the simulated footprint angle. Only the rig is smoothed.
        const forward = (distance - start) / delta;
        this.visualYaws.set(agent, agent.kind === 'walk' && !onCrossing && !(facingZebra && forward < .26)
            ? pedestrianTravelHeading(displayedYaw, arrived.yaw, agent.vx, agent.vz, forward) : agent.yaw);
        agent.distance = distance;

        if (visit && distance >= visit.at && Math.abs(agent.offset) < 0.18 && !agent.crossing) {
            if (this.parcelGate?.(agent, arrived, visit.outing.pose(0))) return;
            this.activeVisits.set(agent, visit);
            agent.edgeId = visit.outing.edge.id;
            agent.distance = 0;
            agent.offset = 0;
            return;
        }
        if (distance < path.length) return;
        if (active) {
            const joining = active.street.pose(active.returnDistance);
            if (!committed && this.parcelGate?.(agent, arrived, joining)) return;
            if (neighbors.some(({ position }) => Math.hypot(position.x - joining.x, position.z - joining.z) < 0.7)) return;
            this.activeVisits.delete(agent);
            this.streetAfterVisit.set(agent, active.street.edge.id);
            agent.edgeId = active.street.edge.id;
            agent.distance = active.returnDistance;
            agent.offset = 0;
            return;
        }
        if (!next || !canEnterNext || (!committed && this.parcelGate?.(agent, arrived, next.pose(0)))) return;
        const blocked = this.agents.some(other => other !== agent && other.edgeId === next.edge.id &&
            other.distance < agent.halfLength + other.halfLength + 0.18);
        if (blocked) {
            agent.diagnosticMotion = 'next-segment-occupied';
            return;
        }
        this.streetAfterVisit.delete(agent);
        if (this.staggeredZebras.has(path.edge.id)) this.lowerExits.set(agent, next);
        if (path.edge.kind === 'crosswalk') {
            const landing = this.landingForAgent(path, agent);
            if (landing) this.clearing.set(agent, { id: path.edge.id, landing });
            if (this.yieldingUpperZebras.has(path.edge.id) && next.edge.kind === 'sidewalk') this.upperDepartures.set(agent, {edge:next.edge.id,depth:Math.min(2.4,next.length)});
        }
        agent.edgeId = next.edge.id;
        agent.distance = 0;
        if (!next.bankAtStart) agent.offset = 0;
        agent.crossing = undefined;
    }
}
