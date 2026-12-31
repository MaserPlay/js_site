// Static, double-sided triangles and horizontal rays only. Split by world
// height once, preserving triangle order in each band. Uses THREE's exact
// local-space intersection and world-space distance for the nearest hit.
export function horizontalProbe(THREE, geometry, matrix, heights, lateral = null) {
  const position = geometry.attributes.position, index = geometry.index;
  const start = Math.max(0, geometry.drawRange.start);
  const end = Math.min(index ? index.count : position.count, geometry.drawRange.start + geometry.drawRange.count);
  const inverse = matrix.clone().invert();
  const ray = new THREE.Ray(), a = new THREE.Vector3(), b = a.clone(), c = a.clone(), point = a.clone();
  const hit = { point: a.clone(), distance: 0 };
  const size = 64, bands = Array.from({ length: size }, () => []);
  const scale = size / Math.max(1e-6, heights[1] - heights[0]);
  const band = y => Math.max(0, Math.min(size - 1, Math.floor((y - heights[0]) * scale)));
  const margin = 1e-3;
  const vertex = j => index ? index.getX(j) : j;
  const y = new Float64Array(position.count);
  const s = lateral ? new Float64Array(position.count) : null;
  for (let i = 0; i < position.count; ++i) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix);
    y[i] = point.y;
    if (s) {
      const { lip, across } = lateral;
      s[i] = (point.x - lip.x) * across.x + (point.z - lip.z) * across.z;
    }
  }
  for (let j = start; j + 2 < end; j += 3) {
    const u = vertex(j), v = vertex(j + 1), w = vertex(j + 2);
    const y0 = Math.min(y[u], y[v], y[w]) - margin;
    const y1 = Math.max(y[u], y[v], y[w]) + margin;
    if (y1 < heights[0] || y0 > heights[1]) continue;
    const lo = s ? Math.min(s[u], s[v], s[w]) - margin : -Infinity;
    const hi = s ? Math.max(s[u], s[v], s[w]) + margin : Infinity;
    if (s && (hi < lateral.sides[0] || lo > lateral.sides[1])) continue;
    const item = { u, v, w, y0, y1, lo, hi };
    const stop = band(y1);
    for (let k = band(y0); k <= stop; ++k) bands[k].push(item);
  }
  // The result is borrowed. Neither caller retains it past the next ray.
  return (origin, direction, limit = Infinity, side = 0) => {
    ray.set(origin, direction).applyMatrix4(inverse);
    let found = false;
    hit.distance = limit;
    for (const tri of bands[band(origin.y)]) {
      if (origin.y < tri.y0 || origin.y > tri.y1 || side < tri.lo || side > tri.hi) continue;
      a.fromBufferAttribute(position, tri.u);
      b.fromBufferAttribute(position, tri.v);
      c.fromBufferAttribute(position, tri.w);
      if (ray.intersectTriangle(a, b, c, false, point) === null) continue;
      point.applyMatrix4(matrix);
      const distance = origin.distanceTo(point);
      if (distance > hit.distance || (found && distance === hit.distance)) continue;
      hit.distance = distance;
      hit.point.copy(point);
      found = true;
    }
    return found ? hit : null;
  };
}
