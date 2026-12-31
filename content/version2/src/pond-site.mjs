// Where a project island puts its pond and fall.
//
// The pond is a basin about 3.8 m across with an outlet channel, seven rim stones and two flank boulders, 4.9 m deep behind
// the lip of its fall. The old fixed site (east coast, z 7.5, flowing east) left only 2.9-4.3 m between the rear path's edge
// (x 5.6) and the lip, so on six of the seven islands the path ran over the water, buried 3-5 rim stones under the paving and
// clipped the pond (up to 45 % of its surface). pickPondSite() keeps the old site where its whole footprint is clear (the
// stone-gallery island) and otherwise takes the roomiest site that clears every paved or built shape, the walking route, the
// fixed trees and the island's own edge.
// Local frame as in world.mjs: x along the route tangent, z outward from the ring, the island's centre at z = centreZ.

// waterfall() geometry, in metres: the basin centre lies `back` behind the lip; the stone ring is 1.12 x the basin radii
// (1.885 across, 1.782 along the flow); the seven rim stones stand on a (2.03, 1.925) ellipse (t = 0.35 pi .. 1.65 pi, the
// upstream side) and reach `stone` further; the flank boulders stand `aside` beside the lip and reach `reach`.
export const POND = {
  back: 2.916,
  ring: [2.11, 2.0],
  stoneEllipse: [2.03, 1.925],
  stone: 0.4,
  flank: { aside: 1.59, back: 0.45, reach: 0.7 },
  outlet: [2.3, 3.5],
  channel: 0.8,
  // a fixed tree keeps `treeKeep` from the stones' outer reach; a tree that may move keeps `moveKeep`, else goes `moveBehind`
  // behind the basin centre (the landward bank)
  treeKeep: 0.6,
  moveKeep: 1.0,
  moveBehind: 3.8
};
// Preference after the old site: the rear-west shoulder (where all six pavilion islands have room), then the rest.
export const POND_SECTORS = [
  [322, 340],
  [296, 321],
  [20, 46],
  [255, 295],
  [0, 360]
];

const inside = (x, z, polygon) => {
  let c = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i],
      [xj, zj] = polygon[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};
const edgeDistance = (x, z, polygon) => {
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i],
      [bx, bz] = polygon[(i + 1) % polygon.length],
      dx = bx - ax,
      dz = bz - az,
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    min = Math.min(min, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return min;
};
// Signed distance to a polygon: negative inside.
export const polygonDistance = (x, z, polygon) =>
  (inside(x, z, polygon) ? -1 : 1) * edgeDistance(x, z, polygon);

// The pond's parts as local points, for a lip and an outward unit flow.
export function pondParts(lip, flow, g = POND) {
  const across = { x: -flow.z, z: flow.x },
    centre = { x: lip.x - flow.x * g.back, z: lip.z - flow.z * g.back },
    at = (u, v) => [centre.x + flow.x * u + across.x * v, centre.z + flow.z * u + across.z * v],
    reach = [g.stoneEllipse[0] + g.stone, g.stoneEllipse[1] + g.stone],
    ring = [],
    stones = [],
    channel = [],
    envelope = [];
  for (let k = 0; k < 24; k++) {
    const t = (k / 24) * Math.PI * 2;
    ring.push(at(Math.cos(t) * g.ring[1], Math.sin(t) * g.ring[0]));
  }
  for (let j = 0; j < 7; j++) {
    const t = Math.PI * 0.35 + (j / 6) * Math.PI * 1.3;
    stones.push(at(Math.cos(t) * g.stoneEllipse[1], Math.sin(t) * g.stoneEllipse[0]));
  }
  const flanks = [-1, 1].map(side => [
    lip.x - flow.x * g.flank.back + across.x * side * g.flank.aside,
    lip.z - flow.z * g.flank.back + across.z * side * g.flank.aside
  ]);
  for (let u = g.outlet[0]; u <= g.outlet[1] + 1e-9; u += 0.4)
    for (const v of [-g.channel, 0, g.channel]) channel.push(at(u, v));
  // everything a tree must not stand in: the basin out to the stones' outer reach, and the outlet
  for (let u = -reach[1]; u <= reach[1] + 1e-9; u += 0.3)
    for (let v = -reach[0]; v <= reach[0] + 1e-9; v += 0.3)
      if ((u / reach[1]) ** 2 + (v / reach[0]) ** 2 <= 1) envelope.push(at(u, v));
  envelope.push(...channel);
  return { ring, stones, flanks, channel, envelope, centre };
}

