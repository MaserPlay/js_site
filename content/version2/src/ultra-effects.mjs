// Ultra graphics' extras, driven from the garden's frame (garden.mjs):
// - applyTo(world): shadows from the key light, three more lamp lights and a brighter aurora;
// - updateReflection(): the pools' mirror of the world round the garden (water-effects.mjs);
// - updateShafts(): the sun shafts through the crowns (sun-shafts.mjs).
// The level, the renderer, the world and the glow chain come through getters: garden.mjs makes the renderer at boot
// and swaps the world on a relayout.
import * as THREE from './vendor/three.module.js';
import { createShadowRegions } from './shadow-regions.mjs';
import { SUN_SHAFT_LOOKS, sunShaftState } from './sun-shafts.mjs';

// size: the cube map's face (px); every: frames between two faces drawn; lift: its height over the islands' mean (m).
const REFLECTION = { size: 256, every: 4, lift: 3 };

// ultra(): whether the level is Ultra; renderer(), world(), bloom(): the current ones; camera: the view's camera;
// shaftLook: a SUN_SHAFT_LOOKS name to preview (audit addresses, ?shafts=), else the medium look.
export function createUltraEffects({ ultra, renderer, world, bloom, camera, shaftLook = null }) {
  // Shadows from the key light (world.setShadows), three more lamp lights and a brighter aurora. The renderer's
  // shadow pass is on only then; turning it on or off remakes the lit materials' programs once (a level change by
  // hand).
  function applyTo(target) {
    const on = ultra();
    renderer().shadowMap.enabled = on;
    target.setShadows?.(on);
    target.setUltraLamps?.(on);
    target.backdrop?.setUltra?.(on);
  }

  // The pools mirror the world round the garden, seen from above its middle into a small cube map: the sky with its
  // real clouds, the sun or moon, the aurora, the mountains and the balloons. Only the backdrop: the islands,
  // pavilions and trees, seen from the middle and not from each pool, showed in the pools as stray coloured patches.
  // One face is drawn every few frames, without remaking the shadows; the first time all six at once, so the pools
  // never show an empty mirror.
  // The cube represents a backdrop moving slowly; the viewer's camera cannot invalidate it.
  // Keep map size/mipmaps, and update six faces over 1.2 s at idle, instead of 0.4 s at 60fps.
  // A lighting change gets the original refresh cadence until the transition settles.
  let reflectionFaces=0,reflectionSkipped=0,reflectLight=null,reflectFastUntil=0;
  const gpuTuningOn=new URLSearchParams(location.search).get('gpuTuning')!=='off';
  function reflectionStats(){return {faces:reflectionFaces,skipped:reflectionSkipped};}
  let reflection = null;
  const regions = createShadowRegions(THREE);
  const allowRegions = new URLSearchParams(location.search).get('shadowRegions') !== 'off';
  const shadowLight = new THREE.Vector3();
  let shadowWorld = null, shadowAt = -Infinity, shadowFrames = 0, shadowSkipped = 0, lastRevision = -1;
  const reuseShadow = THREE.REVISION === '186' && new URLSearchParams(location.search).get('shadowReuse') !== 'off';
  let shadowTransfers = 0;
  // The old scene's last frame is already on the overlay. The first reflection
  // of the new world has finished. Reuse storage only, never old depth values.
  // The world change forces an unscissored redraw before the main scene.
  function takeShadowStorage(w) {
    if (!reuseShadow || !shadowWorld || shadowWorld === w || !w.key.castShadow) return;
    const from = shadowWorld.key.shadow, to = w.key.shadow, map = from.map;
    if (to.map || !map || map.scissorTest || map.isWebGLCubeRenderTarget || map.samples ||
        map.depthTexture?.compareFunction == null || from.mapPass ||
        map.width !== to.mapSize.x || map.height !== to.mapSize.y) return;
    from.map = null;
    to.map = map;
    // r186 selects reversed depth just before updateMatrices. It normally
    // refreshes the camera projection at allocation, which we just skipped.
    // Repeat that one step at the same point, once, on the new light.
    const update = to.updateMatrices;
    to.updateMatrices = function (light, camera) {
      this.updateMatrices = update;
      this.camera.updateProjectionMatrix();
      return update.call(this, light, camera);
    };
    to.needsUpdate = true;
    shadowTransfers++;
  }
  function invalidate() {
    regions.reset();
    shadowWorld = null;
    shadowAt = -Infinity;
    reflectLight = null;
    if (reflection) reflection.world = null;
  }
  function updateShadows(now, tune = false, transition = false) {
    const r = renderer(), w = world();
    if (!ultra() || (!tune && !allowRegions)) {
      r.shadowMap.autoUpdate = true;
      shadowWorld = null;
      regions.reset();
      return;
    }
    r.shadowMap.autoUpdate = false;
    if (shadowWorld !== w) takeShadowStorage(w);
    const changed = shadowWorld !== w || lastRevision !== w.shadowRevision ||
      !w.key.shadow.map || !w.key.position.equals(shadowLight);
    // Manual quality keeps the full update rate. Only skip untouched texels.
    const due = !tune || changed || now - shadowAt >= 50;
    r.shadowMap.needsUpdate = due;
    if (!due) { shadowSkipped++; return; }
    shadowAt = now;
    shadowWorld = w;
    lastRevision = w.shadowRevision;
    shadowLight.copy(w.key.position);
    shadowFrames++;
    if (allowRegions) regions.prepare(w, changed || transition);
  }
  function shadowStats() {
    const stats = regions.stats();
    return { frames: shadowFrames - stats.reused, skipped: shadowSkipped + stats.reused, transfers: shadowTransfers, ...stats };
  }

  function prepareReflection(w) {
    // Use the painted sky when half-float targets are unavailable.
    if (!ultra() || !bloom()) {
      if (reflection) {
        (reflection.world || w).setWaterReflection?.(null);
        reflection.target.dispose();
        reflection = null;
        reflectLight = null;
      }
      return;
    }
    if (!reflection) {
      const target = new THREE.WebGLCubeRenderTarget(REFLECTION.size, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter
      });
      reflection = { target, cube: new THREE.CubeCamera(0.5, 1200, target), world: null, face: 0, tick: 0 };
    }
    if (reflection.world !== w) {
      const anchors = w.route.anchors,
        height = anchors.reduce((sum, p) => sum + p.y, 0) / anchors.length;
      reflection.cube.position.set(0, height + REFLECTION.lift, 0);
      reflection.cube.updateMatrixWorld();
      w.setWaterReflection?.(reflection.target.texture);
      reflection.world = w;
      reflection.far = w.scene.children.filter(
        o => o.userData.backdrop || /^(mountains-b|garden-sky-life)/.test(o.name)
      );
      reflection.fresh = true;
    }
    return reflection;
  }
  function compileReflection() {
    const w = world(), map = prepareReflection(w);
    if (!map) return;
    const r = renderer(), previous = r.getRenderTarget();
    const casts = w.key.castShadow;
    // A read-only view without reparenting the garden's children.
    const backdrop = new THREE.Group();
    backdrop.children = map.far;
    try {
      r.setRenderTarget(map.target, 0);
      const jobs = [r.compileAsync(backdrop, camera, w.scene)];
      if (w.key.shadow.map || !casts) return Promise.all(jobs);
      jobs.push(prepareDepthPrograms(r, w));
      w.key.castShadow = false;
      jobs.push(r.compileAsync(backdrop, camera, w.scene));
      return Promise.all(jobs);
    } finally {
      w.key.castShadow = casts;
      r.setRenderTarget(previous);
    }
  }
  function updateReflection(quiet = false, at = 0, active = false) {
    const w = world(), map = prepareReflection(w);
    if (!map) return;
    if (map.fresh) {
      map.next871=false;
      // The first six faces have no shadow texture yet. Isolate just
      // their light state from the main scene, so its first shadow fill
      // can reuse the depth shaders linked above. No mesh is cloned.
      const faces = w.key.castShadow && !w.key.shadow.map ? Object.create(w.scene) : w.scene;
      drawReflectionFaces(0, 6, faces);
      map.fresh = false;
      return;
    }
    const now=performance.now();const sun=w.backdrop.sun, l=w.backdrop.getLight(), light=[sun.position.x,sun.position.y,sun.position.z,sun.material.opacity,l.sunStrength,l.moonStrength];
    if(!reflectLight||light.some((v,i)=>Math.abs((v||0)-(reflectLight[i]||0))>.015)){reflectLight=light;reflectFastUntil=now+900;}
    const every=gpuTuningOn&&quiet&&now>=reflectFastUntil?Math.max(REFLECTION.every,6):REFLECTION.every;
    const scheduled=!(++map.tick % every);
    // Interleave the periodic work only during ordinary mobile motion.
    // Keep the canonical tick and every face. Even periods cannot collide on
    // adjacent ticks. Never queue a second deferral or delay a fresh map.
    if (!map.next871) {
      if (!scheduled) {reflectionSkipped++;return;}
      if (active && !quiet && now>=reflectFastUntil && at-shadowAt>=50 &&
          w===shadowWorld && lastRevision===w.shadowRevision && w.key.shadow.map &&
          w.key.position.equals(shadowLight)) {
        map.next871=true; reflectionSkipped++;  return;
      }
    }
    map.next871=false;
    drawReflectionFaces(reflection.face, 1);
    reflection.face = (reflection.face + 1) % 6;
  }
  // Adjacent faces share the same simulation instant, visible backdrop and lights.
  function drawReflectionFaces(firstFace, count, view) {
    const r = renderer(),
      w = world(),
      { target, cube, far } = reflection,
      // Lights stay: hiding one would change the lit materials' programs for the balloons.
      near = w.scene.children.filter(o => o.visible && !o.isLight && !far.includes(o)),
      previous = r.getRenderTarget(),
      previousFace = r.getActiveCubeFace(),
      previousLevel = r.getActiveMipmapLevel(),
      autoShadows = r.shadowMap.autoUpdate,
      needsShadow = r.shadowMap.needsUpdate,
      casts = w.key.castShadow,
      matrixUpdate = w.scene.matrixWorldAutoUpdate;
    if (cube.coordinateSystem !== r.coordinateSystem) {
      cube.coordinateSystem = r.coordinateSystem;
      cube.updateCoordinateSystem();
    }
    try {
      near.forEach(o => (o.visible = false));
      r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false;
      // The first depth texture does not exist yet on a fresh world.
      if (!w.key.shadow.map) w.key.castShadow = false;
      w.sky.position.copy(cube.position);
      // No traversal of the hidden garden for a reflection. Refresh the
      // backdrop and lights only. The main pass updates the complete scene.
      w.scene.matrixWorldAutoUpdate = false;
      for (const o of far) o.updateMatrixWorld();
      for (const o of w.scene.children) if (o.isLight) o.updateMatrixWorld();
      for (let face = firstFace; face < firstFace + count; ++face) {
        reflectionFaces++;
        target.texture.generateMipmaps = face === 5;
        r.setRenderTarget(target, face);
        if (r.state.buffers.depth.getReversed() && r.autoClear === false) r.clearDepth();
        r.render(view || w.scene, cube.children[face]);
      }
    } finally {
      target.texture.generateMipmaps = true;
      w.scene.matrixWorldAutoUpdate = matrixUpdate;
      w.key.castShadow = casts;
      r.shadowMap.autoUpdate = autoShadows;
      r.shadowMap.needsUpdate = needsShadow;
      near.forEach(o => (o.visible = true));
      w.sky.position.copy(camera.position);
      r.setRenderTarget(previous, previousFace, previousLevel);
    }
  }

  // Shafts from the sun through the crowns, from where the sun is on screen this frame. The look is a choice for the
  // owner [?]; it is a copy, so an audit's live tuning (garden.mjs shaftLook) never changes the table.
  const look = { ...(SUN_SHAFT_LOOKS[shaftLook] || SUN_SHAFT_LOOKS.medium) },
    sunOnScreen = new THREE.Vector3(),
    sunInView = new THREE.Vector3();
  function updateShafts() {
    const b = bloom();
    if (!b) return;
    const w = world(),
      sun = w.backdrop.sun;
    if (!ultra() || !b.enabled || !sun.visible) return b.setShafts(null);
    camera.updateMatrixWorld();
    sunInView.copy(sun.position).applyMatrix4(camera.matrixWorldInverse);
    sunOnScreen.copy(sun.position).project(camera);
    b.setShafts(
      sunShaftState(look, {
        x: (sunOnScreen.x + 1) / 2,
        y: (sunOnScreen.y + 1) / 2,
        inFront: sunInView.z < 0,
        height: sun.position.y / sun.position.length(),
        sunStrength: sun.material.opacity,
        sunColor: w.backdrop.sunColor
      })
    );
  }

  return { applyTo, compileReflection, updateReflection, updateShafts, shaftLook: look, reflectionStats,
    updateShadows, shadowStats, finishShadows: regions.finish, invalidate,
    dispose() {
      regions.finish();
      regions.reset();
      reflection?.target.dispose();
      reflection = null;
    }
  };
}

