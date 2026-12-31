import { DRAPE } from './vine-drape.mjs';
// Optional deterministic cache, generated from the exact original painters and island geometry.
// A slow connection or missing/changed cache always retains the original generator.
const bakedImages = new Map();
let bakedVines = null, bakedRock = null, bakedMountains = null;
const constructors = { Float32Array, Float64Array, Uint16Array, Uint32Array };
const bakeStats = {textures:0, workerTextures:0, rock:0, vine:0, mountains:0, misses:0};
function precomputeStats(){return {...bakeStats, ready: [...bakedImages.keys()]};}
function openBake(buffer) {
  const n = new DataView(buffer).getUint32(0, true);
  if (!n || n > buffer.byteLength - 4) throw new Error('Invalid bake header');
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const start = 4 + n + (4 - n % 4) % 4;
  const typed = ([offset, length, type]) => {
    const Type = Object.prototype.hasOwnProperty.call(constructors, type) && constructors[type];
    if (!Type || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
        offset % Type.BYTES_PER_ELEMENT || start + offset + length * Type.BYTES_PER_ELEMENT > buffer.byteLength)
      throw new Error('Invalid bake view');
    return new Type(buffer, start + offset, length);
  };
  return { json, typed };
}
function prepareBakes(root) {
  const p = new URLSearchParams(location.search);
  if (p.get('bake') === 'off') return;
  const con = navigator.connection;
  if (p.get('bake') !== 'force') {
    if (con && (con.saveData || ['slow-2g', '2g', '3g'].includes(con.effectiveType))) return;
    // On browsers without Network Information, use the response we just
    // received. Avoid speculative downloads on the slow path, even on iOS.
    if (window.gardenFastEntry === false) return;
    const timing = performance.getEntriesByType?.('resource')?.find(e => e.name.includes('/garden.bundle.min.js'));
    if (timing && timing.responseEnd - timing.startTime > 600) return;
  }
  const asset = name => root + 'assets/precomputed/' + name;
  const fetchBake=(name,fn)=>fetch(asset(name),{cache:'force-cache'}).then(r=>{if(!r.ok)throw Error('Bake unavailable');return r.arrayBuffer();}).then(b=>fn(openBake(b))).catch(()=>{});
  const file=p.get('bakeRock')==='1'?'island-vine-v1.bin':'vine-v1.bin?v=grid2';fetchBake(file, ({ json, typed }) => {
    if (json?.grid && typeof json.grid === 'object') {
      const panels = typed(json.panels), values = typed(json.values);
      if (panels instanceof Float64Array && values instanceof Float32Array)
        bakedVines = {grid: json.grid, panels, values};
    }
    if (json?.vine && typeof json.vine === 'object') bakedVines = { entries: json.vine, typed };
    if (json?.rock && typeof json.rock === 'object') bakedRock = { entries: json.rock, typed };
  });
  if(p.get('bakeMountains')==='1')fetchBake('mountains-v1.bin',({json,typed})=>{const decode=x=>x?.array?typed(x.array):Array.isArray(x)?x.map(decode):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,decode(v)])):x;bakedMountains=decode(json);});
  const early = window.gardenEarlyPictures;
  delete window.gardenEarlyPictures;
  if (p.get('bakeTextures') !== 'off' && !window.gardenTiles) {
    // The two alpha atlases are used before they normally arrive. Run
    // their original painters deterministically, even with a warm HTTP cache.
    const names = ['grass', 'granite', 'relief'];
    if (p.get('bake') === 'force') names.push('tree', 'vine');
    for (const name of names) {
      const image = early?.[name] || new Image();
      const ready = () => bakedImages.set(name, image);
      if (image.complete && image.naturalWidth) ready();
      else {
        image.onload = ready;
        if (!early?.[name]) image.src = asset(name + '.webp');
      }
    }
  }
}
function takeMountains(){if(!bakedMountains)return null;bakeStats.mountains++;return bakedMountains;}
// A surface is first read by WebGL, after all the islands exist. Postpone
// only its pixels, never its geometry or the hand-off to the first render.
export function paintWhenBuilt(fn) {
  const tiles = globalThis.gardenTiles;
  if (tiles) (tiles.paint ??= []).push(fn);
  else fn();
}
export function finishTilePainting() {
  const tiles = globalThis.gardenTiles;
  if (!tiles?.paint) return;
  tiles.stop();
  for (const fill of tiles.paint) fill();
  delete tiles.paint;
}
function surfaceBytes(key) {
  const value = globalThis.gardenTiles?.[key];
  return value instanceof Uint8ClampedArray && value.length === 512 * 512 * 4 ? value : null;
}
function paintBaked(name, canvas) {
  const bytes = surfaceBytes(name);
  if (bytes && canvas.width === 512 && canvas.height === 512) {
    try {
      canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(bytes, 512, 512), 0, 0);
      delete globalThis.gardenTiles[name];
      bakeStats.workerTextures++;
      return true;
    } catch {}
  }
  const img = bakedImages.get(name);
  if (!img || img.naturalWidth !== canvas.width || img.naturalHeight !== canvas.height) return false;
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
  bakeStats.textures++;
  return true;
}
function paintGranite(document) {
  if (!(surfaceBytes('granite') && surfaceBytes('relief')) &&
      !(bakedImages.has('granite') && bakedImages.has('relief'))) return null;
  const colorCanvas = document.createElement('canvas'), reliefCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = reliefCanvas.width = reliefCanvas.height = 512;
  if (!paintBaked('granite', colorCanvas) || !paintBaked('relief', reliefCanvas)) return null;
  return { document, colorCanvas, reliefCanvas };
}
function cachedRock(THREE,radius,depth,offset,profile,contour,random,generate){if(!bakedRock)return generate(THREE,radius,depth,offset,profile,contour,random);const first=random(),entry=bakedRock.entries[JSON.stringify([radius,depth,offset,profile,first])];if(!entry){let used=false;return generate(THREE,radius,depth,offset,profile,contour,()=>{if(!used){used=true;return first;}return random();});}try{const geom=new THREE.BufferGeometry();for(const [name,[size,def]] of Object.entries(entry.attrs))geom.setAttribute(name,new THREE.BufferAttribute(bakedRock.typed(def).slice(),size));geom.setIndex(new THREE.BufferAttribute(bakedRock.typed(entry.index).slice(),1));geom.userData={grid:entry.userData.grid,rim:entry.userData.rim.map(v=>new THREE.Vector3(v.x,v.y,v.z))};for(let i=1;i<entry.calls;i++)random();bakeStats.rock++;return geom;}catch{let used=false;return generate(THREE,radius,depth,offset,profile,contour,()=>{if(!used){used=true;return first;}return random();});}}
function cachedVines(x, z, radius, depth, y, stretch, profile, rotation, cliff, owner, connective) {
  if (!bakedVines) return null;
  const pos = cliff.attributes.position.array;
  const bits = new Uint32Array(pos.buffer, pos.byteOffset, pos.length);
  let hash = 2166136261;
  for (const u of bits) hash = Math.imul(hash ^ u, 16777619);
  const key = JSON.stringify([x, z, radius, depth, y, stretch, profile, rotation, hash >>> 0]);
  if (bakedVines.grid) {
    const span = bakedVines.grid[key];
    if (!span) { bakeStats.misses++; return null; }
    const {panels, values} = bakedVines;
    const [from, count] = span, stride = DRAPE.strands * DRAPE.knots;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(count) || from < 0 || count < 1 ||
        (from + count) * 6 > panels.length || (from + count) * stride > values.length) return null;
    const vines = [];
    for (let i = from; i < from + count; ++i) {
      const k = i * 6, drape = values.subarray(i * stride, (i + 1) * stride);
      if (!drape.every(Number.isFinite) || !panels.subarray(k,k+6).every(Number.isFinite)) return null;
      vines.push({x:panels[k], y:panels[k+1], z:panels[k+2], yaw:panels[k+3], width:panels[k+4],
        length:panels[k+5], owner, connective, drape});
    }
    bakeStats.vine++;
    return vines;
  }
  const entry = bakedVines.entries[key];
  if (!Array.isArray(entry)) { bakeStats.misses++; return null; }
  try {
    const vines = entry.map(v => {
      const drape = bakedVines.typed(v.drape);
      if (!(drape instanceof Float32Array) || drape.length !== DRAPE.strands * DRAPE.knots ||
          ![v.x, v.y, v.z, v.width, v.length, v.yaw].every(Number.isFinite) ||
          !drape.every(Number.isFinite)) throw new Error('Invalid vine');
      return { ...v, owner, connective, drape };
    });
    bakeStats.vine++;
    return vines;
  } catch {
    // A partial or stale cache must never prevent the procedural path.
    bakeStats.misses++;
    return null;
  }
}
export {prepareBakes,paintBaked,paintGranite,cachedRock,cachedVines,takeMountains,precomputeStats};