// contour/radius/stretch/style: the island's outline (as in world.mjs); legacy: { lip, flow } the old site; blockers:
// [{ polygon: [[x, z]...], clearance }] paved or built shapes; route: [[x, z]...] walking-route samples (kept routeClearance
// from the basin and stones); trunks: [[x, z]...] fixed trees; mover: [x, z] a tree that stays unless the pond needs its place.
export function pickPondSite({
  contour,
  radius,
  stretch,
  style,
  centreZ = 6.35,
  legacy,
  blockers,
  route = [],
  routeClearance = 3,
  trunks = [],
  mover = null,
  bay872 = null,
  alcove871 = 0
}) {
  const outline = Array.from({ length: 26 }, (_, k) => {
    const a = (k / 26) * Math.PI * 2,
      r = radius * 0.99 * contour(a, style);
    return [Math.sin(a) * r * stretch, centreZ + (Math.cos(a) * r) / stretch];
  });
  // Smallest slack over every constraint (>= 0 means the whole footprint clears).
  let routeUpper = -Infinity;
  for(const p of route) if(p[1]>routeUpper)routeUpper=p[1];
  const slack = (lip, flow, trees, g = POND) => {
    const { ring, stones, flanks, channel, envelope } = pondParts(lip, flow, g);
    let min = Infinity;
    for (const [x, z] of ring) min = Math.min(min, -polygonDistance(x, z, outline) - 0.1);
    for (const [x, z] of stones) min = Math.min(min, -polygonDistance(x, z, outline) - g.stone);
    for (const { polygon, clearance } of blockers) {
      for (const [x, z] of [...ring, ...channel])
        min = Math.min(min, polygonDistance(x, z, polygon) - clearance);
      for (const [x, z] of stones)
        min = Math.min(min, polygonDistance(x, z, polygon) - clearance - g.stone);
      for (const [x, z] of flanks)
        min = Math.min(min, polygonDistance(x, z, polygon) - clearance - g.flank.reach);
    }
    for (const [x, z] of envelope)
      for (const [tx, tz, keep] of trees) min = Math.min(min, Math.hypot(x - tx, z - tz) - keep);
    for (const [x, z] of [...ring, ...stones])
      if (z-routeUpper-routeClearance < min) for (const [rx, rz] of route) min = Math.min(min, Math.hypot(x - rx, z - rz) - routeClearance);
    return min;
  };
  const fixed = trunks.map(([x, z]) => [x, z, POND.treeKeep]);
  // The roomiest site of one sector for a set of trees (null-safe: returns the best even when it does not clear).
  const bestIn = (from, to, trees) => {
    let best = null;
    for (let deg = from; deg <= to; deg++) {
      // the lip stands 4 % beyond the turf edge, as waterfall() has always been placed; flow along the outline's outward normal
      const a = (deg / 180) * Math.PI,
        r = radius * contour(a, style),
        ex = Math.sin(a) * r * stretch,
        ez = centreZ + (Math.cos(a) * r) / stretch;
      let nx = ex / (stretch * stretch),
        nz = (ez - centreZ) * stretch * stretch;
      const n = Math.hypot(nx, nz);
      nx /= n;
      nz /= n;
      const lip = { x: Math.sin(a) * r * 1.04 * stretch, z: centreZ + (Math.cos(a) * r * 1.04) / stretch },
        flow = { x: nx, z: nz },
        candidate = {
          name: 'sector',
          deg,
          x: lip.x,
          z: lip.z,
          angle: Math.atan2(nx, nz),
          flow,
          slack: slack(lip, flow, trees)
        };
      if (!best || candidate.slack > best.slack) best = candidate;
    }
    return best;
  };
  const withMover = site => ({ ...site, mover });
  const moved = site => {
    const c = { x: site.x - site.flow.x * POND.back, z: site.z - site.flow.z * POND.back };
    return {
      ...site,
      mover: [c.x - site.flow.x * POND.moveBehind, c.z - site.flow.z * POND.moveBehind],
      moved: true
    };
  };
  const old = {
    name: 'legacy',
    x: legacy.lip.x,
    z: legacy.lip.z,
    angle: Math.atan2(legacy.flow.x, legacy.flow.z),
    flow: legacy.flow
  };
  const keeper = mover ? [...fixed, [mover[0], mover[1], POND.moveKeep]] : fixed;
  if (bay872!==null && centreZ===6.35) {
    const edge=t=>{
      const r=radius*1.04*contour(t,style);
      return {x:Math.sin(t)*r*stretch,z:centreZ+Math.cos(t)*r/stretch};
    };
    const site=bayByOutline872(style,bay872,edge,keeper,slack);
    if(site)return withMover(site);
  }
  const kept = { ...old, slack: slack(legacy.lip, legacy.flow, keeper) };
  if (kept.slack >= 0 && alcove871 > 0 && centreZ === 6.35 && legacy.lip.z === 7.5 &&
      legacy.flow.x === 1 && legacy.flow.z === 0) {
    const lip = alcoveLip871(alcove871, contour, radius, stretch, style, centreZ);
    const extra = slack(lip, legacy.flow, keeper);
    if (extra >= 0.20) return withMover({ ...old, ...lip, name: "alcove871", slack: extra });
  }
  if (kept.slack >= 0) return withMover(kept);
  // Per sector, in order of preference: prefer moving the pond a little over moving the tree; only if no site of the sector
  // clears the tree does the tree take the landward bank.
  let fallback = null;
  for (const [from, to] of POND_SECTORS) {
    const keep = bestIn(from, to, keeper);
    if (keep.slack >= 0) return withMover(keep);
    if (mover) {
      const free = bestIn(from, to, fixed);
      if (free.slack >= 0) return moved(free);
    }
    if (!fallback || keep.slack > fallback.slack) fallback = keep;
  }
  return withMover(fallback);
}

