import { gardenNormals } from './bake-architecture.mjs';
// The garden's ponds and falls: lakeBasin cuts a pool into an island top (turf, snow and bank rings, the shore
// and its rim stones), and waterfall pours a fall from an island's edge into its pool (the falling sheet, its
// mouth on the lip, the flank boulders). world.mjs creates both while it builds a garden (buildWorldSteps) and
// hands over the scene parts they build into.
import * as THREE from './vendor/three.module.js';
import { cutSnowOutlet, cutSnowBasin } from './winter-geometry.mjs';
import { pondRadius, pondSeed, rimStones, pondLens } from './pond-shape.mjs';
import { reshapePondPoint, isSamplePond } from './pond-preview.mjs';
import { LIP } from './terrain-forms.mjs';
import { LIP_BEND_Y, alignWaterMouth } from './water-mouth.mjs';
import { lakeAttributes } from './water-effects.mjs';

// The two boulders beside a waterfall's outlet: how far beyond the channel edge and back from the lip, and size.
const POND_FLANK = {
  aside: 0.75,
  back: 0.45,
  // the two differ (a taller stone on one bank, a lower one on the other); which side gets which varies per pond
  sizes: [
    { x: 0.5, y: 0.31, z: 0.4 },
    { x: 0.36, y: 0.24, z: 0.31 }
  ]
};
// How far the rim stones may reach from the basin centre, in basin ellipse units: the footprint pond-site.mjs keeps clear
// (POND.stoneEllipse plus POND.stone, over the basin radii).
const POND_REACH = 1.285;
// Segments of the pond's shore: the turf hole, the snow hole and the bank rings (32 showed as a faceted outline up close).
const POND_SEGMENTS = 64;

// Keep the cove and notch scale in sync with pondEdge in pond-shape.mjs.
function coveScale(along,across,seed){
  const t=Math.max(0,Math.min(1,.42-along)),side=2*seed-1;
  return 1-t*t*(3-2*t)*((.048+.15*side*side)*(1+.71*side*across)+.13*Math.max(0,1-6*(across-.7*side)*(across-.7*side))*(1-.5*side*side));
}

