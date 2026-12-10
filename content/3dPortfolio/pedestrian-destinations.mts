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
        waypoints: [[-6, .172, -65], [-7.15, .16, -66], [-7.35, .16, -70.5],
            [-7.15, .16, -73], [-6, .172, -73.3]],
    },
    {
        id: 'visit.exposition-garden',
        sidewalkId: 'edge.avenue.pedestrian.outer.west',
        waypoints: [[-6, .172, -70.8], [-7.6, .16, -71.7], [-7.6, .16, -82], [-7.8, .16, -87],
            [-8, .16, -89.1], [-8, .16, -102], [-8.5, .16, -105], [-8.5, .16, -107.8], [-5.5, .16, -108.2],
            [-8.1, .16, -108], [-8, .16, -105], [-8, .16, -87], [-7.3, .16, -77], [-7.2, .16, -74.7], [-6, .172, -74.2]],
    },
    {
        id: 'visit.east-promenade',
        sidewalkId: 'edge.avenue.pedestrian.outer.east',
        waypoints: [[6, .172, -73.3], [7, .16, -72.5], [7.4, .16, -69.2], [7.1, .16, -66],
            [6, .172, -65]],
    },
];