function alcoveLip871(z, contour, radius, stretch, style, centreZ) {
  let low = 0, high = 20;
  const along = (z - centreZ) * stretch;
  for (let i = 0; i < 14; i++) {
    const x = (low + high) / 2, a = Math.atan2(x / stretch, along);
    if (Math.hypot(x / stretch, along) <= radius * contour(a, style)) low = x;
    else high = x;
  }
  return { x: low * 1.04, z };
}

function bayByOutline872(style,seed,edge,trees,slack){
  // Coastal shelves keyed by silhouette, not by project order or by locale.
  // Bearing at the coast, transverse radius, downstream radius and distance to the lip.
  const plan = [
    [272,1.25,1.1,2.58],
    [83,2.35,1.72,3.82],
    [346,2.94,2.76,5.08],
    [282,1.8,1.52,3.47],
    [43,2.1,2.5,4.27],
    [277,2.67,2.22,3.9],
    [96,1,1.03,2.42],
    [70,3.9,2.94,5]
  ][style===5 && seed%7===6 ? 7 : style];
  if(!plan) return null;
  const [bearing,rx,rz,back]=plan,a=bearing*Math.PI/180;
  const left=edge(a-.09),right=edge(a+.09),lip=edge(a);
  const angle=Math.atan2(left.z-right.z,right.x-left.x);
  const flow={x:Math.sin(angle),z:Math.cos(angle)};
  const basin872=basinBySize872(rx,rz,back),{streamWidth,rockFactor}=basin872;
  // Reject an unsuitable composition if a pavilion, tree, road or shore changes.
  // Includes the real channel distance and a conservative reserve for rim stones.
  const footprint={back,ring:[rx*1.09,rz*1.09],stoneEllipse:[rx*1.06,rz*1.06],
    stone:.42*rockFactor,flank:{aside:streamWidth*.5+.78*rockFactor,reach:.76*rockFactor,back:.45},
    outlet:[back-rz*.69,back+.4],channel:streamWidth*.5+.16};
  const safety=slack(lip,flow,trees,footprint);
  return safety>=.08?{name:'bay872',...lip,angle,flow,slack:safety,basin872}:null;
}

export function basinBySize872(rx,rz,back){
  const scale=Math.min(1,Math.max(0,(Math.sqrt(rx*rz)-.92)/2.38));
  const volume=.08+.92*scale;
  const streamWidth=Math.min(.59*rx,.16+1.58*volume);
  const rockFactor=Math.min(1,.61+.64*volume);
  const basin872={rx,rz,back,inset:0,reservedZ:rz,depth:.31+.88*Math.sqrt(scale),streamWidth,volume,rockFactor};
  return basin872;
}
