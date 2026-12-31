import { gardenNormals } from './bake-architecture.mjs';
export const WINTER_FOLIAGE_SCALE = 0.83;

function clipPolygon(vertices, distance, positive = true) {
  const output = [],
    sign = positive ? 1 : -1;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length],
      da = distance(a.p) * sign,
      db = distance(b.p) * sign;
    if (da >= -1e-9) output.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      output.push({ p: a.p.clone().lerp(b.p, t), uv: a.uv.clone().lerp(b.uv, t), boundary: true });
    }
  }
  return output;
}
function sourceTriangles(THREE, geometry) {
  const p = geometry.attributes.position,
    uv = geometry.attributes.uv,
    index = geometry.index,
    triangles = [];
  for (let i = 0; i < (index ? index.count : p.count); i += 3) {
    const vertices = [];
    for (let k = 0; k < 3; k++) {
      const n = index ? index.getX(i + k) : i + k;
      vertices.push({
        p: new THREE.Vector3().fromBufferAttribute(p, n),
        uv: uv ? new THREE.Vector2().fromBufferAttribute(uv, n) : new THREE.Vector2(),
        boundary: false
      });
    }
    triangles.push(vertices);
  }
  return triangles;
}
function resultGeometry(THREE, polygons, offset = 0, skirts = false, intermediate = false) {
  const positions = [],
    uvs = [];
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const emit = (a, b, c) => {
    if (ab.subVectors(b.p, a.p).cross(ac.subVectors(c.p, a.p)).lengthSq() < 1e-16) return;
    for (const v of [a, b, c]) {
      positions.push(v.p.x, v.p.y, v.p.z);
      uvs.push(v.uv.x, v.uv.y);
    }
  };
  for (const polygon of polygons) {
    const top = offset ? polygon.map(v => ({ ...v, p: v.p.clone().add(new THREE.Vector3(0, offset, 0)) })) : polygon;
    for (let i = 1; i < top.length - 1; i++) emit(top[0], top[i], top[i + 1]);
    if (skirts)
      for (let i = 0; i < polygon.length; i++) {
        const j = (i + 1) % polygon.length;
        if (polygon[i].boundary && polygon[j].boundary) {
          emit(top[i], polygon[i], top[j]);
          emit(polygon[i], polygon[j], top[j]);
        }
      }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (!intermediate) {
    gardenNormals(THREE, geometry);
    geometry.computeBoundingBox();
  }
  return geometry;
}

// Snow follows the same canopy facets, with a shallow lip touching the source
// surface. It is not an independent flattened sphere above a smaller crown.
export function surfaceSnow(THREE, geometry, lowerY = 0.12, thickness = 0.025) {
  const distance = p =>
    p.y -
    lowerY -
    0.075 * Math.sin(Math.atan2(p.x, p.z) * 3 + 0.4) -
    0.035 * Math.cos(Math.atan2(p.x, p.z) * 5);
  const polygons = sourceTriangles(THREE, geometry)
    .map(triangle => clipPolygon(triangle, distance))
    .filter(p => p.length >= 3);
  return resultGeometry(THREE, polygons, thickness, true);
}

// Subtract a convex water corridor from an already holed snow sheet, including
// transformed/irregular islands. Partitioning triangles preserves UVs and does
// not add overlapping holes to Shape/Earcut.
function subtractPlanes(THREE, geometry, matrixWorld, center, flow, across, planes, intermediate = false) {
  const polygons = [], local = new THREE.Vector3(), distances = [];
  // Project each original or newly clipped point once, not once for
  // both ends of each edge on both sides of every plane.
  function project(v) {
    local.copy(v.p).applyMatrix4(matrixWorld).sub(center);
    v.across = local.dot(across);
    v.along = local.dot(flow);
    return v;
  }
  function edge(a, b, da, db) {
    const t = da / (da - db);
    return project({ p: a.p.clone().lerp(b.p, t), uv: a.uv.clone().lerp(b.uv, t), boundary: true });
  }
  for (const triangle of sourceTriangles(THREE, geometry)) {
    let remaining = triangle;
    for (const v of triangle) project(v);
    for (const plane of planes) {
      const n = remaining.length;
      if (n < 3) break;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; ++i) {
        const d = distances[i] = plane(remaining[i]);
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      if (lo > 1e-9) continue;
      if (hi < -1e-9) { polygons.push(remaining); break; }
      // Match the two signed boundary tests, including exactly-zero
      // vertices, and emit the same polygons in the same order.
      const inside = [], outside = [];
      for (let i = 0; i < n; ++i) {
        const j = (i + 1) % n, a = remaining[i], b = remaining[j];
        const da = distances[i], db = distances[j];
        if (-da >= -1e-9) outside.push(a);
        if (da >= -1e-9) inside.push(a);
        // A strict sign change gives exactly the same interpolation on
        // either side. At zero retain the distinct original classifications.
        const out = (-da >= 0) !== (-db >= 0), into = (da >= 0) !== (db >= 0);
        if (out || into) {
          const hit = into ? edge(a, b, da, db) : edge(a, b, -da, -db);
          if (out) outside.push(hit);
          if (into) inside.push(hit);
        }
      }
      if (outside.length >= 3) polygons.push(outside);
      remaining = inside;
    }
  }
  return resultGeometry(THREE, polygons, 0, false, intermediate);
}
export function cutSnowOutlet(THREE, geometry, matrixWorld, center, flow, across, start, end, halfWidth) {
  return subtractPlanes(THREE, geometry, matrixWorld, center, flow, across, [
    v => v.along - start,
    v => end - v.along,
    v => halfWidth - v.across,
    v => halfWidth + v.across
  ]);
}
export function cutSnowBasin(THREE, geometry, matrixWorld, center, flow, across, rx, rz, intermediate = false) {
  const planes = Array.from({ length: 32 }, (_, i) => {
    const angle = (i / 32) * Math.PI * 2, sine = Math.sin(angle), cosine = Math.cos(angle);
    return v => 1 - (v.across / rx) * sine - (v.along / rz) * cosine;
  });
  return subtractPlanes(THREE, geometry, matrixWorld, center, flow, across, planes, intermediate);
}
