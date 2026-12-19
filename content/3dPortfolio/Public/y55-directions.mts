// Phase pairing for the surveyed v13 Y55 intersection, developed with ChatGPT assistance.
const exportId = 'actors-runtime-candidate-v13-native-vehicles';
const citySha = 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab';
const originalPedestrian = 'group.y55.pedestrian';
const directions = [
    { vehicleGroup: 'group.y55.vehicle.main', pedestrianGroup: 'group.y55.pedestrian.ns', axis: 'Z',
        crosswalks: ['W', 'E'], straight: ['edge.city.junction.y55.N.S', 'edge.city.junction.y55.S.N'] },
    { vehicleGroup: 'group.y55.vehicle.side', pedestrianGroup: 'group.y55.pedestrian.ew', axis: 'X',
        crosswalks: ['N', 'S'], straight: ['edge.y55.vehicle.E', 'edge.y55.vehicle.W'] },
] as const;

export type DirectionalSignalPlan = {
    groups: RoadSignalGroup[];
    pedestrianForVehicle: ReadonlyMap<string, string>;
    pedestrianAliases: ReadonlyMap<string, string>;
    safeParallel: ReadonlySet<string>;
};

export const signalPairKey = (a: string, b: string) => a < b ? a + '|' + b : b + '|' + a;

function lateralRange(edge: RoadEdge, coordinate: number): [number, number] {
    const values = edge.points.map(p => p[coordinate]);
    return [Math.min(...values), Math.max(...values)];
}

export function pairedY55Signals(junction: RoadJunction, network: RoadNetworkData, groups: RoadSignalGroup[]):
    DirectionalSignalPlan | undefined {
    if (junction.id !== 'junction.avenue.55.walking' || network.exportId !== exportId || network.citySha256 !== citySha) return;
    const legacy = groups.find(g => g.id === originalPedestrian);
    if (!legacy) return;
    const edges = new Map(network.edges.map(e => [e.id, e]));
    const heads = new Map(network.signalHeads.map(h => [h.id, h]));
    const split: RoadSignalGroup[] = [];
    const pedestrianForVehicle = new Map<string, string>(), pedestrianAliases = new Map<string, string>();
    const safeParallel = new Set<string>();
    for (const spec of directions) {
        const cars = groups.find(g => g.id === spec.vehicleGroup);
        const crossings = spec.crosswalks.flatMap(side => [0, 1].map(n => 'edge.y55.crosswalk.' + side + '.' + n));
        const headIds = legacy.headIds.filter(id => heads.get(id)?.facingAxis?.endsWith(spec.axis));
        if (!cars || headIds.length !== 4 || crossings.some(id => !legacy.controlledEdgeIds.includes(id))) return;
        for (const straightId of spec.straight) {
            const straight = edges.get(straightId);
            if (!straight || straight.kind !== 'lane' || !cars.controlledEdgeIds.includes(straightId)) return;
            for (const crossingId of crossings) {
                const crossing = edges.get(crossingId);
                if (!crossing || crossing.kind !== 'crosswalk') return;
                const coordinate = spec.axis === 'X' ? 2 : 0;
                const [carMin, carMax] = lateralRange(straight, coordinate);
                const [walkMin, walkMax] = lateralRange(crossing, coordinate);
                // Override only the exporter’s blanket conflicts between these
                // exact parallel tracks. Keep a conservative lateral clearance.
                if (Math.max(carMin - walkMax, walkMin - carMax) < 3.2) return;
                safeParallel.add(signalPairKey(straightId, crossingId));
            }
        }
        split.push({ ...legacy, id: spec.pedestrianGroup, controlledEdgeIds: crossings, headIds });
        pedestrianForVehicle.set(spec.vehicleGroup, spec.pedestrianGroup);
        pedestrianAliases.set(spec.pedestrianGroup, originalPedestrian);
    }
    return { groups: [...groups.filter(g => g !== legacy), ...split], pedestrianForVehicle, pedestrianAliases, safeParallel };
}
