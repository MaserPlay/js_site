// Sidewalk traffic and signal-aware movement developed with ChatGPT assistance.

export type StreetUser = 'walk' | 'scooter';
type Point = readonly [number, number, number];
type Crossing = { id: string; start: number; end: number };
export type StreetPose = { x: number; y: number; z: number; yaw: number };

class Footpath {
    readonly distances: number[] = [0];
    readonly crossings: Crossing[] = [];
    readonly length: number;

    constructor(readonly edge: RoadEdge) {
        for (let i = 1; i < edge.points.length; i++) {
            const a = edge.points[i - 1], b = edge.points[i];
            this.distances.push(this.distances[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
        }
        this.length = this.distances.at(-1)!;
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
        // Fade to the shared endpoint instead of jumping sideways when turning.
        const lateral = offset * Math.min(1, s / 1.2, (this.length - s) / 1.2);
        return {
            x: from[0] + (to[0] - from[0]) * t + Math.cos(yaw) * lateral,
            y: from[1] + (to[1] - from[1]) * t,
            z: from[2] + (to[2] - from[2]) * t - Math.sin(yaw) * lateral,
            yaw,
        };
    }

    project(point: Point): { distance: number; error: number } {
        let distance = 0, error = Infinity;
        for (let i = 1; i < this.edge.points.length; i++) {
            const a = this.edge.points[i - 1], b = this.edge.points[i];
            const x = b[0] - a[0], z = b[2] - a[2];
            if (x * x + z * z < 1e-8) continue;
            const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * x + (point[2] - a[2]) * z) / (x * x + z * z)));
            const d = Math.hypot(point[0] - a[0] - t * x, point[2] - a[2] - t * z);
            if (d >= error) continue;
            error = d;
            distance = this.distances[i - 1] + t * (this.distances[i] - this.distances[i - 1]);
        }
        return { distance, error };
    }
}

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
    crossing: Crossing | undefined;
}

export class SidewalkTraffic {
    private readonly paths = new Map<string, Footpath>();
    private readonly outgoing = new Map<string, Footpath[]>();
    readonly agents: StreetAgent[] = [];
    readonly occupiedCrosswalks = new Set<string>();