function shorelineCap(THREE, target, center, flow, across, coast, surface, columns, shore, seed, ringed) {
  const plane = p => {
    const ux = p.x - center.x, uz = p.z - center.z;
    return new THREE.Vector2(ux * across.x + uz * across.z, ux * flow.x + uz * flow.z);
  };
  const line = coast.map(plane), points = [], types = [];
  const p = new THREE.Vector3(), attr = surface.attributes.position;
  function edge(side) {
    const row = j => plane(p.fromBufferAttribute(attr, j * (columns + 1) + (side > 0 ? columns : 0)));
    const a = row(5), b = row(6), x = row(7).x + side * .008;
    // Intersect the two actual edges of the fall with the polygon of the turf.
    let last = -1, y = -Infinity, station = 0;
    for (let k = 0; k < line.length; k++) {
      const u = line[k], v = line[(k + 1) % line.length];
      if (Math.abs(u.x - v.x) < 1e-9) continue;
      const t = (x - u.x) / (v.x - u.x);
      if (t < 0 || t > 1) continue;
      const at = u.y + t * (v.y - u.y);
      if (at > y) { last = k; station = k + t; y = at; }
    }
    const rim = new THREE.Vector2(x,y), gap = b.y - a.y;
    // Round the re-entrant corner without encroaching on either water row.
    const inner = [];
    const spread = Math.abs(x - a.x);
    a.x += side * .014;
    if (gap < .09) a.y -= .018;
    if (gap < .12) inner.push(plane(shore(side*Math.PI/8,.956)));
    inner.push(a);
    if (gap > .18) {
      const swell = Math.min(.035, .16*spread);
      const q = a.clone().lerp(b,.5);
      q.x += side * (.011 + swell);
      inner.push(q);
    }
    inner.push(new THREE.Vector2(x, b.y - (gap < .09 ? .016 : 0)));
    return { rim, station, last, inner };
  }
  const right = edge(1), left = edge(-1);
  if (left.last < 0 || right.last < 0) return null;
  function add(v, kind) {
    const before = points[points.length-1];
    if (before && before.distanceToSquared(v) < .0001) return;
    points.push(v);
    types.push(kind);
  }
  add(right.rim, 1);
  const end = left.station + (left.station <= right.station ? line.length : 0);
  for (let k = right.last + 1; k <= end; ++k) {
    const v = line[k % line.length];
    if (v.distanceToSquared(left.rim) > .0001) add(v, 0);
  }
  add(left.rim, 1);
  for (let j = left.inner.length - 1; j >= 0; j--) add(left.inner[j], 2);
  for (let k = 5; k <= 59; k++) {
    const a = -k * Math.PI / 32;
    const radius = (ringed ? .944 : .959) + .009 * Math.sin(a*7 + seed*27);
    add(plane(shore(a,radius)),3);
  }
  for (const v of right.inner) add(v, 2);
  const n = points.length, positions = [], uvs = [], outer = [], indices = [];
  const inverse = target.frost.matrixWorld.clone().invert();
  function vertex(x,z,h) {
    p.copy(center).addScaledVector(across,x).addScaledVector(flow,z);
    p.y = target.y + h;
    p.applyMatrix4(inverse);
    positions.push(p.x,p.y,p.z);
    uvs.push(p.x*.075,p.z*.075);
  }
  // The outline runs clockwise. Offset towards dry land, never towards the
  // channel. Keep a low return under the waterline or just below the turf.
  const u = new THREE.Vector2(), v = new THREE.Vector2();
  for (let i = 0; i < n; i++) {
    const a = points[i], kind = types[i];
    u.subVectors(a,points[(i+n-1)%n]);
    v.subVectors(points[(i+1)%n],a);
    const limit = Math.min(u.length(),v.length());
    u.normalize(); v.normalize();
    const m = Math.max(.42,1 + u.dot(v));
    const dx = (u.y+v.y)/m, dz = -(u.x+v.x)/m;
    const wind = Math.sin(.86*i + 16*seed);
    const w = Math.min((kind === 3 ? .148 : kind === 0 ? .13 : .095)+.014*wind,limit*(u.x*v.y-u.y*v.x < -.035 ? .27 : .65));
    const b = new THREE.Vector2(a.x+dx*w,a.y+dz*w);
    outer.push(b);
    vertex(a.x,a.y,kind===3 ? .208 : .188);
    vertex(a.x+dx*w*.22,a.y+dz*w*.22,kind===3 ? .264+.004*wind : .252+.005*wind);
    vertex(b.x,b.y,.28);
  }
  const faces = THREE.ShapeUtils.triangulateShape(outer,[]);
  if (faces.length < n-3) return null;
  for (const [a,b,c] of faces) indices.push(a*3+2,c*3+2,b*3+2);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 2; j++) {
      const a = i*3+j, b = ((i+1)%n)*3+j;
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(indices);
  gardenNormals(THREE, g);
  g.computeBoundingBox();
  return g;
}

// The lawn uses the island's local UV frame. The old bank sampled world XZ,
 // producing a conspicuous light ring at every rotated seam.
 function bank872(p,scale,top){
    const uv=new Float32Array(p.length/3*2),m=top.matrixWorld.clone().invert().elements;
    for(let i=0,k=0;i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2];
      uv[k++]=scale*(m[0]*x+m[4]*y+m[8]*z+m[12]);
      uv[k++]=scale*(m[2]*x+m[6]*y+m[10]*z+m[14]);
    }
    return uv;
 }
 function ringUVs87(positions,scale) {
  const uv=new Float32Array(positions.length/3*2);
  for(let i=0,j=0;i<positions.length;i+=3){uv[j++]=positions[i]*scale;uv[j++]=positions[i+2]*scale}
  return uv;
}

