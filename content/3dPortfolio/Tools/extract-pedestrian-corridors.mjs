// Reduce a geometry-audited Blender overlay to the confirmed portal corridors (ChatGPT-assisted).
// Usage: node content/3dPortfolio/Tools/extract-pedestrian-corridors.mjs <review-directory> <site-export-directory>
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const [, , review, runtime] = process.argv;
if (!review || !runtime) throw new Error('Provide the reviewed Blender candidate and matching site export directory');
const read = (file) => JSON.parse(readFileSync(join(review, file), 'utf8'));
const overlay = read('pedestrian-network.json');
const validation = read('validation.json');
const audit = read('geometry-audit.json');
const sha = (file) => createHash('sha256').update(readFileSync(join(runtime, file))).digest('hex');
if (overlay.schemaVersion !== 1 || overlay.kind !== 'pedestrian-network-overlay' ||
    overlay.candidateId !== validation.candidateId || !audit.sampleCount ||
    audit.sampleCount !== validation.independentReview?.sampleCount || !Array.isArray(audit.failedSamples) ||
    audit.failedSamples.some(sample => !validation.independentReview.removedDirectedEdgeIds.includes(sample.edgeId)) ||
    sha('city.glb') !== overlay.citySha256 || sha('road-network.json') !== overlay.baseRoadNetworkSha256) {
    throw new Error('Overlay and geometry review do not match the live city pack');
}

const removed = new Set(validation.independentReview.removedDirectedEdgeIds);
const nodes = new Map(overlay.nodes.map(node => [node.id, node.position]));
const outgoing = new Map();
for (const edge of overlay.edges) {
    if (removed.has(edge.id) || edge.mode !== 'pedestrian' || edge.kind !== 'sidewalk' || edge.points.length < 2) continue;
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    outgoing.get(edge.from).push(edge);
}
const paths = (start) => {
    const queue = [start];
    const previous = new Map([[start, null]]);
    for (const id of queue) for (const edge of outgoing.get(id) ?? []) {
        if (previous.has(edge.to)) continue;
        previous.set(edge.to, edge);
        queue.push(edge.to);
    }
    return previous;
};
const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const trace = (path, start, end) => {
    const edges = [];
    for (let cursor = end; cursor !== start;) {
        const edge = path.get(cursor);
        if (!edge) return;
        edges.push(edge);
        cursor = edge.from;
    }
    const points = [nodes.get(start)];
    for (const { points: segment, from, to } of edges.reverse()) {
        if (distance(points.at(-1), segment[0]) > 0.02 ||
            distance(nodes.get(from), segment[0]) > 0.02 ||
            distance(nodes.get(to), segment.at(-1)) > 0.02) {
            throw new Error('Audited route has a gap: refusing to join geometry');
        }
        for (const point of segment) if (distance(points.at(-1), point) > 0.00001) points.push(point);
    }
    return points;
};

const candidates = overlay.portals.filter(portal => portal.kind === 'entry-exit');
const corridors = [];
const used = new Set();
for (const north of candidates.filter(portal => portal.side === 'north'))
    for (const south of candidates.filter(portal => portal.side === 'south')) {
    const points = trace(paths(north.nodeId), north.nodeId, south.nodeId);
    if (!points) continue;
    // Keep the exact surveyed polylines, not a smoothed shortcut across corners.
    const reverse = trace(paths(south.nodeId), south.nodeId, north.nodeId);
    if (!reverse) continue;
    if (north.componentId !== south.componentId) throw new Error('Review claimed component membership');
    if (used.has(north.id) || used.has(south.id)) throw new Error('Review overlapping portal corridors before exporting');
    used.add(north.id);
    used.add(south.id);
    corridors.push({ north: north.id, south: south.id, points, reverse });
}
if (!corridors.length) throw new Error('No safe north-south corridor in candidate');
const json = JSON.stringify({ schemaVersion: 1, exportId: overlay.exportId, candidateId: overlay.candidateId,
    citySha256: overlay.citySha256, baseRoadNetworkSha256: overlay.baseRoadNetworkSha256, corridors });
writeFileSync(join(runtime, 'pedestrian-corridors.json'), json + '\n');
console.log(corridors.map(({north,south,points}) => [north,south,points.length]));

