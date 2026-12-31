import { gardenArc } from './tree-structure.mjs';
import { BULBS } from './xmas-tree.mjs';
// Winter garlands for the pavilion roofs and the bridge rails, built like the big tree's strings: round bulbs
// (slightly tall) on short sockets hanging from a cord that sags in catenaries between hooks. The bulbs carry
// colour and a twinkle phase that grows along the string, so the tree's twinkle material (winter-firs.mjs)
// rolls slow waves of light along each garland. One merged geometry per garland for bulbs and one for the cord.

export const GARLAND = {
  sides: [8, 5],
  // Bulbs every `spacing` metres along a swag, `drop` below the cord on a socket; `sag` at mid-swag.
  pavilion: {
    hooks: 18,
    sag: 0.3,
    spacing: 0.27,
    bulb: 0.062,
    drop: 0.045,
    cord: 0.011,
    under: 0.04,
    out: 0.03
  },
  rail: { sag: 0.3, spacing: 0.26, bulb: 0.048, drop: 0.035, cord: 0.009, out: 0.12, hook: 1.12 },
  // Twinkle phase per metre of string: the brightness wave travels about 5 m per cycle.
  phase: 0.6
};

// Warm white strings with coloured bulbs between them (the tree's palettes), one look per garland kind.
const mixed = BULBS.multi.flatMap((c, i) => [BULBS.gold[i % 2], c]);
export const GARLAND_COLOURS = {
  pavilion: mixed,
  warm: BULBS.gold,
  ice: [BULBS.ice[0], BULBS.gold[0], BULBS.ice[1], BULBS.gold[1]],
  red: [BULBS.red[0], BULBS.gold[0], BULBS.red[1], BULBS.gold[1]]
};

/** 0 at both hooks, 1 at mid-swag: a hanging chain's catenary (k sets how flat its middle is). */
export function catenarySag(s, k = 1.4) {
  const c = Math.cosh(k);
  return (c - Math.cosh(k * (2 * s - 1))) / (c - 1);
}

/**
 * swags: [{ at(s) → Vector3 cord point (s 0…1, sag included), length }]. Returns the bulb geometry
 * (position, normal, color, twinkle), the cord geometry (cord tubes, sockets and hook clips) and the bulb count.
 */
export function createGarland(THREE, swags, { bulb, spacing, drop, cord, colours, sides = GARLAND.sides }) {
  const sphere = new THREE.SphereGeometry(1, ...sides),
    sp = sphere.attributes.position,
    sn = sphere.attributes.normal,
    perSwag = length => Math.max(2, Math.round(length / spacing)),
    total = swags.reduce((n, swag) => n + perSwag(swag.length), 0),
    vertices = total * sp.count,
    Index = vertices < 65535 ? Uint16Array : Uint32Array,
    indices = new Index(total * sphere.index.count),
    position = new Float32Array(vertices * 3),
    normal = new Float32Array(vertices * 3),
    color = new Float32Array(vertices * 3),
    twinkle = new Float32Array(vertices),
    socket = drop + bulb * 0.35,
    base = new THREE.CylinderGeometry(bulb * 0.42, bulb * 0.5, socket, 5, 1, true),
    clip = new THREE.SphereGeometry(cord * 2.6, 5, 3),
    cords = [];
  let count = 0,
    travelled = 0;
  for (const swag of swags) {
    const n = perSwag(swag.length),
      steps = Math.max(6, Math.ceil(swag.length / 0.12)),
      path = Array.from({ length: steps + 1 }, (_, k) => swag.at(k / steps));
    cords.push([
      new THREE.TubeGeometry(gardenArc(THREE, new THREE.CatmullRomCurve3(path)), path.length, cord, 3),
      0,0,0
    ]);
    // A clip at the hook where this swag starts.
    cords.push([clip,path[0].x,path[0].y,path[0].z]);
    for (let j = 0; j < n; j++) {
      const s = (j + 0.5) / n,
        top = swag.at(s),
        centre = top.clone().setY(top.y - drop - bulb * 1.15),
        rgb = colours[count % colours.length],
        phase = (travelled + s * swag.length) * GARLAND.phase;
      cords.push([
        base,
        top.x,top.y-socket/2,top.z
      ]);
      const first = count * sp.count;
      normal.set(sn.array, first * 3);
      for (let k = 0; k < sphere.index.count; k++)
        indices[count * sphere.index.count + k] = first + sphere.index.array[k];
      for (let v = 0; v < sp.count; v++) {
        const dst = 3 * (first + v);
        position[dst] = centre.x + sp.getX(v) * bulb;
        position[dst + 1] = centre.y + sp.getY(v) * bulb * 1.2;
        position[dst + 2] = centre.z + sp.getZ(v) * bulb;
        color[dst] = rgb[0];
        color[dst + 1] = rgb[1];
        color[dst + 2] = rgb[2];
        twinkle[first + v] = phase;
      }
      count++;
    }
    travelled += swag.length;
  }
  sphere.dispose();
  const bulbs = new THREE.BufferGeometry();
  bulbs.setIndex(new THREE.BufferAttribute(indices, 1));
  bulbs.setAttribute('position', new THREE.BufferAttribute(position, 3));
  bulbs.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  bulbs.setAttribute('color', new THREE.BufferAttribute(color, 3));
  bulbs.setAttribute('twinkle', new THREE.BufferAttribute(twinkle, 1));
  bulbs.computeBoundingBox();
  bulbs.computeBoundingSphere();
  const wire = mergeCords(THREE, cords);
  for (const geometry of new Set([base, clip, ...cords.map(part => part[0])])) geometry.dispose();
  return { bulbs, cord: wire, count };
}

