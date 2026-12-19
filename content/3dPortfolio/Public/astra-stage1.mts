// Audited Astra stage1 navigation (ChatGPT-assisted).
import { buildAstraWalks, type AstraWalk } from './astra-stage-routes.mjs';
export type AstraStage1 = {
    readonly crossingIds: ReadonlySet<string>;
    readonly byJunction: ReadonlyMap<string, readonly string[]>;
    readonly circuits: readonly (readonly string[])[];
    readonly walks: readonly AstraWalk[];
};

export function readAstraStage1(network: RoadNetworkData, sidecar: unknown): AstraStage1 | undefined {
    if (!sidecar || typeof sidecar !== 'object' || network.exportId !== 'actors-runtime-candidate-v13-native-vehicles' ||
        network.citySha256 !== 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab') return;
    const {schemaVersion, policy, crossings} = sidecar as {schemaVersion?: unknown; policy?: unknown; crossings?: unknown};
    if (schemaVersion !== 1 || policy !== 'reserve-before-junction' || !Array.isArray(crossings) || crossings.length !== 4) return;
    const edges = new Map(network.edges.map(edge => [edge.id, edge]));
    const byJunction = new Map<string, string[]>();
    const crossingIds = new Set<string>();
    const circuits: string[][] = [];

    for (const side of ['E', 'W']) {
        for (const junctionName of ['y0', 'y85back']) {
            const junctionId = 'junction.city.' + junctionName;
            const junction = network.junctions.find(value => value.id === junctionId);
            const feature = crossings.find(value => value?.junctionId === junctionId &&
                value.crossingId === 'zebra.' + junctionName + '.' + side);
            if (!junction || junction.control !== 'priority' || !feature || !Array.isArray(feature.vehicleApproaches) ||
                feature.vehicleApproaches.length !== 6 || !Array.isArray(feature.pedestrianApproaches) ||
                feature.pedestrianApproaches.length !== 2) return;
            for (const direction of [0,1]) {
                const id = 'edge.' + junctionName + '.crosswalk.' + side + '.' + direction;
                const edge = edges.get(id);
                const approach = feature.pedestrianApproaches.find((value: { edgeId?: unknown } | null) => value?.edgeId === id);
                if (!edge || edge.kind !== 'crosswalk' || edge.mode !== 'pedestrian' ||
                    !approach || edge.from !== approach.waitNode || !junction.movementEdgeIds.includes(id)) return;
                const connected = (list: unknown, from: boolean) => Array.isArray(list) && list.length > 0 && list.every(value => {
                    const path = typeof value === 'string' ? edges.get(value) : undefined;
                    return path?.mode === 'pedestrian' && path.kind === 'sidewalk' &&
                        (from ? path.to === edge.from : path.from === edge.to);
                });
                if (!connected(approach.approachIds, true) || !connected(approach.exitIds, false)) return;
                const actual = new Set(junction.conflicts.flatMap(([a,b]) => a === id ? [b] : b === id ? [a] : [])
                    .filter(other => edges.get(other)?.mode === 'vehicle'));
                if (actual.size !== 6) return;
                for (const v of feature.vehicleApproaches) {
                    const inEdge = edges.get(v?.incomingEdgeId);
                    const movement = edges.get(v?.movementEdgeId);
                    const outEdge = edges.get(v?.outgoingEdgeId);
                    if (!inEdge || !movement || !outEdge || inEdge.mode !== 'vehicle' ||
                        outEdge.mode !== 'vehicle' || movement.from !== inEdge.to || movement.to !== outEdge.from ||
                        !actual.delete(movement.id)) return;
                }
                const local = byJunction.get(junctionId) ?? [];
                local.push(id);
                byJunction.set(junctionId, local);
                crossingIds.add(id);
            }
        }

        const street = (name: string, dir: 0|1) => 'edge.walk.s1.' + side + '.' + name + '.' + dir;
        const mark = (name: string, dir: 0|1) => 'edge.' + name + '.crosswalk.' + side + '.' + dir;
        // An explicitly authored out-and-back circuit; avoids spawning/despawning
        // at the public courtyard at Z=99, or using the Z=131 reference geometry.
        const circuit = [street('to24',1),mark('y0',0),street('apron',0),street('spine',0),
            mark('y85back',0),street('south',0),street('south',1),mark('y85back',1),
            street('spine',1),street('apron',1),mark('y0',1),street('to24',0)];
        for (let i=0;i<circuit.length;i++) {
            const a = edges.get(circuit[i]), b = edges.get(circuit[(i+1)%circuit.length]);
            if (!a || !b || a.mode !== 'pedestrian' || b.mode !== 'pedestrian' || a.to !== b.from) return;
            const [x,y,z] = a.points.at(-1)!;
            const [u,v,w] = b.points[0];
            if (Math.hypot(x-u,y-v,z-w) > .05) return;
        }
        circuits.push(circuit);
    }
    const walks = buildAstraWalks(network, crossingIds);
    if (!walks.length) return;
    return { crossingIds, byJunction, circuits, walks };
}
