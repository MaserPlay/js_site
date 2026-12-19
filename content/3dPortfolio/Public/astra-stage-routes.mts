// Bounded routes through surveyed Stage1 public space; developed with ChatGPT assistance.
export type AstraWalkSide = 'E' | 'W';
export type AstraWalk = {
    readonly side: AstraWalkSide;
    readonly direction: -1 | 1;
    readonly path: readonly string[];
};

function joins(from: RoadEdge, to: RoadEdge): boolean {
    const a = from.points.at(-1), b = to.points[0];
    return from.to === to.from && !!a && !!b &&
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= .05;
}

function length(edge: RoadEdge): number {
    return edge.points.slice(1).reduce((sum, p, i) => {
        const q = edge.points[i];
        return sum + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    }, 0);
}

/** Build only at asset validation, never in the movement loop. */
export function buildAstraWalks(network: RoadNetworkData, crossings: ReadonlySet<string>): readonly AstraWalk[] {
    const routes: AstraWalk[] = [];
    const nodes = new Set(network.nodes.map(node => node.id));
    const knownBranches = ['to24', 'access', 'apron', 'spine', '73', 'south'];
    for (const side of ['E', 'W'] as const) {
        const start = side === 'E' ? 'edge.avenue.pedestrian.outer.east.end' : 'edge.avenue.pedestrian.outer.west.start';
        const endpoints = [start, ...[17,73,99].map(z => 'node.walk.s1.' + side + '.' + z)];
        const outgoing = new Map<string, RoadEdge[]>();
        const lengths = new Map<RoadEdge, number>();
        for (const edge of network.edges) {
            if (edge.mode !== 'pedestrian' || !nodes.has(edge.from) || !nodes.has(edge.to) ||
                edge.points.length < 2 || !edge.points.every(p => p.every(Number.isFinite))) continue;
            const belongs = edge.kind === 'sidewalk' && knownBranches.some(name => [0,1].some(dir =>
                edge.id === 'edge.walk.s1.' + side + '.' + name + '.' + dir));
            const zebra = edge.kind === 'crosswalk' && crossings.has(edge.id) &&
                edge.id.includes('.crosswalk.' + side + '.');
            if (!belongs && !zebra) continue;
            const distance = length(edge);
            if (!(distance > .2)) continue;
            lengths.set(edge,distance);
            const next = outgoing.get(edge.from) ?? [];
            next.push(edge);
            outgoing.set(edge.from,next);
        }

        // Tiny graph, with bounded simple paths. Keep the best connected route for each
        // surveyed endpoint pair; malformed ports fail closed instead of jumping to an edge.
        function shortest(from: string, to: string): RoadEdge[] | undefined {
            let best: RoadEdge[] | undefined, bestLength = 175;
            const seen = new Set([from]);
            const path: RoadEdge[] = [];
            function visit(node: string, metres: number): void {
                if (metres >= bestLength) return;
                if (node === to) {
                    bestLength = metres;
                    best = [...path];
                    return;
                }
                for (const edge of outgoing.get(node) ?? []) {
                    if (seen.has(edge.to) || (path.length && !joins(path.at(-1)!,edge))) continue;
                    seen.add(edge.to);
                    path.push(edge);
                    visit(edge.to,metres+lengths.get(edge)!);
                    path.pop();
                    seen.delete(edge.to);
                }
            }
            visit(from,0);
            return best;
        }

        for (let i=0;i<endpoints.length;i++) for (let j=i+1;j<endpoints.length;j++) {
            const out = shortest(endpoints[i],endpoints[j]), back = shortest(endpoints[j],endpoints[i]);
            if (!out?.some(e => e.kind === 'crosswalk') || !back?.some(e => e.kind === 'crosswalk') ||
                out[0].kind !== 'sidewalk' || back[0].kind !== 'sidewalk' ||
                !joins(out.at(-1)!,back[0]) || !joins(back.at(-1)!,out[0])) continue;
            const forward = [...out,...back].map(edge=>edge.id);
            if (new Set(forward).size !== forward.length) continue;
            routes.push({ side, direction:1, path:forward },
                { side, direction:-1, path:[...forward.slice(out.length),...forward.slice(0,out.length)] });
        }
    }
    return routes;
}