function springProfile88(seed, width, reach, central, preview) {
  const span = width * .65, reservedZ = Math.min(reach * .66, width * .66);
  const fract = x => x - Math.floor(x);
  // Large, slender, shallow and broad sources, with independent aspect and length.
  // Translate only inside the old reserve. The same local coordinates drive snow,
  // water, grass, basin, rocks, ripples, spray and the visible current.
  const x = central ? (preview ? 1 : .988) : .465 + .535 * fract(1.37 + seed * 3.82);
  const z = central ? 1 : .53 + .47 * fract(.09 + seed * 6.42);
  const rx = span * x, rz = reservedZ * z;
  const inset = (reservedZ - rz) * (.19 + .53 * fract(.413 + 2.4 * seed));
  const strength = .88 + .12 * fract(.07 + seed * 8.18);
  const fill = Math.min(1, Math.max(0, (rx * rz - .79) / 2.16));
  const volume = preview ? 1 : strength * fill * (.68 + .32 * fill);
  const streamWidth = preview ? .58 * width : Math.min(.606 * rx, .135 + 1.04 * volume * (.75+.25*volume));
  const depth = preview ? 1 : .28 + .72 * fill;
  return { rx, rz, inset, reservedZ, streamWidth, depth, volume, rockFactor: Math.min(1, Math.sqrt(x*z) * 1.035) };
}

// A single indexed slab, one hole, planar UVs. No Path, curve sampling
// or extrusion. Face vertices are shared but rim normals stay hard.
function plate871(THREE,target,shore,contour,n,bottom){
  const top=target.top;
  top.updateWorldMatrix(true,false);
  const inv=top.matrixWorld.clone().invert(),outline=[],inner=[];
  for(let i=0;i<26;i++){
    const a=i*(2*Math.PI/26),r=target.radius*.99*contour(a,target.profile);
    outline.push(new THREE.Vector2(Math.sin(a)*r,Math.cos(a)*r));
  }
  for(let i=0;i<n;i++){
    const p=shore(-i*(2*Math.PI/n),.97).applyMatrix4(inv);
    inner.push(new THREE.Vector2(p.x,p.z));
  }
  const faces=THREE.ShapeUtils.triangulateShape(outline,[inner]),count=n+26;
  if(faces.length!==count)return false;
  const pos=new Float32Array(18*count),norm=new Float32Array(pos.length);
  const uv=new Float32Array(12*count),depth=new Float32Array(6*count);
  const index=new Uint16Array((faces.length+count)*6);
  let t=0;
  const vertex=(i,p,lower,x,y,z)=>{
    const k=i*3;
    pos[k]=p.x; pos[k+1]=lower?bottom:.2; pos[k+2]=p.y;
    norm[k]=x; norm[k+1]=y; norm[k+2]=z;
    uv[2*i]=pos[k]*.075; uv[2*i+1]=pos[k+2]*.075;
    depth[i]=lower;
  };
  for(let k=0;k<faces.length;k++){
    const f=faces[k],a=f[0],b=f[1],c=f[2];
    index[t++]=a;index[t++]=c;index[t++]=b;
    index[t++]=count+a;index[t++]=count+b;index[t++]=count+c;
  }
  let i=0;
  for(const ring of [outline,inner])for(let j=0;j<ring.length;j++,i++){
    const a=ring[j],b=ring[(j+1)%ring.length],x=a.y-b.y,z=b.x-a.x;
    const r=1/Math.sqrt(x*x+z*z);
    vertex(i,a,0,0,1,0);vertex(i+count,a,1,0,-1,0);
    const v=2*count+4*i;
    vertex(v,a,0,x*r,0,z*r);vertex(v+1,a,1,x*r,0,z*r);
    vertex(v+2,b,0,x*r,0,z*r);vertex(v+3,b,1,x*r,0,z*r);
    if(ring===inner)depth[v+1]=depth[v+3]=-1;
    index[t++]=v;index[t++]=v+1;index[t++]=v+2;
    index[t++]=v+2;index[t++]=v+1;index[t++]=v+3;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.BufferAttribute(norm,3));
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  g.setAttribute('turfDepth',new THREE.BufferAttribute(depth,1));
  g.setIndex(new THREE.BufferAttribute(index,1));
  return g;
}