    constructor(network: RoadNetworkData, private readonly mayCross: (edgeId: string) => boolean) {
        for (const edge of network.edges) {
            if (edge.mode !== 'pedestrian' || edge.points.length < 2) continue;
            const path = new Footpath(edge);
            if (!(path.length > 0)) continue;
            this.paths.set(edge.id, path);
            const exits = this.outgoing.get(edge.from) ?? [];
            exits.push(path);
            this.outgoing.set(edge.from, exits);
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
                best = { id, start: start.distance, end: end.distance };
                bestScore = score;
            }
            if (best) path.crossings.push(best);
        }
        for (const path of this.paths.values()) path.crossings.sort((a, b) => a.start - b.start);
    }

    spawn(edgeId: string, fraction: number, kind: StreetUser, variation: number): StreetAgent | undefined {
        const path = this.paths.get(edgeId);
        if (!path || path.edge.kind !== 'sidewalk') return;
        const radius = kind === 'scooter' ? 0.29 : 0.26 + 0.07 * variation;
        let distance = path.length * fraction;
        for (const span of path.crossings) {
            if (distance > span.start - 1 && distance < span.end + 1) distance = span.start - 1.4;
        }
        distance = Math.min(path.length - 0.6, Math.max(0, distance));
        if (this.agents.some(agent => agent.edgeId === edgeId && Math.abs(agent.distance - distance) < 1.25)) return;
        const side = variation * 2 - 1;
        const agent: StreetAgent = {
            kind, edgeId, distance, radius, side,
            pace: kind === 'scooter' ? 2.45 + variation * 0.5 : 1.05 + variation * 0.55,
            halfLength: kind === 'scooter' ? 0.52 : 0.3,
            offset: this.lateralLimit(path, radius) * side,
            speed: 0, crossing: undefined,
        };
        this.agents.push(agent);
        return agent;
    }

    remove(agent: StreetAgent): void {
        const index = this.agents.indexOf(agent);
        if (index < 0) return;
        this.agents.splice(index, 1);
        this.updateOccupancy();
    }

    pose(agent: StreetAgent): StreetPose {
        return this.paths.get(agent.edgeId)!.pose(agent.distance, agent.offset);
    }

    update(delta: number): void {
        if (!(delta > 0) || !Number.isFinite(delta)) return;
        // Don't teleport through a corner or a red light after a long browser stall.
        const step = Math.min(delta, 0.12);
        const ordered = [...this.agents].sort((a, b) => b.distance - a.distance);
        for (const agent of ordered) this.move(agent, step);
        this.updateOccupancy();
    }

    private updateOccupancy(): void {
        this.occupiedCrosswalks.clear();
        for (const agent of this.agents) {
            if (agent.crossing) this.occupiedCrosswalks.add(agent.crossing.id);
            else if (this.paths.get(agent.edgeId)!.edge.kind === 'crosswalk') this.occupiedCrosswalks.add(agent.edgeId);
        }
    }

    private lateralLimit(path: Footpath, radius: number): number {
        return Math.max(0, path.edge.widthMetres / 2 - radius - 0.025);
    }

    private move(agent: StreetAgent, delta: number): void {
        const path = this.paths.get(agent.edgeId)!;
        const start = agent.distance;
        const maximumOffset = this.lateralLimit(path, agent.radius);
        const next = this.outgoing.get(path.edge.to)?.[0];
        let limit = path.length;
        const waitingGap = agent.halfLength + 0.17 + Math.abs(agent.side) * 0.32;
        let entering: Crossing | undefined;
        if (!agent.crossing) {
            const upcoming = path.crossings.find(span => span.start >= start - 1e-6);
            if (upcoming && start + agent.pace * delta >= upcoming.start - waitingGap) {
                if (this.mayCross(upcoming.id)) entering = upcoming;
                else limit = Math.min(limit, Math.max(start, upcoming.start - waitingGap));
            }
        }
        if (next?.edge.kind === 'crosswalk' && !this.mayCross(next.edge.id)) {
            limit = Math.min(limit, Math.max(start, limit - waitingGap));
        }

        let targetOffset = maximumOffset * agent.side;
        for (const other of this.agents) {
            if (other === agent || other.edgeId !== agent.edgeId || other.distance <= start) continue;
            const distance = other.distance - start;
            const space = agent.halfLength + other.halfLength + 0.18;
            const width = agent.radius + other.radius + 0.04;
            if (distance > 2.8) continue;
            const roomierSide = (other.offset > 0 ? -1 : 1) * maximumOffset;
            if (Math.abs(roomierSide - other.offset) >= width) targetOffset = roomierSide;
            if (Math.abs(agent.offset - other.offset) < width) limit = Math.min(limit, Math.max(start, other.distance - space));
        }
        agent.offset += (targetOffset - agent.offset) * (1 - Math.exp(-delta * 2.7));
        const approach = Math.min(agent.pace, Math.max(0, (limit - start) * 6));
        let distance = Math.min(limit, start + approach * delta);
        if (limit - distance < 0.015) distance = limit;
        if (entering && distance > entering.start - waitingGap) agent.crossing = entering;
        if (agent.crossing && distance >= agent.crossing.end + agent.halfLength) agent.crossing = undefined;
        agent.speed = (distance - start) / delta;
        agent.distance = distance;

        if (distance < path.length || !next) return;
        if (next.edge.kind === 'crosswalk' && !this.mayCross(next.edge.id)) return;
        const blocked = this.agents.some(other => other !== agent && other.edgeId === next.edge.id &&
            other.distance < agent.halfLength + other.halfLength + 0.18);
        if (blocked) return;
        agent.edgeId = next.edge.id;
        agent.distance = 0;
        agent.offset = Math.max(-this.lateralLimit(next, agent.radius), Math.min(agent.offset, this.lateralLimit(next, agent.radius)));
        agent.crossing = undefined;
    }
}
