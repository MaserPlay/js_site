import { gardenNormals } from './bake-architecture.mjs';
// More narrow, irregular cliff columns at the existing near-island triangle budget.
// Keep the two random arrays consumed by the old cliff, so scenery placement is stable.
export function createRockGeometry(THREE, radius, depth, offset, profile, contour, random) {
  const near = radius > 11 || radius === 7.8,
    type = profile % 4;
  // Include every corner of the actual 26-sided ground slab. Subdivide selected
  // straight edges on nearby islands; sampling a separate circle left sky gaps.
  const rim = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2,
      b = ((i + 1) / 26) * Math.PI * 2,
      ratio = near ? 0.99 : 1;
    const start = new THREE.Vector3(
      Math.sin(a) * radius * contour(a, profile) * ratio,
      -0.2,
      Math.cos(a) * radius * contour(a, profile) * ratio
    );
    rim.push(start);
    if (near && Math.floor(((i + 1) * 14) / 26) > Math.floor((i * 14) / 26)) {
      const end = new THREE.Vector3(
        Math.sin(b) * radius * contour(b, profile) * ratio,
        -0.2,
        Math.cos(b) * radius * contour(b, profile) * ratio
      );
      rim.push(start.clone().lerp(end, 0.5));
    }
  }
  const n = rim.length;
  const noise = Array.from({ length: 80 }, random),
    faceNoise = Array.from({ length: 64 }, random);
  const points = Array.from({ length: 4 }, (_, j) =>
    Array.from({ length: n }, (_, i) => {
      if (j === 0) return rim[i].clone();
      const a = Math.atan2(rim[i].x, rim[i].z),
        q = noise[(i * 7 + profile * 3) % 80],
        v = noise[(i * 11 + 19) % 80];
      const groove = i % 2 ? 0.88 : 1.01,
        edge = contour(a, profile);
      let r, y;
      if (j === 1) {
        r = radius * edge * groove * (0.96 + q * 0.06);
        y = -depth * (0.13 + v * 0.075 + 0.025 * Math.sin(a * 3 + profile));
      } else if (j === 2) {
        r = radius * edge * groove * ((type === 2 ? 0.82 : 0.75) + q * 0.055);
        y = -depth * (0.49 + v * 0.18 + 0.04 * Math.sin(a * 2));
      } else {
        r = radius * edge * (0.13 + q * 0.17) * (i % 2 ? 0.83 : 1);
        y = -depth * (0.86 + v * 0.22 + (i % 2 ? -0.065 : 0.05));
      }
      return new THREE.Vector3(Math.sin(a) * r + offset * j * 0.82, y, Math.cos(a) * r);
    })
  );
  const positions = [],
    colors = [];
  const emit = (a, b, c, tone) => {
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z);
      const top = Math.max(0, 1 + p.y / (depth * 0.22));
      colors.push(tone * (0.9 + top * 0.07), tone * (0.9 + top * 0.045), tone * (0.98 - top * 0.045));
    }
  };
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n,
        a = points[j][i],
        b = points[j + 1][i],
        c = points[j][k],
        d = points[j + 1][k];
      // Color stays along the column, avoiding black horizontal stripes around every island.
      const tone =
        0.73 + 0.14 * Math.sin((i / n) * Math.PI * 2 + 0.7) + faceNoise[(i * 3 + profile) % 64] * 0.11;
      if ((i + profile) % 2) {
        emit(a, b, d, tone);
        emit(a, d, c, tone * 0.99);
      } else {
        emit(a, b, c, tone);
        emit(c, b, d, tone * 0.99);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('terrainPoint', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.userData.rim = rim;
  gardenNormals(THREE, g);
  return g;
}

// The grass slab spans LIP.bottom..0.2 (island-local metres). inset: how far the soil face sits under the
// slab edge; soil: soil band depth; tuck/swell: how far the rock recedes under the lip and comes back lower.
export const LIP = { bottom: 0, inset: 0.17, soil: 0.3, tuck: 0.3, swell: 0.22 };
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Realistic basalt cliff on the same silhouette and random draws as createRockGeometry:
// a dense, smooth-shaded skin with column facets, crevices and a closed tip below.
export function createBasaltGeometry(THREE, radius, depth, offset, profile, contour, random) {
  const near = radius > 11 || radius === 7.8,
    type = profile % 4,
    rim = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2,
      b = ((i + 1) / 26) * Math.PI * 2,
      ratio = near ? 0.99 : 1;
    const start = new THREE.Vector3(
      Math.sin(a) * radius * contour(a, profile) * ratio,
      -0.2,
      Math.cos(a) * radius * contour(a, profile) * ratio
    );
    rim.push(start);
    if (near && Math.floor(((i + 1) * 14) / 26) > Math.floor((i * 14) / 26)) {
      const end = new THREE.Vector3(
        Math.sin(b) * radius * contour(b, profile) * ratio,
        -0.2,
        Math.cos(b) * radius * contour(b, profile) * ratio
      );
      rim.push(start.clone().lerp(end, 0.5));
    }
  }
  const n = rim.length,
    noise = Array.from({ length: 80 }, random),
    faceNoise = Array.from({ length: 64 }, random);
  const control = Array.from({ length: 4 }, (_, j) =>
    Array.from({ length: n }, (_, i) => {
      if (j === 0) return rim[i].clone();
      const a = Math.atan2(rim[i].x, rim[i].z),
        q = noise[(i * 7 + profile * 3) % 80],
        v = noise[(i * 11 + 19) % 80],
        groove = i % 2 ? 0.88 : 1.01,
        edge = contour(a, profile);
      let r, y;
      if (j === 1) {
        r = radius * edge * groove * (0.96 + q * 0.06);
        y = -depth * (0.13 + v * 0.075 + 0.025 * Math.sin(a * 3 + profile));
      } else if (j === 2) {
        r = radius * edge * groove * ((type === 2 ? 0.82 : 0.75) + q * 0.055);
        y = -depth * (0.49 + v * 0.18 + 0.04 * Math.sin(a * 2));
      } else {
        r = radius * edge * (0.13 + q * 0.17) * (i % 2 ? 0.83 : 1);
        y = -depth * (0.86 + v * 0.22 + (i % 2 ? -0.065 : 0.05));
      }
      return new THREE.Vector3(Math.sin(a) * r + offset * j * 0.82, y, Math.cos(a) * r);
    })
  );
  const tip = new THREE.Vector3(offset * 3.1, -depth * 1.05, 0);
  const catmull = (p0, p1, p2, p3, t) => {
    const t2 = t * t,
      t3 = t2 * t;
    return new THREE.Vector3()
      .addScaledVector(p0, -0.5 * t3 + t2 - 0.5 * t)
      .addScaledVector(p1, 1.5 * t3 - 2.5 * t2 + 1)
      .addScaledVector(p2, -1.5 * t3 + 2 * t2 + 0.5 * t)
      .addScaledVector(p3, 0.5 * t3 - 0.5 * t2);
  };
  const S = near ? 3 : 2,
    columns = n * S,
    bands = [4, 5, 4, 3];
  const hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7 + profile * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const rowCount = 2 + bands.reduce((a, b) => a + b, 0);
  const positions = new Float32Array((columns * rowCount + 1) * 3);
  const colors = new Float32Array(positions.length);
  const indices = new Uint16Array(columns * (6 * (rowCount - 1) + 3));
  let xyz = 0, rgb = 0, element = 0;
  // Turf lip (owner M18: a light seam showed between the grass slab and the rock, which bulged out under
  // it and caught the sky). The slab underside is the 26-gon at LIP.bottom; the cliff now starts inside the
  // slab, shows a soil band under the overhang and tucks the rock in below it, so nothing faces up there.
  const edgeRatio = near ? 0.99 : 1,
    tuckScale = Math.min(1, Math.max(0.5, radius / 9)),
    // The same polygon edge is intersected by many samples in every
    // band. Evaluate each corner once at its original angle.
    step = (Math.PI * 2) / 26,
    sides = [];
  // Keep the 28 original samples in their exact order. Only the numerator and
  // the two increments per edge are needed for all later ray intersections.
  let prevX, prevZ;
  for (let k = 0; k < 28; ++k) {
    const q = k * step, r = radius * contour(q, profile) * edgeRatio;
    const x = Math.sin(q) * r, z = Math.cos(q) * r;
    if (k) {
      const dx = x - prevX, dz = z - prevZ;
      sides.push({ dx, dz, cross: prevX * dz - prevZ * dx });
    }
    prevX = x;
    prevZ = z;
  }
  const lipEdge = (a, ex, ez) => {
    const k = Math.floor((((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / step);
    const side = sides[k];
    return side.cross / (ex * side.dz - ez * side.dx);
  };
  let rows = 0;
  const foot = new Float64Array(2 * columns), facets = [];
  // Cubic samples across a column do not depend on the vertical band.
  // Keep all arithmetic in double precision until geometry attributes
  // are written. The interior controls and the tip are only read below.
  const rails = Array.from({ length: columns }, (_, c) => {
    const u = c / S, i = Math.floor(u), f = u - i;
    const sample = row => catmull(row[(i - 1 + n) % n], row[i], row[(i + 1) % n], row[(i + 2) % n], f);
    const edge = sample(control[0]);
    const lip = Math.atan2(edge.x, edge.z), ex = Math.sin(lip), ez = Math.cos(lip);
    return {
      curve: [edge.clone().setY(edge.y + 0.4), edge, sample(control[1]), sample(control[2]), sample(control[3]), tip, tip],
      ex, ez, edge: lipEdge(lip, ex, ez), insetNoise: 0.04 * hash(c, 5),
      shade: 0.73 + 0.14 * Math.sin((c / columns) * Math.PI * 2 + 0.7) +
        faceNoise[(i * 3 + profile) % 64] * 0.11
    };
  });
  // Soil rows: hidden inside the slab, just under its overhang, and the foot of the soil band.
  for (const [y, inset] of [
    [LIP.bottom + 0.1, LIP.inset + 0.2],
    [LIP.bottom - 0.02, LIP.inset]
  ]) {
    for (let c = 0; c < columns; c++) {
      const rail = rails[c], radiusAtLip = rail.edge - (inset + rail.insetNoise);
      positions[xyz++] = rail.ex * radiusAtLip; positions[xyz++] = y; positions[xyz++] = rail.ez * radiusAtLip;
      colors[rgb++] = 0.5; colors[rgb++] = 0.45; colors[rgb++] = 0.4;
    }
    rows++;
  }
  // Each row has one set of Catmull-Rom weights. Preserve r186's original
  // accumulation order, retaining doubles and no references to the scratch point.
  const p = new THREE.Vector3();
  for (let band = 0; band < 4; band++)
    for (let r = 0; r < bands[band]; r++) {
      const t = r / bands[band], t2 = t * t, t3 = t2 * t;
      const k0 = -0.5 * t3 + t2 - 0.5 * t, k1 = 1.5 * t3 - 2.5 * t2 + 1,
        k2 = -1.5 * t3 + 2 * t2 + 0.5 * t, k3 = 0.5 * t3 - 0.5 * t2;
      for (let c = 0; c < columns; c++) {
        const curve = rails[c].curve;
        p.set(0, 0, 0).addScaledVector(curve[band], k0).addScaledVector(curve[band+1], k1)
          .addScaledVector(curve[band+2], k2).addScaledVector(curve[band+3], k3);
        let a = Math.atan2(p.x, p.z), lean;
        const ex = Math.sin(a), ez = Math.cos(a), rimDistance = lipEdge(a, ex, ez);
        if (band === 0 && r === 0) {
          const y = LIP.bottom - LIP.soil - 0.07 * hash(c, 6);
          const dist = rimDistance - (LIP.inset + 0.05 + 0.04 * hash(c, 7));
          p.set(ex * dist, y, ez * dist);
          lean = Math.hypot(p.x, p.z);
          foot[c] = y;
          foot[c + columns] = lean - 0.03;
          a = Math.atan2(p.x, p.z);
        } else {
          if (band === 0) p.y = Math.min(p.y, foot[c] - 0.15 * r);
          const d = LIP.bottom - p.y,
            under = d < 1.4 ? foot[c + columns] : Infinity,
            limit =
              Math.min(under, rimDistance) -
              LIP.inset -
              0.06 -
              tuckScale * (LIP.tuck * smooth(0.3, 1.1, d) - LIP.swell * smooth(1.4, 3.4, d));
          lean = Math.hypot(p.x, p.z);
          if (lean > limit) {
            p.x *= limit / lean;
            p.z *= limit / lean;
            // Even proportional scaling can change the angle by an ulp.
            a = Math.atan2(p.x, p.z);
            lean = Math.hypot(p.x, p.z);
          }
        }
        const fromTop = Math.max(0, -0.2 - p.y),
          w = Math.min(1, fromTop / 1.2);
        // Basalt columns: stepped radial facets, vertical crevices and a few horizontal ledges.
        const facet = Math.floor((a / (Math.PI * 2)) * columns * 0.5 + 40),
          col = (facets[facet] ??= hash(facet, 0)),
          crevice = Math.pow(Math.abs(Math.sin(a * columns * 0.25 + col * 6)), 18);
        const wave = Math.sin(p.y * 1.7 + col * 3), ledge = wave <= 0 ? 0 : Math.pow(wave, 24);
        const inward =
          w * (0.05 * col + 0.07 * crevice + 0.04 * ledge + 0.03 * hash(facet, Math.floor(p.y * 1.4)));
        if (lean > 1e-4) {
          p.x -= (p.x / lean) * inward * radius * 0.22;
          p.z -= (p.z / lean) * inward * radius * 0.22;
        }
        positions[xyz++] = p.x; positions[xyz++] = p.y; positions[xyz++] = p.z;
        const tone =
            rails[c].shade *
            (1 - 0.32 * crevice - 0.12 * ledge) *
            (0.92 + 0.16 * col),
          top = Math.max(0, 1 + p.y / (depth * 0.22));
        colors[rgb++] = tone * (0.9 + top * 0.07);
        colors[rgb++] = tone * (0.9 + top * 0.045);
        colors[rgb++] = tone * (0.98 - top * 0.045);
      }
      rows++;
    }
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < columns; c++) {
      const a = r * columns + c,
        b = r * columns + ((c + 1) % columns),
        d = (r + 1) * columns + c,
        e = (r + 1) * columns + ((c + 1) % columns);
      indices[element++] = a; indices[element++] = d; indices[element++] = b;
      indices[element++] = b; indices[element++] = d; indices[element++] = e;
    }
  const tipIndex = xyz / 3;
  positions.set([tip.x, tip.y, tip.z], xyz);
  colors.set([0.6, 0.6, 0.64], rgb);
  for (let c = 0; c < columns; c++) {
    indices[element++] = (rows - 1) * columns + c;
    indices[element++] = tipIndex;
    indices[element++] = (rows - 1) * columns + ((c + 1) % columns);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('terrainPoint', new THREE.BufferAttribute(positions.slice(), 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.userData.rim = rim;
  // The skin is a grid of rows (rim to the ring above the tip) by columns around, in that vertex order: the vines
  // read it to lie along the rock (vine-drape.mjs).
  g.userData.grid = { columns, rows };
  gardenNormals(THREE, g);
  return g;
}

// A weathered boulder: a smooth, indexed icosphere with lumpy displacement, a flattened base that sits
// on the ground and a slightly squared top. terrainPoint drives the basalt relief and moss shader.
export function createBoulderGeometry(THREE, { detail = 1, seed = 3 } = {}) {
  const source = new THREE.IcosahedronGeometry(1, detail),
    p = source.attributes.position,
    index = new Map(),
    positions = [],
    indices = [];
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 1e4)).join(',');
    let k = index.get(key);
    if (k === undefined) {
      k = positions.length / 3;
      index.set(key, k);
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    indices.push(k);
  }
  source.dispose();
  const lump = (x, y, z) =>
    0.11 * Math.sin(x * 2.3 + seed) * Math.cos(z * 1.9 - seed * 0.7) +
    0.07 * Math.sin(y * 3.1 + x * 1.3 + seed * 1.9) +
    0.045 * Math.cos(z * 4.7 + y * 2.1 - seed);
  const colors = [];
  for (let i = 0; i < positions.length; i += 3) {
    let x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    const r = 1 + lump(x, y, z);
    x *= r;
    y *= r;
    z *= r;
    if (y < -0.32) y = -0.32 + (y + 0.32) * 0.22;
    if (y > 0.7) y = 0.7 + (y - 0.7) * 0.6;
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
    const tone = 0.74 + (0.2 * (y + 0.32)) / 1.02 + 0.06 * Math.sin(x * 5.1 + z * 3.7 + seed);
    colors.push(tone * 0.96, tone * 0.95, tone);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute(
    'terrainPoint',
    new THREE.Float32BufferAttribute(
      positions.map(v => v * 2.2),
      3
    )
  );
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  gardenNormals(THREE, g);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
