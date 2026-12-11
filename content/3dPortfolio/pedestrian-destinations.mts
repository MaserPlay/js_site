// Foot-only sites on the v13 city pack, mapped with ChatGPT assistance.
import type { StreetDestination } from './sidewalk-traffic.mjs';

export const cityDestinations: readonly StreetDestination[] = [
    {
        id: 'visit.east-frontage',
        sidewalkId: 'edge.avenue.pedestrian.outer.east',
        waypoints: [[6, .172, -48.2], [8, .172, -48.2], [12, .172, -48.2], [12, .172, -47.2],
            [8, .172, -47.2], [6, .172, -47.2]],
    },
    {
        id: 'visit.west-frontage',
        sidewalkId: 'edge.avenue.pedestrian.outer.west',
        waypoints: [[-6, .172, -47.15], [-8, .172, -47.15], [-11, .172, -47.5],
            [-11, .172, -48.2], [-8, .172, -48.2], [-6, .172, -48.2]],
    },
    {
        id: 'visit.promenade',
        sidewalkId: 'edge.avenue.pedestrian.outer.west',
        // Enter at the low end and follow the slope; entering from the side
        // farther south puts the old ground-level route under the platform.
        waypoints: [[-6, .172, -61.9], [-7.65, .3, -62.1], [-7.75, .57, -66],
            [-7.15, .57, -66], [-7.05, .34, -63], [-6, .172, -63.25]],
    },
    {
        id: 'visit.exposition-garden',
        sidewalkId: 'edge.avenue.pedestrian.outer.west',
        // Stay beside the deck until it ends, then take the lower path to the garden.
        waypoints: [[-6, .172, -70.8], [-6.15, .17, -84.8], [-7.95, .17, -85.8], [-8, .17, -87],
            [-8, .16, -89.1], [-8, .16, -102], [-8.5, .16, -105], [-8.5, .16, -107.8], [-5.5, .16, -108.2],
            [-8.1, .16, -108], [-8, .16, -105], [-7.55, .17, -87.5], [-7.4, .17, -85.4],
            [-6, .17, -84.85], [-6, .172, -74.2]],
    },
    {
        id: 'visit.lava-promenade',
        sidewalkId: 'edge.avenue.pedestrian.outer.west',
        followCenterline: true,
        // Join the approach where its south end is level with the sidewalk.
        // Stay in front of the building and return down the same ramp.
        waypoints: [[-6, .172, -47.4], [-7.65, .18, -47.32], [-7.72, .918, -37.9],
            [-7.72, .918, -35.75], [-7.57, .918, -35.46], [-7.37, .918, -35.37],
            [-7.16, .918, -35.62], [-7.16, .918, -37.9],
            [-7.16, .18, -47.33], [-6, .172, -48.17]],
    },
    {
        id: 'visit.east-promenade',
        sidewalkId: 'edge.avenue.pedestrian.outer.east',
        waypoints: [[6, .172, -63.32], [7, .34, -63.2], [7.6, .34, -63], [7.65, .3, -62.2],
            [6, .172, -61.94]],
    },
];