// The first shadow draw normally links several owner/reveal variants in
// sequence. Their exact depth materials already exist at boot. While the
// linear offscreen target is active, queue them with the other programs.
// The shadow pass has no scene fog and still uses the world's lights.
function prepareDepthPrograms(renderer, world) {
  const scene = world.scene;
  if (THREE.REVISION !== '186' || !renderer.shadowMap.enabled || renderer.shadowMap.type === THREE.VSMShadowMap ||
      !world.key?.castShadow || !world.key.shadow ||
      !renderer.extensions.has('KHR_parallel_shader_compile')) return;
  const seen = new Map();
  const view = {
    traverseVisible() {},
    traverse(visit) {
      scene.traverseVisible(o => {
        const d = o.customDepthMaterial, m = o.material;
        if (!o.castShadow || !o.isMesh || !d?.isMeshDepthMaterial || !d.userData.gardenPatch ||
            !m?.visible || m.isShaderMaterial || m.displacementMap || m.clipShadows) return;
        const flags = +!!o.isInstancedMesh | (+!!o.instanceColor << 1) | (+!!o.isSkinnedMesh << 2);
        const group = seen.get(d) || 0;
        if (group & (1 << flags)) return;
        seen.set(d, group | (1 << flags));
        d.side = m.shadowSide ?? (m.side === THREE.DoubleSide ? THREE.DoubleSide :
          m.side === THREE.FrontSide ? THREE.BackSide : THREE.FrontSide);
        d.map = m.map;
        d.alphaMap = m.alphaMap;
        d.alphaTest = m.alphaToCoverage ? .5 : m.alphaTest;
        const caster = Object.create(o);
        caster.material = d;
        visit(caster);
      });
    }
  };
  const depthView = Object.create(scene);
  depthView.fog = null;
  return renderer.compileAsync(view, world.key.shadow.camera, depthView);
}