// All wire parts here are smooth, indexed tube, cylinder or sphere primitives.
// Keep their exact indices. A clip and a socket are built once per garland.
function mergeCords(THREE,parts){
  let n=0,elements=0;
  for(const [g] of parts){n+=g.attributes.position.count;elements+=g.index.count}
  const pos=new Float32Array(3*n),normal=new Float32Array(3*n),
    index=n<65535?new Uint16Array(elements):new Uint32Array(elements),
    written=new Map(),identity=new THREE.Matrix3();
  let start=0,k=0;
  for(const [g,tx,ty,tz] of parts){
    const src=g.attributes.position.array;
    for(let j=0,o=start*3;j<src.length;j+=3,o+=3){
      const x=src[j],y=src[j+1],z=src[j+2];
      pos[o]=x+0*y+0*z+tx;
      pos[o+1]=0*x+y+0*z+ty;
      pos[o+2]=0*x+0*y+z+tz;
    }
    const copy=written.get(g);
    if(copy)normal.set(copy,start*3);
    else{
      const dest=normal.subarray(start*3,start*3+src.length);
      dest.set(g.attributes.normal.array);
      new THREE.BufferAttribute(dest,3).applyNormalMatrix(identity);
      written.set(g,dest);
    }
    const ids=g.index.array;
    for(let j=0;j<ids.length;j++)index[k++]=start+ids[j];
    start+=g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** Swags hanging under an elliptical roof edge (plan centre z = cz), `hooks` hooks evenly round it. */
export function roofSwags(THREE, { rx, rz, cz, y }, spec = GARLAND.pavilion) {
  const r = 1 + spec.out / Math.max(rx, rz),
    swags = [];
  for (let k = 0; k < spec.hooks; k++) {
    const a0 = (k / spec.hooks) * Math.PI * 2,
      a1 = ((k + 1) / spec.hooks) * Math.PI * 2;
    const at = s => {
      const a = a0 + (a1 - a0) * s;
      return new THREE.Vector3(
        Math.sin(a) * rx * r,
        y - spec.under - spec.sag * catenarySag(s),
        cz + Math.cos(a) * rz * r
      );
    };
    let length = 0;
    for (let q = 1; q <= 8; q++) length += at(q / 8).distanceTo(at((q - 1) / 8));
    swags.push({ at, length });
  }
  return swags;
}

/** Swags between consecutive posts: point(p, h) is the rail-side point at path parameter p, height h. */
export function railSwags(THREE, posts, point, spec = GARLAND.rail) {
  const swags = [];
  for (let k = 1; k < posts.length; k++) {
    const p0 = posts[k - 1],
      p1 = posts[k];
    const at = s => {
      const v = point(p0 + (p1 - p0) * s, spec.hook);
      v.y -= spec.sag * catenarySag(s);
      return v;
    };
    let length = 0;
    for (let q = 1; q <= 8; q++) length += at(q / 8).distanceTo(at((q - 1) / 8));
    swags.push({ at, length });
  }
  return swags;
}

// world871 geometry
