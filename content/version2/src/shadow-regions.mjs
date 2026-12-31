// A directional shadow map is independent of the viewer. On a stable map the
// moving balloons, signs and visitors affect only the union of their old
// and new projections.
// Preserve every texel outside it. Render all possible occluders inside it,
// including static scenery uncovered by a moving balloon. No copied depth map.
export function createShadowRegions(THREE) {
  const cache = new Map(), excluded = [];
  const ball = new THREE.Sphere(), lightMatrix = new THREE.Matrix4(), targetMatrix = new THREE.Matrix4();
  let source = null, revision = -1, stamp = 0, pending = null, activeMap = null;
  let full = 0, partial = 0, reused = 0, area = 0, omitted = 0;
  const stats = () => ({ full, partial, reused, mapEquivalents: +area.toFixed(3), omitted });
  function reset() {
    source = null;
    revision = -1;
    cache.clear();
  }
  function finish() {
    if (pending) {
      pending.scene.onBeforeRender = pending.previous;
      pending = null;
    }
    if (activeMap) {
      activeMap.scissorTest = false;
      activeMap.scissor.set(0, 0, activeMap.width, activeMap.height);
      activeMap = null;
    }
    for (const o of excluded) o.castShadow = true;
    excluded.length = 0;
  }
  function redrawAll() {
    full++;
    area++;
    reset();
  }
  // Called after three has updated matrixWorld, before the shadow pass.
  function plan(r, world, camera) {
    const light = world.key, shadow = light.shadow, map = shadow.map;
    const w = map.width, h = map.height;
    const basis = shadow.matrix.elements;
    const rx = w * Math.hypot(basis[0], basis[4], basis[8]);
    const ry = h * Math.hypot(basis[1], basis[5], basis[9]);
    const fresh = source !== map || revision !== world.shadowRevision;
    if (fresh) {
      reset();
      source = map;
      revision = world.shadowRevision;
      lightMatrix.copy(light.matrixWorld);
      targetMatrix.copy(light.target.matrixWorld);
    } else if (!lightMatrix.equals(light.matrixWorld) || !targetMatrix.equals(light.target.matrixWorld)) {
      redrawAll();
      return;
    }
    let all = fresh, x0 = w, y0 = h, x1 = 0, y1 = 0;
    ++stamp;
    function add(box) {
      if (box.x1 <= 0 || box.y1 <= 0 || box.x0 >= w || box.y0 >= h) return;
      x0 = Math.min(x0, box.x0);
      y0 = Math.min(y0, box.y0);
      x1 = Math.max(x1, box.x1);
      y1 = Math.max(y1, box.y1);
    }
    function visit(o) {
      if (!o.castShadow || !o.isMesh || (o.isInstancedMesh && o.count === 0) || !o.layers.test(camera.layers)) return;
      const g = o.geometry, m = o.material;
      // The visitor is bounded in rig space, including its extremities and
      // all supported walk / idle poses. Unknown deformers force a full pass.
      const rig = o.isSkinnedMesh && o.userData.shadowEnvelope;
      if (Array.isArray(m) || (!rig && (o.isSkinnedMesh || o.morphTargetInfluences)) ||
          m.displacementMap || !o.frustumCulled) {
        all = true;
        return;
      }
      if (!m.visible) return;
      let row = cache.get(o);
      const instanceVersion = o.instanceMatrix?.version;
      if (!row) {
        row = { matrix: new THREE.Matrix4(), tracked: rig || o.userData.shadowRigid || /^sky-balloon-\d+$/.test(o.name) };
        cache.set(o, row);
        all = true;
      } else if (row.g !== g || row.m !== m || row.count !== o.count || row.iv !== instanceVersion ||
                 row.pv !== g.attributes.position.version || row.alpha !== m.alphaTest || row.map !== m.map) {
        all = true;
      } else if (!rig && row.matrix.equals(o.matrixWorld)) {
        row.seen = stamp;
        return;
      } else if (row.tracked) add(row);
      else all = true;
      row.g = g; row.m = m; row.iv = instanceVersion; row.pv = g.attributes.position.version;
      row.count = o.count; row.alpha = m.alphaTest; row.map = m.map;
      row.matrix.copy(o.matrixWorld); row.seen = stamp;
      const owner = o.isInstancedMesh || rig ? o : g;
      if (!owner.boundingSphere) owner.computeBoundingSphere();
      ball.copy(owner.boundingSphere);
      if (rig) ball.radius = Math.max(ball.radius, rig);
      ball.applyMatrix4(o.matrixWorld);
      ball.center.applyMatrix4(shadow.matrix);
      const x = ball.center.x * w, y = ball.center.y * h, radius = ball.radius;
      if (!(radius >= 0) || !Number.isFinite(x + y + radius)) { all = true; row.unknown = true; return; }
      // Guard the raster edge and rounding; no change to shadow texel scale or PCF.
      row.x0 = Math.floor(x - radius * rx) - 3;
      row.x1 = Math.ceil(x + radius * rx) + 3;
      row.y0 = Math.floor(y - radius * ry) - 3;
      row.y1 = Math.ceil(y + radius * ry) + 3;
      if (row.tracked) add(row);
    }
    world.scene.traverseVisible(visit);
    for (const [o, row] of cache) {
      if (row.unknown || row.seen !== stamp) { cache.delete(o); all = true; }
    }
    if (all) { full++; area++; return; }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0);
    x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    if (x1 <= x0 || y1 <= y0) {
      r.shadowMap.needsUpdate = false;
      reused++;
      return;
    }
    const share = ((x1 - x0) * (y1 - y0)) / (w * h);
    if (share > 0.75) { full++; area++; return; }
    activeMap = map;
    map.scissor.set(x0, y0, x1 - x0, y1 - y0);
    map.scissorTest = true;
    for (const [o, row] of cache) {
      if (row.x1 < x0 || row.y1 < y0 || row.x0 > x1 || row.y0 > y1) {
        o.castShadow = false;
        excluded.push(o);
      }
    }
    world.visibility?.clipShadow(r, shadow);
    omitted += excluded.length;
    partial++;
    area += share;
  }
  function prepare(world, invalidate) {
    const map = world.key.shadow.map;
    if (invalidate || !map || map.scissorTest || map.isWebGLCubeRenderTarget || !world.key.isDirectionalLight) {
      redrawAll();
      return;
    }
    const scene = world.scene, previous = scene.onBeforeRender;
    pending = { scene, previous };
    scene.onBeforeRender = function (r, s, camera, target) {
      this.onBeforeRender = previous;
      pending = null;
      previous.call(this, r, s, camera, target);
      plan(r, world, camera);
    };
  }
  return { prepare, finish, stats, reset };
}