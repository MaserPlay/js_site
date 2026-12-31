// Narrow portrait views often see only part of a garden-wide draw. Preserve
// the original object and all source attributes for picking, LODs, relayout,
// shadow generation and audits. Only the draw submitted to three is shortened.
import { ownedGeometry, stationaryOwner86 } from './garden-owners.mjs';

const minTriangles = 6500;
export function createBatchVisibility(THREE, scene, resources, moving, preparePanels871) {
  const mode = typeof location !== 'undefined' && new URLSearchParams(location.search).get('batchCull');
  if (mode === 'off') return null;
  const instances = [], merged = [], changed = [];
  const matrix = new THREE.Matrix4(), identity = new THREE.Matrix4(), sphere = new THREE.Sphere(), sphereBox = new THREE.Box3();
  const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), previousView = new THREE.Matrix4();
  const depthStats = { instances: 0, triangles: 0, batches: 0, uploads: 0 };
  const stats = { instances: 0, triangles: 0, batches: 0, uploads: 0, depth: depthStats };
  let pending, initialized = false;
  const sheets = [], sectors = [], hidden = [];
  const viewer = new THREE.Vector3(), a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  const candidate = new THREE.Plane(), normalMatrix = new THREE.Matrix3();
  const plainSheet = m => m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile ||
    (m.userData.flatNameSign && m.userData.gardenPatch === 'owner');
  function collect(o) {
    if (!o.isMesh || o.children.length || o.isSkinnedMesh || o.isInstancedMesh) return;
    const g = o.geometry, m = o.material;
    if (o.userData.mountainBox) {
      sectors.push(o);
      return;
    }
    // A billboard (for example the Christmas star) can be camera-facing
    // in its vertex shader even when its source quad points away.
    if (!m?.isMeshBasicMaterial || !plainSheet(m) ||
        m.wireframe || m.side !== THREE.FrontSide || o.morphTargetInfluences ||
        !g.attributes.position || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    const pos = g.attributes.position, n = g.index?.count ?? pos.count;
    if (n !== 6) return;
    const plane = new THREE.Plane();
    for (let i = 0; i < 6; i += 3) {
      a.fromBufferAttribute(pos, g.index ? g.index.getX(i) : i);
      b.fromBufferAttribute(pos, g.index ? g.index.getX(i+1) : i+1);
      c.fromBufferAttribute(pos, g.index ? g.index.getX(i+2) : i+2);
      candidate.setFromCoplanarPoints(a, b, c);
      if (!(candidate.normal.lengthSq() > .99)) return;
      if (!i) plane.copy(candidate);
      else if (plane.normal.dot(candidate.normal) < 1 - 1e-10 || Math.abs(plane.constant - candidate.constant) > 1e-5) return;
    }
    sheets.push({ o, m, g, pos, version: pos.version, index: g.index, iv: g.index?.version, plane,
      matrix: new THREE.Matrix4(), world: new THREE.Plane(), valid: false });
  }
  scene.traverse(collect);
  function hide(o) { o.visible = false; hidden.push(o); stats.batches++; }
  function backfaces(camera, shadowDue) {
    if (!camera.isPerspectiveCamera) return;
    viewer.setFromMatrixPosition(camera.matrixWorld);
    for (const row of sheets) {
      const { o, g, m, pos } = row;
      if (!o.visible || !o.frustumCulled || o.geometry !== g || o.material !== m || m.side !== THREE.FrontSide ||
          !plainSheet(m) || !m.visible || m.wireframe || o.children.length || (shadowDue && o.castShadow) ||
          pos !== g.attributes.position || pos.version !== row.version || row.index !== g.index || row.iv !== g.index?.version) continue;
      if (!row.valid || !row.matrix.equals(o.matrixWorld)) {
        normalMatrix.getNormalMatrix(o.matrixWorld);
        row.world.copy(row.plane).applyMatrix4(o.matrixWorld, normalMatrix);
        row.matrix.copy(o.matrixWorld);
        row.valid = true;
      }
      // The GPU already rejects these single-sided quads. Stay well clear
      // of edge-on views where projection roundoff decides the winding.
      if (row.world.distanceToPoint(viewer) < -.025) hide(o);
    }
    // Mountains only move along view rays. The four side planes therefore
    // reject a sector just as safely before the vertex shader's depth squeeze.
    for (const o of sectors) {
      if (!o.visible || !o.frustumCulled || (shadowDue && o.castShadow) || !o.matrixWorld.equals(identity)) continue;
      const { min, max } = o.userData.mountainBox;
      for (let i = 0; i < 4; ++i) {
        const p = frustum.planes[i], n = p.normal;
        a.set(n.x >= 0 ? max.x : min.x, n.y >= 0 ? max.y : min.y, n.z >= 0 ? max.z : min.z);
        if (p.distanceToPoint(a) < -1) { hide(o); break; }
      }
    }
  }

  for (const o of scene.children) {
    if (!o.isMesh || o.children.length || o.material.transparent || o.userData.dynamic) continue;
    const g = o.geometry;
    if (o.isInstancedMesh && o.instanceMatrix.count > 1 && o.userData.instanceAttributes &&
        (g.index?.count ?? g.attributes.position.count) * o.instanceMatrix.count >= 3 * minTriangles &&
        mode !== 'merged') {
      instances.push({ o, variants: new Map() });
    } else if (o.userData.sources && !g.attributes.position.isInterleavedBufferAttribute &&
               g.attributes.position.itemSize === 3 && g.drawRange.start === 0 && g.drawRange.count === Infinity &&
               (g.index?.count ?? g.attributes.position.count) >= 720 && mode !== 'instances') {
      merged.push({ o, g, sizeAll: g.index?.count ?? g.attributes.position.count, blocks: null });
    }
  }

  // Consecutive triangle blocks, in original order. No vertex is rounded or
  // reordered. Static meshes have already had world transforms baked into them.
  function triangleBlocks(g) {
    const p = g.attributes.position.array, index = g.index?.array, blocks = [];
    const n = index ? index.length : g.attributes.position.count;
    for (let i = 0; i < n; i += 1536) {
      const end = Math.min(i + 1536, n);
      const box = new THREE.Box3();
      for (let j = i; j < end; j++) {
        const k = 3 * (index ? index[j] : j);
        const x = p[k], y = p[k+1], z = p[k+2];
        if (x < box.min.x) box.min.x = x;
        if (x > box.max.x) box.max.x = x;
        if (y < box.min.y) box.min.y = y;
        if (y > box.max.y) box.max.y = y;
        if (z < box.min.z) box.min.z = z;
        if (z > box.max.z) box.max.z = z;
      }
      box.expandByScalar(.15);
      blocks.push({ box, start: i, end });
    }
    return blocks;
  }
  function prepareMerged(item, same, volume = frustum) {
    const { o, g } = item;
    if (o.geometry !== g || !o.matrixWorld.equals(identity)) return;
    if (!same || !item.blocks || !item.valid) {
      item.blocks ??= triangleBlocks(g);
      // One contiguous draw: only its two endpoints affect the submitted range.
      // The stored blocks already follow the original triangle order.
      const blocks = item.blocks;
      let first = 0, last = blocks.length - 1;
      while (first <= last && !volume.intersectsBox(blocks[first].box)) first++;
      while (last > first && !volume.intersectsBox(blocks[last].box)) last--;
      item.first = first > last ? item.sizeAll : blocks[first].start;
      item.size = first > last ? 0 : blocks[last].end - item.first;
      item.valid = true;
    }
    if (item.size === item.sizeAll) return;
    const counters = item.depth ? depthStats : stats;
    counters.triangles += (item.sizeAll - item.size) / 3;
    (item.depth ? clipped : changed).push(item);
    if (item.size === 0) { o.visible = false; counters.batches++; }
    else g.setDrawRange(item.first, item.size);
  }

  // Bounds include the full shader excursions of foliage, cliff offsets and
  // vine sway. The broad phase uses small contiguous groups, never resorting.
  function instanceBlocks(o, g, depth) {
    if (!g.boundingSphere) g.computeBoundingSphere();
    const blocks = [], attributes = g.attributes;
    const drape = o.userData.vineDrape;
    let wind = 0, vineDelta = 0, vineSway = 0, low = 0;
    if (attributes.foliageSway) {
      for (const a of attributes.foliageSway.array) wind = Math.max(wind, Math.abs(a));
      wind *= .066 * Math.abs(o.material.userData.foliageUniforms?.foliageWind?.value ?? 1);
    }
    if (attributes.vineNode) {
      const p = attributes.position.array, n = attributes.vineNode.array;
      for (let i = 1; i < p.length; i += 3) {
        vineDelta = Math.max(vineDelta, Math.abs(p[i] - n[i]));
        low = Math.min(low, p[i]);
      }
      for (const a of attributes.vineSway.array) vineSway = Math.max(vineSway, Math.abs(a));
    }
    let group;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, matrix);
      sphere.copy(g.boundingSphere).applyMatrix4(matrix);
      const scale = matrix.getMaxScaleOnAxis();
      sphere.radius += .05 + wind * scale;
      if (attributes.vineNode) {
        const e = matrix.elements;
        const width = Math.max(.001, Math.hypot(e[0], e[1], e[2]));
        const stretch = Math.min(4, Math.max(.25, Math.hypot(e[4], e[5], e[6]) / width));
        const delta = vineDelta * Math.abs(1 / stretch - 1), drop = (delta - low) * stretch;
        let offset = 0;
        if (drape) {
          for (let j = i * drape.width; j < (i + 1) * drape.width; j++)
            offset = Math.max(offset, Math.abs(drape.data[j]));
        }
        sphere.radius += scale * (delta + offset / width + vineSway * .03 + .035 * drop * (1 + .1 * drop));
      }
      if (!group || i - group.start >= (depth ? 4 : 32) || group.origin.distanceToSquared(sphere.center) > 49) {
        group = { origin: sphere.center.clone(), start: i, end: i, box: new THREE.Box3() };
        blocks.push(group);
      }
      group.box.union(sphere.getBoundingBox(sphereBox));
      group.end++;
    }
    return blocks;
  }
  function variant(o, g, fullOwner86 = false) {
    const pairs = [], attributes = {};
    // three r186 looks up geometry attributes before the object's fallback
    // instanceMatrix / instanceColor. Keep all packed buffers in one disposable
    // geometry, sharing only the unmodified vertex and index buffers.
    function add(name, source) {
      if (!source) return;
      const output = new THREE.InstancedBufferAttribute(new source.array.constructor(source.array.length),
        source.itemSize, source.normalized).setUsage(THREE.DynamicDrawUsage);
      attributes[name] = output;
      pairs.push({ source, output, version: -1 });
    }
    add('instanceMatrix', o.instanceMatrix);
    add('instanceColor', o.instanceColor);
    let owner86;
    for (const [name, attr] of Object.entries(g.attributes)) {
      if (!attr.isInstancedBufferAttribute) continue;
      if (!fullOwner86 && name === 'gardenOwner' && THREE.REVISION === '186' && stationaryOwner86(o, attr, moving))
        owner86 = { attr, material:o.material, depth:o.customDepthMaterial };
      else add(name, attr);
    }
    const geometry = ownedGeometry(THREE, g, attributes);
    resources.add(geometry);
    return { geometry, pairs, color: o.instanceColor, valid: false, owner86 };
  }
  function prepareInstances(item, same, volume = frustum) {
    const { o } = item, g = o.geometry;
    if (!o.count || !o.matrixWorld.equals(identity)) return;
    let data = item.variants.get(g);
    if (!data || data.color !== o.instanceColor) item.variants.set(g, (data = variant(o, g)));
    const shared86 = data.owner86;
    // If a later override starts using this input, downgrade just this
    // variant once. The original GPU buffers remain owned by resources.
    if (shared86 && (moving.value || scene.overrideMaterial || shared86.material !== o.material ||
        (item.depth && shared86.depth !== o.customDepthMaterial) ||
        shared86.attr !== g.attributes.gardenOwner || shared86.attr.count < o.count))
      item.variants.set(g, (data = variant(o, g, true)));
    if (item.lastGeometry !== g) { item.lastGeometry = g; data.valid = false; }
    if (data.matrix !== o.instanceMatrix.version || data.count !== o.count) {
      data.blocks = instanceBlocks(o, g, item.depth);
      data.count = o.count;
      data.matrix = o.instanceMatrix.version;
      data.valid = false;
    }
    let selectionChanged = !data.valid;
    if (!same || !data.valid) {
      let visible = 0;
      for (const b of data.blocks) {
        const keep = volume.intersectsBox(b.box);
        if (keep !== b.keep) selectionChanged = true;
        b.keep = keep;
        if (keep) visible += b.end - b.start;
      }
      data.visible = visible;
      data.valid = true;
    }
    if (data.visible === o.count) return;
    item.source = g; item.count = o.count;
    (item.depth ? clipped : changed).push(item);
    const counters = item.depth ? depthStats : stats;
    counters.instances += o.count - data.visible;
    counters.triangles += (o.count - data.visible) * (g.index?.count ?? g.attributes.position.count) / 3;
    if (!data.visible) { o.visible = false; counters.batches++; return; }
    for (const pair of data.pairs) {
      const { source, output } = pair;
      if (!selectionChanged && pair.version === source.version) continue;
      let n = 0;
      const size = source.itemSize, src = source.array, dest = output.array;
      for (const b of data.blocks) {
        if (!b.keep) continue;
        const end = b.end * size;
        for (let i = b.start * size; i < end; i++) dest[n++] = src[i];
      }
      pair.version = source.version;
      output.clearUpdateRanges();
      output.addUpdateRange(0, n);
      output.needsUpdate = true;
      counters.uploads++;
    }
    o.geometry = data.geometry;
    o.count = data.visible;
  }
  // The shadow scissor is independent of the viewer. Keep a second, small
  // instance selection per batch. Never use the camera's selection as depth
  // casters: a tree outside the picture can still shadow the visible garden.
  const clipped = [], lightVolume = new THREE.Frustum(), lightView = new THREE.Matrix4();
  let clipKey = -1, clipStamp = 0, clipWidth = 0, clipHeight = 0, restoreShadow = null;
  const lightRows = [...merged, ...instances].map(item => ({
    o: item.o, g: item.g, sizeAll: item.sizeAll, parent: item,
    variants: item.g ? null : new Map(), depth: true
  }));
  function trimDepth(shadow) {
    const map = shadow.map, sc = map.scissor, step = 32;
    // Expand to a 32-texel grid. Minor changes in the scissor usually keep
    // the same selection. The actual depth viewport and scissor stay exact.
    const x0 = Math.floor((sc.x - 4) / step), x1 = Math.ceil((sc.x + sc.z + 4) / step);
    const y0 = Math.floor((sc.y - 4) / step), y1 = Math.ceil((sc.y + sc.w + 4) / step);
    const key = ((x0 * 512 + x1) * 512 + y0) * 512 + y1;
    if (clipKey !== key || clipWidth !== map.width || clipHeight !== map.height || !lightView.equals(shadow.matrix)) {
      clipKey = key;
      clipWidth = map.width;
      clipHeight = map.height;
      ++clipStamp;
      lightView.copy(shadow.matrix);
      const e = lightView.elements, planes = lightVolume.planes;
      // shadow.matrix maps world positions directly to texture coordinates.
      // The directional light is orthographic. Never clip on Z.
      planes[0].setComponents( e[0], e[4], e[8], e[12] - x0 * step / map.width);
      planes[1].setComponents(-e[0],-e[4],-e[8], x1 * step / map.width - e[12]);
      planes[2].setComponents( e[1], e[5], e[9], e[13] - y0 * step / map.height);
      planes[3].setComponents(-e[1],-e[5],-e[9], y1 * step / map.height - e[13]);
      planes[4].setComponents(0,0,0,1);
      planes[5].setComponents(0,0,0,1);
    }
    if (motion3) motion3.depth(lightVolume, clipped);
    for (const item of lightRows) {
      const o = item.o;
      if (!o.castShadow || !o.visible || !o.material.visible || !o.frustumCulled ||
          !o.customDepthMaterial?.userData.gardenPatch || o.geometry.drawRange.start !== 0 ||
          o.geometry.drawRange.count !== Infinity) continue;
      if (item.g) {
        // Reuse the exact block bounds already computed by the view.
        item.blocks ??= item.parent.blocks ??= triangleBlocks(item.g);
        prepareMerged(item, item.stamp === clipStamp, lightVolume);
      } else prepareInstances(item, item.stamp === clipStamp, lightVolume);
      item.stamp = clipStamp;
    }
  }
  function restore(records) {
    for (const item of records) {
      const o = item.o;
      o.visible = true;
      if (item.g) item.g.setDrawRange(0, Infinity);
      else { o.geometry = item.source; o.count = item.count; }
    }
    records.length = 0;
  }
  function clipShadow(renderer, shadow) {
    const map = renderer.shadowMap;
    if (moving.value || restoreShadow || !map || typeof map.render !== 'function' || !shadow.map?.scissorTest ||
        shadow.map.width > 8192 || shadow.map.height > 8192 || mode === 'view') return;
    // three r186 builds the main list before calling the depth pass. Scope
    // the temporary geometry to this one synchronous call. No shader or
    // renderer source changes, and no state shared with the next frame.
    const render = map.render;
    restoreShadow = () => { map.render = render; restoreShadow = null; };
    map.render = function (lights, root, camera) {
      restoreShadow();
      // Undo only the camera-specific bounds of objects that cast a shadow.
      // The renderer has already recorded the visible objects and geometries,
      // but will read their instance counts and draw ranges after the depth pass.
      for (const item of changed) {
        const o = item.o;
        if (!o.castShadow) continue;
        item.inView = o.visible;
        o.visible = true;
        if (item.g) item.g.setDrawRange(0, Infinity);
        else {
          item.inGeometry = o.geometry;
          item.inCount = o.count;
          o.geometry = item.source;
          o.count = item.count;
        }
      }
      try {
        if (root === scene && lights.length === 1 && lights[0].shadow === shadow) trimDepth(shadow);
        return render.call(this, lights, root, camera);
      } finally {
        restore(clipped);
        for (const item of changed) {
          const o = item.o;
          if (!o.castShadow) continue;
          o.visible = item.inView;
          if (item.g) item.g.setDrawRange(item.first, item.size);
          else { o.geometry = item.inGeometry; o.count = item.inCount; }
        }
      }
    };
  }

  // The upper nameplates have individually switchable backs, cloned together
  // from the same timber material. Keep three's opaque material-ID order.
  // Door plaques, text, shadows and moving islands retain the original draws.
  function prepareBoards() {
    if (THREE.REVISION !== '186' ||
        (typeof location !== 'undefined' && new URLSearchParams(location.search).get('boardBatch') === 'off')) return;
    const boards = scene.children.filter(o => o.material?.userData?.gardenNameBacking)
      .sort((a, b) => a.material.id - b.material.id);
    if (boards.length < 2 || boards.length > 23) return;
    const first = boards[0], base = first.material, key = base.customProgramCacheKey();
    if (!key.endsWith('-practical-field-v2-garden-owner-v3')) return;
    const rows = [];
    for (const o of boards) {
      const g = o.geometry, m = o.material, a = g?.attributes;
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length || o.matrixAutoUpdate ||
          o.userData.sources?.length !== 1 || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
          o.onAfterRender !== THREE.Object3D.prototype.onAfterRender || o.morphTargetInfluences ||
          !m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.id !== base.id + rows.length ||
          m.customProgramCacheKey() !== key || m.userData.gardenPatch !== 'owner' ||
          m.vertexColors || m.alphaTest || m.polygonOffset || m.clippingPlanes || m.alphaHash ||
          m.emissive.getHex() || !m.depthTest || !m.depthWrite || !m.colorWrite ||
          Object.keys(m).some(k => m[k]?.isTexture) ||
          g.index?.count !== 36 || !(g.index.array instanceof Uint16Array) || g.groups.length ||
          Object.keys(a).length !== 3 || a.position?.count !== 24 || a.normal?.count !== 24 ||
          a.gardenOwner?.count !== 24 || a.position.itemSize !== 3 || a.normal.itemSize !== 3 ||
          a.gardenOwner.itemSize !== 1 || !(a.position.array instanceof Float32Array) ||
          !(a.normal.array instanceof Float32Array) || !(a.gardenOwner.array instanceof Uint8Array) ||
          a.position.normalized || a.normal.normalized || !a.gardenOwner.normalized) return;
      const offset = rows.length * 24;
      rows.push({ o, g, m, mv: m.version, index: g.index, iv: g.index.version,
        p: a.position, pv: a.position.version, n: a.normal, nv: a.normal.version,
        owner: a.gardenOwner, ov: a.gardenOwner.version, indices: g.index.array.map(i => i + offset) });
    }
    const batch = new THREE.BufferGeometry();
    resources.add(batch);
    for (const name of ['position', 'normal', 'gardenOwner']) {
      const a = first.geometry.attributes[name];
      const data = new a.array.constructor(rows.length * a.array.length);
      for (let i = 0; i < rows.length; i++) data.set(rows[i].g.attributes[name].array, i * a.array.length);
      batch.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize, a.normalized));
    }
    const index = new THREE.BufferAttribute(new Uint16Array(rows.length * 36), 1);
    batch.setIndex(index);
    const color = base.color.clone();
    let prior = 0;
    stats.boardCandidates = rows.length;
    return function submitBoards(renderer, camera) {
      if (!renderer.sortObjects || camera.isArrayCamera || !camera.isPerspectiveCamera ||
          camera.coordinateSystem !== THREE.WebGLCoordinateSystem || scene.overrideMaterial) return;
      let count = 0, mask = 0, head;
      // Use exactly the same sphere test and layer mask as three r186.
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i], { o, g, m } = r;
        if (o.parent !== scene || o.geometry !== g || o.material !== m || o.children.length ||
            !o.frustumCulled || !o.matrixWorld.equals(identity) || o.renderOrder !== first.renderOrder ||
            o.receiveShadow !== first.receiveShadow || m.version !== r.mv ||
            m.transparent || m.opacity !== 1 || m.side !== THREE.FrontSide || m.map || m.wireframe ||
            !m.color.equals(color) || m.roughness !== 0.8 || m.metalness !== 0 ||
            g.drawRange.start !== 0 || g.drawRange.count !== Infinity || g.index !== r.index ||
            g.index.version !== r.iv || g.attributes.position !== r.p || r.p.version !== r.pv ||
            g.attributes.normal !== r.n || r.n.version !== r.nv ||
            g.attributes.gardenOwner !== r.owner || r.owner.version !== r.ov) return;
        if (o.visible && m.visible && o.layers.test(camera.layers) && o.intersectsFrustum(frustum)) {
          mask |= 1 << i;
          count++;
          head ??= r;
        }
      }
      if (count < 2) return;
      let at = 0;
      for (let i = 0; i < rows.length; i++) {
        if (!(mask & (1 << i))) continue;
        const row = rows[i];
        if (mask !== prior) { index.array.set(row.indices, at); at += 36; }
        if (row !== head) { row.o.visible = false; hidden.push(row.o); }
      }
      if (mask !== prior) {
        index.needsUpdate = true;
        batch.setDrawRange(0, at);
        prior = mask;
        stats.boardUploads++;
      }
      stats.boardSaves = count - 1;
      activeBoard = head;
      head.o.geometry = batch;
      head.o.frustumCulled = false;
    };
  }
  const submitBoards = prepareBoards();
  const panelsRun871=preparePanels871?.(stats,frustum,hide);
  let activeBoard;
  let lastVolume86;
  const motionMode86 = typeof location==='undefined' ? null : new URLSearchParams(location.search).get('motionBounds');
  const motion3 = (!mode || mode==='view') && motionBounds86(THREE, scene, instances, merged, identity, frustum, stats, motionMode86 ?? 'sky');
  function run(renderer, camera) {
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let same = initialized && previousView.equals(view);
    if (!same) {
      previousView.copy(view);
      frustum.setFromProjectionMatrix(view, camera.coordinateSystem, camera.reversedDepth);
      initialized = true;
    }
    const shadowDue = renderer.shadowMap.enabled && (renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate);
    const use = (item, draw) => {
      const o = item.o;
      if (!o.visible || !o.material.visible || !o.frustumCulled || (shadowDue && o.castShadow && !restoreShadow)) {
        // The camera may move during a frame with an untrimmed shadow draw.
        if (!same) item.valid = false;
        return;
      }
      draw(item, same && item.valid, visible86);
      item.valid = true;
    };
    backfaces(camera, shadowDue);
    const visible86 = motion3 ? motion3.view(camera, !shadowDue || !!restoreShadow, changed) : frustum;
    if (lastVolume86 !== visible86) same = false;
    if (!shadowDue) submitBoards?.(renderer, camera);
    for (const item of merged) use(item, prepareMerged);
    for (const item of instances) use(item, prepareInstances);
    panelsRun871?.submit(renderer,camera);
    lastVolume86 = visible86;
  }
  function begin(camera) {
    panelsRun871?.begin();
    stats.instances = stats.triangles = stats.batches = stats.uploads = 0;
    if (motion3) motion3.clear();
    stats.boardSaves = stats.boardUploads = 0;
    depthStats.instances = depthStats.triangles = depthStats.batches = depthStats.uploads = 0;
    if (moving.value) { initialized = false; return; }
    const before = scene.onBeforeRender;
    pending = before;
    scene.onBeforeRender = function (r, s, c, target) {
      this.onBeforeRender = before;
      pending = null;
      before.call(this, r, s, c, target);
      if (c === camera) run(r, c);
    };
  }
  function finish() {
    panelsRun871?.finish();
    if (pending) { scene.onBeforeRender = pending; pending = null; }
    if (activeBoard) {
      activeBoard.o.geometry = activeBoard.g;
      activeBoard.o.frustumCulled = true;
      activeBoard = null;
    }
    for (const o of hidden) o.visible = true;
    hidden.length = 0;
    restoreShadow?.();
    restore(changed);
  }
  return { begin, finish, stats, clipShadow };
}
function motionFloor86(camera) {
  if (!camera?.isPerspectiveCamera || camera.isArrayCamera) return -Infinity;
  const p = camera.projectionMatrix.elements, v = camera.matrixWorld.elements;
  if (!(p[0] > 0 && p[5] > 0 && p[11] === -1 && p[15] === 0) ||
      p[1] || p[2] || p[3] || p[4] || p[6] || p[7] || p[12] || p[13] ||
      v[3] || v[7] || v[11] || v[15] !== 1 || !Number.isFinite(v[13])) return -Infinity;
  const x = v[1] / p[0], y = v[5] / p[5];
  return -v[9] + p[8]*x + p[9]*y > Math.abs(x) + Math.abs(y) + .001 ? v[13] - .5 : -Infinity;
}
function motionBounds86(THREE, scene, instances, merged, identity, frustum, stats, mode) {
  if (THREE.REVISION !== '186' || !['on','sky','edges','depth'].includes(mode)) return;
  const sky = mode === 'sky' || mode === 'on', edges = mode === 'edges' || mode === 'on';
  const depth = mode === 'depth' || mode === 'on';
  const rows = [], covered = new Set();
  for (const item of instances) covered.add(item.o);
  for (const item of merged) covered.add(item.o);
  const tmp = new THREE.Box3(), matrix = new THREE.Matrix4();
  const counters = stats.motion3 = { mode, rows: 0, boxes: 0, upward: false, dropped: 0, depth: 0, yBlocks: 0 };

  // Only previously untrimmed rigid batches. No billboard, glass, wind,
  // water, foliage, sky, arbitrary skinned objects, pick targets or backings.
  const rigid = /^(?:box:(?:path|stone|bark|rail|lampBlue|lampViolet|metal)|cylinder:stone|(?:cone|bole):bark|(?:lanternStem|lampStandard|lanternHead|lampCrook):rail|lanternPane:lanternPane):false(?::bridge)?$/;
  for (const o of scene.children) {
    if (!o.isMesh || covered.has(o) || o.children.length || o.matrixAutoUpdate || o.isSkinnedMesh ||
        o.isBatchedMesh || o.morphTargetInfluences || o.userData.dynamic || !o.frustumCulled ||
        o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        o.onAfterRender !== THREE.Object3D.prototype.onAfterRender) continue;
    const g = o.geometry, m = o.material, p = g?.attributes?.position;
    const baked = !!o.userData.sources, im = o.isInstancedMesh ? o.instanceMatrix : null;
    if (!m?.userData?.gardenPatch || m.userData.gardenNameBacking || m.userData.flatNameSign ||
        m.userData.foliageUniforms || m.userData.vineUniforms || m.userData.twinkle ||
        m.wireframe || m.transparent || m.displacementMap || (!m.isMeshStandardMaterial && !m.isMeshBasicMaterial) ||
        m.onBeforeRender !== THREE.Material.prototype.onBeforeRender || !p || p.itemSize !== 3 ||
        !p.count || p.count > 1024 || p.normalized || p.isInterleavedBufferAttribute ||
        !(p.array instanceof Float32Array) || !g.attributes.gardenOwner || g.groups.length ||
        Object.keys(g.attributes).some(k => !['position','normal','uv','gardenOwner','gardenRevealPoint'].includes(k)) ||
        g.drawRange.start !== 0 || g.drawRange.count !== Infinity ||
        (baked ? (im && o.count !== 1) : (!im || !o.userData.instanceAttributes || !rigid.test(o.name))) ||
        (im && (!(o.count > 0) || o.count > 512 || o.count > im.count || im.itemSize !== 16 ||
                im.normalized || !(im.array instanceof Float32Array)))) continue;
    // Geometry in a baked mesh is already in world space (one identity instance
    // is also used by this garden). The other batches have affine transforms.
    const local = new THREE.Box3().setFromBufferAttribute(p), bounds = new THREE.Box3();
    const parts = [];
    if (im) {
      for (let i=0; i<o.count; i++) {
        o.getMatrixAt(i, matrix);
        if (!(i % 4)) parts.push(new THREE.Box3());
        parts[parts.length-1].union(tmp.copy(local).applyMatrix4(matrix));
      }
      for (const b of parts) bounds.union(b.expandByScalar(.15));
    } else bounds.copy(local).expandByScalar(.15);
    if (bounds.isEmpty() || !Number.isFinite(bounds.min.x+bounds.min.y+bounds.min.z+
                                          bounds.max.x+bounds.max.y+bounds.max.z)) continue;
    const mark = () => im ? { o, source:g, count:o.count } : { o, g, first:0, size:Infinity };
    rows.push({ o, g, m, p, pos:p.array, pv:p.version, im, arr:im?.array, iv:im?.version, count:o.count,
      before:m.onBeforeCompile, bounds, parts:parts.length>1 ? parts : null, view:mark(), light:mark() });
    counters.boxes += parts.length || 1;
  }
  counters.rows = rows.length;
  let floor = -Infinity;
  const skyVolume = {
    intersectsBox(box) {
      if (box.max.y < floor) { counters.yBlocks++; return false; }
      return frustum.intersectsBox(box);
    }
  };
  function reject(volume, records, shadow, allowCasters) {
    for (const r of rows) {
      const {o,g,m,p,im} = r;
      if (!o.visible || !o.frustumCulled || !m.visible || o.parent !== scene || o.children.length ||
          o.geometry !== g || o.material !== m || o.userData.dynamic || m.transparent || m.wireframe ||
          m.displacementMap || m.onBeforeCompile !== r.before ||
          o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
          o.onAfterRender !== THREE.Object3D.prototype.onAfterRender ||
          g.attributes.position !== p || p.array !== r.pos || p.version !== r.pv ||
          g.drawRange.start !== 0 || g.drawRange.count !== Infinity ||
          o.count !== r.count || (im && (o.instanceMatrix !== im || im.array !== r.arr || im.version !== r.iv)) ||
          !o.matrixWorld.equals(identity)) continue;
      if (shadow ? (!o.castShadow || !o.customDepthMaterial?.userData.gardenPatch)
                 : (o.castShadow && !allowCasters)) continue;
      if (volume.intersectsBox(r.bounds)) {
        if (!r.parts) continue;
        let hit = false;
        for (let i=0; i<r.parts.length; ++i) {
          if (volume.intersectsBox(r.parts[i])) { hit = true; break; }
        }
        if (hit) continue;
      }
      // Camera and light records must be different: clipShadow() restores
      // camera exclusions before entering the shadow pass and reapplies them
      // afterward. finish() restores the original scene even after an error.
      records.push(shadow ? r.light : r.view);
      o.visible = false;
      if (shadow) { counters.depth++; stats.depth.batches++; }
      else { counters.dropped++; stats.batches++; }
    }
  }
  return {
    clear() {
      counters.dropped = counters.depth = counters.yBlocks = 0;
      counters.upward = false;
    },
    view(camera, allowCasters, records) {
      if (!camera.isPerspectiveCamera || camera.isArrayCamera || scene.overrideMaterial) return frustum;
      floor = sky ? motionFloor86(camera) : -Infinity;
      const up = counters.upward = floor !== -Infinity;
      const volume = up ? skyVolume : frustum;
      if (edges || up) reject(volume, records, false, allowCasters);
      return volume;
    },
    depth(volume, records) {
      if (depth && !scene.overrideMaterial) reject(volume, records, true, true);
    }
  };
}