function bed871(positions,bowl,shore,seed,depth,n,tint) {
  const q=2*Math.PI/n, span=n===64?5:3, start=positions.length/3;
  let r=1,g=1,b=1;
  const put=(p,k=.96)=>{positions.push(p.x,p.y,p.z);tint.push(r*k,g*k,b*k)};
  for(let j=-span;j<=span;j++){
    put(shore(q*j,1.015,.155));
    if(j===span)continue;
    const a=start+j+span,b=a+1,c=2*n+((j+n)%n),d=2*n+((j+1+n)%n);
    bowl.push(a,b,c,b,d,c);
  }
  // The submerged sill meets a higher grassy rim on both sides. Close
  // those short triangular end faces up to the lip; face the open channel.
  const left=2*n+n-span, right=2*n+span;
  bowl.push(left,2*n-span,start,right,start+2*span,n+span);
  // Extend each cap below the turf so grazing views cannot see underneath.
  // The new shared edges run opposite to their neighbours on the bank and bed.
  bowl.push(start,2*n-span,n-span,start+2*span,span,n+span);
  // Mesh rings are also the reference profile in shaders/water.mjs.
  // Use the same linear segments here. The shelf pebbles penetrate the
  // stone at their base, with a flatter crown and asymmetric bevels.
  const floor=r=>r<.5?-.07-depth*1.03+(.04+depth*.38)*r*2:
    r<.735?-.03-.65*depth+(.048+.54*depth)*(r-.5)/.235:
    .018-.11*depth+(.046+.11*depth)*(r-.735)/.175;
  const phase=seed*6.283185307,near=n===64;
  for(let cl=0;cl<(near?6:4);cl++){
    const f=phase+cl*4.151;
    const angle=.69+cl*(near?.91:1.46)+.115*Math.sin(f);
    const base=.759+.024*Math.sin(f*1.88);
    const main=.081+.026*Math.cos(f*2.41);
    for(let sub=0;sub<(near?5:2);sub++){
      const theta=angle+(sub===0?0:sub===1?.195:sub===2?-.140:sub===3?.080:.304);
      const radius=base+(sub===0?0:sub===1?-.032:sub===2?.068:sub===3?.098:.072);
      const size=main*(sub===0?1:sub===1?.60:sub===2?.47:sub===3?.38:.32);
      const t=positions.length/3,h=floor(radius), v=size*(.96+.17*Math.sin(f+sub));
      const grain=.44+.31*Math.cos(f*2.33+sub*2.794);
      r=grain*1.16;g=.07+.938*grain;b=.106+.71*grain;
      put(shore(theta-.12*size,radius+.08*size,h+v),1.65);
      const count=near&&sub<2?7:5;
      for(let k=0;k<count;k++){
        const a=k*6.283185307/count+f+sub;
        const scale=size*(1+.15*Math.cos(3*a+phase));
        const da=1.30*scale*Math.sin(a)/radius,dr=scale*.91*Math.cos(a);
        // Both edges follow the slope. Contact darkens toward the ground.
        put(shore(theta+.64*da,radius+.64*dr,Math.min(.188,floor(radius+.64*dr)+.75*v)),1.15+.19*Math.sin(a));
        put(shore(theta+da,radius+dr,floor(radius+dr)-.013),.095);
        const i=t+1+2*k,j=t+1+2*((k+1)%count);
        bowl.push(t,i,j,i,i+1,j,j,i+1,j+1);
      }
    }
  }
}

