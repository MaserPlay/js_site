// Camera eye paths derived from Astra's verified visitor-only stair routes.
// Coordinates are building-local, in metres; the first pose matches the catalog entry.
// The routes run along the treads, not through the staircase or the slabs.
type InteriorPoint = [number, number, number];
export interface InteriorFloors {
    readonly points: readonly InteriorPoint[];
    readonly lowerLookAt: InteriorPoint;
    readonly upperLookAt: InteriorPoint;
    readonly lowerStair: InteriorPoint;
    readonly upperStair: InteriorPoint;
}

const fenesyyySupport: InteriorFloors = {
    points: [
        [9.996003427659161e-06, 1.5, -3.000000476837158], [0, 1.5, -4.05], [3.75, 1.5, -4.05],
        [4.22, 1.5, -3.45], [4.22, 1.5, -1.3], [4.6, 1.5, -0.93],
        [5.6, 1.5, -0.93], [5.9, 1.5, -1.18], [5.9, 1.6773, -1.75],
        [5.9, 1.8545, -2.05], [5.9, 2.0318, -2.35], [5.9, 2.2091, -2.65],
        [5.9, 2.3864, -2.95], [5.9, 2.5636, -3.25], [5.9, 2.7409, -3.55],
        [5.9, 2.9182, -3.85], [5.9, 3.0955, -4.15], [5.9, 3.2727, -4.45],
        [5.9, 3.45, -4.75], [5.9, 3.6273, -5.05], [5.9, 3.8045, -5.35],
        [5.9, 3.9818, -5.65], [5.9, 4.1591, -5.95], [5.9, 4.3364, -6.25],
        [5.9, 4.5136, -6.55], [5.9, 4.6909, -6.85], [5.9, 4.8682, -7.15],
        [5.9, 5.0455, -7.45], [5.9, 5.2227, -7.75], [5.9, 5.4, -8.05],
        [5.9, 5.4, -8.85], [4.94, 5.4, -8.82], [4.84, 5.4, -8.7],
        [4.61, 5.4, -8.39], [4.36, 5.4, -8.15], [1.35, 5.4, -8.15],
        [0, 5.4, -8.72], [0, 5.4, -10.56],
    ],
    upperLookAt: [0, 5.9, -12.612],
    lowerLookAt: [9.253197276848368e-06, 1.5, -4.999999523162842],
    lowerStair: [5.9, 1.5, -1.18],
    upperStair: [5.9, 5.4, -8.85],
};

const quickVox: InteriorFloors = {
    points: [
        [4.1268094719271176e-07, 1.5, -1.8000015020370483], [0, 1.5, -2.3], [3.1, 1.5, -2.3],
        [3.48, 1.5, -1.94], [3.48, 1.5, -0.56], [4.95, 1.5, -0.56],
        [4.95, 1.63, -1.09], [4.95, 1.81, -1.37], [4.95, 1.99, -1.65],
        [4.95, 2.17, -1.93], [4.95, 2.35, -2.21], [4.95, 2.53, -2.49],
        [4.95, 2.71, -2.77], [4.95, 2.89, -3.05], [4.95, 3.07, -3.33],
        [4.95, 3.25, -3.61], [4.95, 3.43, -3.89], [4.95, 3.61, -4.17],
        [4.95, 3.79, -4.45], [4.95, 3.97, -4.73], [4.95, 4.15, -5.01],
        [4.95, 4.33, -5.29], [4.95, 4.51, -5.57], [4.95, 4.69, -5.85],
        [4.95, 4.87, -6.13], [4.95, 5.05, -6.41], [4.95, 5.07, -7.2],
        [2.85, 5.07, -7.61], [2.32, 5.07, -7.61], [2.32, 5.07, -4.62],
        [0.3, 5.07, -4.62],
    ],
    upperLookAt: [0.3, 5.65, -6.3785],
    lowerLookAt: [-3.3012565836543217e-07, 1.5, -3.8000004291534424],
    lowerStair: [4.95, 1.5, -0.56],
    upperStair: [4.95, 5.07, -7.2],
};

export function projectInteriorFloors(buildingId: string): InteriorFloors | undefined {
    if (buildingId === 'building.avenue.04') return fenesyyySupport;
    if (buildingId === 'building.avenue.06') return quickVox;
    return undefined;
}