export function createWaterBuilders(world) {
  const {
    resources,
    pondPreview,
    palette,
    contour,
    islandSurfaces,
    waterSurfaces,
    waterZones,
    mesh,
    batch,
    terrainUV,
    withTurfDepth,
    markPondStone,
    onIsland
  } = world;
  // All beds share a single baked mesh and stone map. No extra texture,
  // per-pebble object or per-frame computation.
  const shoalStone=palette.stone.clone();
  shoalStone.vertexColors=true;
  shoalStone.flatShading=false;
  resources.add(shoalStone);
  function lakeBasin(target, center, flow, across, rx, rz, lip, width, seed, depth = 1) {
    if (!target) return;
    // The shore follows the basin ellipse bent by this pond's own outline (pond-shape.mjs), the curve the water shader cuts too.
    const insetBasin = !isSamplePond(target, pondPreview);
    const shore = (theta, r = 1, y = 0.23) => {
      const sin = Math.sin(theta), cos = Math.cos(theta),
        outline = r * pondRadius(theta, seed) * (insetBasin ? coveScale(cos, sin, seed) : 1);
      return reshapePondPoint(
        center
          .clone()
          .addScaledVector(across, sin * rx * outline)
          .addScaledVector(flow, cos * rz * outline)
          .setY(target.y + y),
        center,
        flow,
        across,
        rz,
        isSamplePond(target, pondPreview)
      );
    };
    const cutOutlet = geometry =>
      cutSnowOutlet(
        THREE,
        geometry,
        target.frost.matrixWorld,
        center,
        flow,
        across,
        rz * 0.55,
        lip.clone().sub(center).dot(flow) + 1.4,
        width * 0.4 + 0.08
      );
    function oldCap(object, height, topY) {
      object.updateWorldMatrix(true, false);
      const inverse = object.matrixWorld.clone().invert(),
        shape = new THREE.Shape();
      for (let k = 0; k < 26; k++) {
        const a = (k / 26) * Math.PI * 2,
          r = target.radius * 0.99 * contour(a, target.profile),
          x = Math.sin(a) * r,
          z = Math.cos(a) * r;
        k ? shape.lineTo(x, z) : shape.moveTo(x, z);
      }
      shape.closePath();
      const hole = new THREE.Path();
      for (let k = 0; k < POND_SEGMENTS; k++) {
        const q = shore(
          (-k / POND_SEGMENTS) * Math.PI * 2,
          object === target.frost && isSamplePond(target, pondPreview) ? 1.12 : 0.97
        ).applyMatrix4(inverse);
        k ? hole.lineTo(q.x, q.z) : hole.moveTo(q.x, q.z);
      }
      hole.closePath();
      shape.holes.push(hole);
      let g = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: false,
        steps: 1,
        curveSegments: 1
      });
      g.rotateX(Math.PI / 2);
      g.translate(0, topY - object.position.y, 0);
      if (object === target.frost) {
        const cut = cutOutlet(g);
        g.dispose();
        g = cut;
      }
      if (object === target.top) {
        withTurfDepth(terrainUV(g), topY - object.position.y, height);
        const wall871=g.groups[1],d871=g.attributes.turfDepth.array;
        // r186 builds the sides of the 26-edge outline first, then the hole.
        const first871=!g.index&&wall871?.count===6*(26+POND_SEGMENTS)&&wall871.start+wall871.count===d871.length?wall871.start+26*6:0;
        for(let j=first871;j<d871.length;j++)d871[j]=-d871[j];
      }
      resources.add(g);
      object.geometry.dispose();
      object.geometry = g;
    }
    const ring = true;
    function install(g, coast, columns) {
      target.frost.updateWorldMatrix(true, false);
      const frost = !isSamplePond(target, pondPreview) && shorelineCap(THREE,target,center,flow,across,coast,g,columns,shore,seed,ring);
      if (frost) {
        target.frost.geometry.dispose();
        target.frost.geometry=frost;
        resources.add(frost);
        return;
      }
      if (ring) return oldCap(target.frost, .1, target.y + .28);
      const basin = cutSnowBasin(
          THREE,
          target.frost.geometry,
          target.frost.matrixWorld,
          center,
          flow,
          across,
          rx + 0.06,
          rz + 0.05,
          true // Outlet only reads the Float32 position and UV arrays.
        ),
        cut = cutOutlet(basin);
      basin.dispose();
      target.frost.geometry.dispose();
      target.frost.geometry = cut;
      resources.add(cut);
    }
    if (!ring) return install;
    const n=(target.radius>11||(!target.x&&!target.z)||!insetBasin)?POND_SEGMENTS:32;
    const plate=insetBasin&&plate871(THREE,target,shore,contour,n,LIP.bottom);
    if(plate){
      target.top.geometry.dispose();
      resources.add(plate);
      target.top.geometry=plate;
    }else oldCap(target.top, .2-LIP.bottom, target.y+.2);
    const positions = [],
      bank = [],
      bowl = [],
      rings = [
        // Embed the outer rim in the turf, including at the open channel.
        [1.12, 0.185],
        [1.0, 0.255],
        [0.91, .064],
        [.735, .018 - .11 * depth],
        [.50, -.03 - .65 * depth],
        [0, -.07 - 1.03 * depth]
      ];
    rings.forEach(([r, y], j) => {
      for (let k = 0; k < n; k++) {
        // Band-limit the bank slope so the 32/64 sample rims agree.
        const theta=k*(2*Math.PI/n),edge=j===1?.011*Math.sin(theta*7+seed*18)+.005*Math.cos(theta*12):0;
        const rise=insetBasin&&j===1?.010*Math.sin(theta*4.0+seed*23)+.004*Math.cos(theta*9.-seed*11):0;
        // The crest varies along the bank; the far end tucks beneath the lawn.
        const q = shore(theta,insetBasin&&j===0?1.072:r,insetBasin&&j===1?.246+.46*edge+rise:y+edge);
        positions.push(q.x, q.y, q.z);
      }
      if (j)
        for (let k = 0; k < n; k++) {
          if (j <= 2 && Math.cos(((k + 0.5) / n) * Math.PI * 2) > 0.88) continue;
          const a = (j - 1) * n + k,
            b = (j - 1) * n + ((k + 1) % n),
            c = j * n + k,
            d = j * n + ((k + 1) % n);
          // All vertices on the final ring are the same point.
          if(j===rings.length-1)bowl.push(a,b,c);
          else (j<=2?bank:bowl).push(a,b,c,b,d,c);
        }
    });
    const tint=[];
    for(let j=0;j<rings.length;j++){
      const t=j===2?1.16:j===3?.98:j===4?.19:j===5?.056:.75;
      for(let k=0;k<n;k++){
        const sand=t*(1+.11*Math.sin(seed*6.28+k*12.56637/n)+.073*Math.sin(k*31.41593/n));
        tint.push(1.28*sand,1.19*sand,.86*sand);
      }
    }
    if(insetBasin)bed871(positions,bowl,shore,seed,depth,n,tint);
    // The two outer rings are lawn that dips to the water (the turf's own material, so it blends in and takes the
    // season); only the bowl below the water is stone.
    for (const [indices, material, scale] of [
      [bank, palette.ground, 0.075],
      [bowl, shoalStone, .42]
    ]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(
          indices===bank && insetBasin ? bank872(positions,scale,target.top) : ringUVs87(positions, scale),
          2
        )
      );
      if(indices===bowl)g.setAttribute('color',new THREE.Float32BufferAttribute(tint,3));
      g.setIndex(indices);
      gardenNormals(THREE, g);
      if(indices===bank&&insetBasin){
        const norm=g.attributes.normal.array;
        for(let i=0;i<2*n;i++){
          const b=i*3,m=i<n?0:.31,x=m*norm[b],z=m*norm[b+2];
          norm[b]=x;norm[b+1]=Math.sqrt(Math.max(0,1-x*x-z*z));norm[b+2]=z;
        }
      }
      mesh(g, material);
    }
    return install;
  }
  function waterfall(x, z, base, angle, width, height, sourceLength = 2.4, bay872 = null) {
    const flow = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)),
      across = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle));
    const target = islandSurfaces.at(-1),
      // each pond has its own outline; a stone curb rings it on the large islands (lakeBasin)
      seed = pondSeed(waterSurfaces.length),
      ringed = !!target;
    const sample = isSamplePond(target, pondPreview),
      profile = bay872 || springProfile88(seed, width, sourceLength, target.x === 0 && target.z === 0, sample),
      { rx: poolWidth, rz: basinLength, reservedZ, depth, streamWidth, volume, rockFactor } = profile,
      returnWidth = streamWidth / .58,
      originalCenter = bay872 ? -bay872.back : -sourceLength * 1.08,
      basinCenter = originalCenter - profile.inset,
      basin = new THREE.Vector3(x, base + .235, z).addScaledVector(flow, basinCenter);
    waterZones.push({
      center: new THREE.Vector3(x, base + .235, z).addScaledVector(flow, originalCenter),
      flow: flow.clone(),
      across: across.clone(),
      rx: bay872 ? poolWidth*1.12 : width * (isSamplePond(target, pondPreview) ? 0.83 : 0.72),
      rz: reservedZ * (isSamplePond(target, pondPreview) ? 1.6 : 1.16),
      lip: new THREE.Vector3(x, base, z),
      width: returnWidth * .65,
      reservedWidth: bay872 ? returnWidth*.65 : width * .65,
      base,
      island: target
    });
    const finishBank = lakeBasin(
      target,
      basin,
      flow,
      across,
      poolWidth,
      basinLength,
      new THREE.Vector3(x, base, z),
      returnWidth,
      seed,
      depth
    );
    const sections = [
      [basinCenter - basinLength, 0.235, 0],
      [basinCenter - basinLength * 0.8, 0.235, 0.78],
      [basinCenter - basinLength * 0.35, 0.235, 1.24],
      [basinCenter + basinLength * 0.25, 0.233, 1.27],
      [basinCenter + basinLength * 0.75, 0.23, 0.86],
      [basinCenter + basinLength, 0.227, 0.48],
      [-0.3, 0.223, 0.58],
      // The bend row stays above the island top edge (water-mouth.mjs LIP_BEND_Y).
      [0.18, LIP_BEND_Y, 0.58],
      [0.42, -0.5, 0.57],
      [0.66, -height * 0.18, 0.55],
      [0.9, -height * 0.48, 0.53],
      [1.06, -height * 0.76, 0.51],
      [1.12, -height, 0.48]
    ];
    // Rim stones: dropped rocks of different sizes lying along the pond's outline, some sunk deep, some at the water's edge.
    const shoreRocks=rimStones(seed);
    if(bay872&&target.radius>10){
      const knots=seed<.51?[.82,1.19,1.62,2.42,4.13,4.51,5.48]:[.96,1.82,2.17,3.33,3.71,4.08,5.32];
      const span=Math.min(1,Math.max(0,(poolWidth*basinLength-1.8)/3));
      for(let j=0;j<7;j++){
        const rock=shoreRocks[j];
        rock.theta+=(knots[j]+.12*Math.sin(j*8.3+seed*13)-rock.theta)*span;
        rock.out=(rock.out-.19*span)*(.73+.25*Math.cos(seed*26+j*7.91));
        if(span>.76&&(j===1||j===4||j===6)){
          const size=(.37+.29*Math.sin(seed*7.3+j)**2);
          shoreRocks.push({...rock,theta:rock.theta+(j===4?-.17:.15),yaw:rock.yaw+1.7,
            out:.12+.11*Math.sin(seed*11+j),scale:rock.scale.map(x=>size*x)});
        }
      }
    }
    shoreRocks.forEach((entry, j) => {
      const stone = { ...entry, scale: entry.scale.map(a => a * rockFactor), out: entry.out * rockFactor * (.63+.30*Math.sin(seed*8.31+1.7*j)) };
      const sin = Math.sin(stone.theta),
        cos = Math.cos(stone.theta),
        rx = poolWidth,
        metres = Math.hypot(rx * sin, basinLength * cos),
        shore = pondRadius(stone.theta, seed) *
          (ringed && !isSamplePond(target, pondPreview) ? coveScale(cos, sin, seed) : 1),
        // the centre lies `out` metres beyond the shore, but the stone's far side stays inside the footprint
        out = Math.min(stone.out, (POND_REACH - shore) * metres - Math.max(stone.scale[0], stone.scale[2])),
        r = shore + out / metres,
        p = basin
          .clone()
          .addScaledVector(across, sin * rx * r)
          .addScaledVector(flow, cos * basinLength * r);
      p.y = base + 0.2 + stone.scale[1] * (1 - 2 * stone.sink);
      if (isSamplePond(target, pondPreview) && j >= 2 && j <= 4) {
        reshapePondPoint(p, basin, flow, across, basinLength, true);
        const away = p.clone().sub(basin).setY(0).normalize();
        p.addScaledVector(away, 0.35);
      }
      const [sx, sy, sz] = stone.scale;
      batch(
        'boulder',
        'boulder',
        p,
        { x: sx, y: sy, z: sz },
        { x: stone.pitch, y: stone.yaw + angle, z: stone.roll }
      );
      markPondStone();
    });
    // alignWaterMouth assigns every V and the final normals after shaping the lip.
    const positions = [],
      uv = [],
      depths = [],
      indices = [],
      columns = 5;
    // Rows 0..5 are the pond's lens: its polygon encloses the pond's outline with the corners well outside it
    // (pond-shape.mjs pondLens), and the water shader cuts the smooth shore. Columns blend between the two sides.
    const lens = pondLens(seed, ringed),
      lensPoint = (j, k) => {
        if (j === 0) return lens.apex;
        const a = lens.left[j - 1],
          b = lens.right[j - 1],
          f = k / columns;
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      };
    sections.forEach(([d, y, widthFactor], j) => {
      for (let k = 0; k <= columns; k++) {
        let along = d,
          aside = (k / columns - 0.5) * returnWidth * widthFactor;
        if (j < 6) {
          const [u, v] = lensPoint(j, k);
          along = basinCenter + v * basinLength;
          aside = u * poolWidth;
        }
        const p = new THREE.Vector3(x, base + y, z)
          .addScaledVector(flow, along)
          .addScaledVector(across, aside);
        reshapePondPoint(p, basin, flow, across, basinLength, isSamplePond(target, pondPreview));
        positions.push(p.x, p.y, p.z);
        uv.push(k / columns, 0);
        depths.push(depth);
      }
      if (j < sections.length - 1)
        for (let k = 0; k < columns; k++) {
          const n = j * (columns + 1) + k;
          indices.push(n, n + columns + 1, n + 1, n + 1, n + columns + 1, n + columns + 2);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('basinDepth', new THREE.Float32BufferAttribute(depths, 1));
    g.setIndex(indices);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(positions.length), 3));
    mesh(g, palette.water);
    target.cliff.updateWorldMatrix(true, false);
    const lip = new THREE.Vector3(x, base, z),
      coast = Array.from({ length: 26 }, (_, k) => {
        const a = (k / 26) * Math.PI * 2,
          r = target.radius * 0.99 * contour(a, target.profile);
        return new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r).applyMatrix4(target.cliff.matrixWorld);
      });
    const mouth = alignWaterMouth(THREE, g, target.cliff, coast, lip, flow, across, columns, base, height),
      bottom = new THREE.Vector3()
        .fromBufferAttribute(g.attributes.position, 12 * (columns + 1) + 2)
        .add(new THREE.Vector3().fromBufferAttribute(g.attributes.position, 12 * (columns + 1) + 3))
        .multiplyScalar(0.5);
    g.setAttribute(
      'lakeData',
      lakeAttributes(
        THREE,
        g,
        basin,
        flow,
        across,
        poolWidth,
        basinLength,
        seed + (ringed ? 2 : 0) + (isSamplePond(target, pondPreview) ? 4 : 0)
      )
    );
    finishBank(g,coast,columns);
    waterSurfaces.push({
      geometry: g,
      cliff: target.cliff,
      flow: flow.clone(),
      columns,
      lip,
      bottom,
      across: across.clone(),
      width,
      streamWidth,
      volume,
      pool: { rx: poolWidth, rz: basinLength, center: basin, depth, ringed },
      base,
      height,
      mouth
    });
    // Two boulders frame the outlet on the bank, clear of the pond and of the channel, never over the edge.
    [-1, 1].forEach((side, n) => {
      const ref = POND_FLANK.sizes[(n + Math.floor(seed * 2)) % 2],
        size = { x: ref.x*rockFactor, y: ref.y*rockFactor, z: ref.z*rockFactor },
        p = new THREE.Vector3(x, base + 0.2 + size.y * 0.6, z)
          .addScaledVector(across, side * (streamWidth * .50 + POND_FLANK.aside * rockFactor))
          .addScaledVector(flow, -POND_FLANK.back);
      // The lip stands a little outside the turf and the coast curves in beside it: step back until the stone's
      // front stays on the island.
      for (let k = 0; k < 12 && !onIsland(target, p.x + flow.x * 0.55, p.z + flow.z * 0.55, 0.95); k++)
        p.addScaledVector(flow, -0.1);
      batch('boulder', 'boulder', p, size, { x: 0.06 * side, y: angle + seed * 6 + n * 2.1, z: 0.05 });
      markPondStone();
    });
    // No floating rectangular foam plane over the outlet.
  }
  return { lakeBasin, waterfall };
}
