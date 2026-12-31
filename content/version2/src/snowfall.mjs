// Falling snow in winter: one draw of soft points in a box that wraps around the camera. Each flake keeps a
// fixed place in the world (the wrap is computed in world space), so walking does not drag the snow along.
import { lcg32 } from './seeded-random.mjs';
export const SNOWFALL = {
  count: 1400,
  economyCount: 450,
  box: [44, 26, 44],
  fall: 1.1,
  size: 0.11,
  level: 0.74
};

// Deterministic flake seeds in [0,1)^3 plus a per-flake phase.
export function flakeSeeds(count, seed = 11) {
  return Float32Array.from({ length: count * 4 }, lcg32(seed));
}

function createOakFall87(THREE, points, resources, seeds) {
  // Reuse the scene node. A separate tiny buffer keeps the snow's original sorting centre and seeds.
  const sites = [];
  let mesh = null, paint = null, previous = null, t = 0, q, eye;
  function site(position) { sites.push(position.x, position.y, position.z); }
  function build() {
    const n = sites.length / 3, coords = new Float32Array(36 * 3);
    for (let i = 0; i < 36; ++i) {
      // The first 24 positions are groups of four on six oak limbs. Visit alternate limbs first.
      const j = (i * 7 % n) * 3;
      for (let a = 0; a < 3; ++a) coords[3 * i + a] = sites[j + a];
    }
    mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
    mesh.setAttribute('flake', new THREE.Float32BufferAttribute(seeds.subarray(0, 36 * 4), 4));
    resources.add(mesh);
    paint = new THREE.ShaderMaterial({
      name: 'garden-oak-fall-87', transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        leafTime: {value: 0}, leafAir: {value: new THREE.Vector3()},
        leafScale: {value: 1}, leafDay: {value: 1}, leafFade: {value: 1}
      }]),
      vertexShader: `attribute vec4 flake;
        uniform float leafTime, leafScale, leafDay, leafFade;
        uniform vec3 leafAir;
        varying vec4 leafPaint;
        varying vec3 leafTilt;
        #include <fog_pars_vertex>
        void main(){
          float age = fract(flake.w + leafTime * (.102 + .052 * flake.z));
          float phi = flake.x * 6.2831853 + age * (9. + 6. * flake.y);
          float wave = sin(phi), roll = cos(phi);
          vec3 p = position;
          p.y = mix(position.y - .35, .28, age) + .07 * wave;
          p.xz += (flake.xy - .5) * 1.45 + vec2(.30 * wave, .22 * roll);
          p.xz += age * (vec2(1.3, .18) + .86 * leafAir.xy);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.);
          float depth = max(.2, -mvPosition.z);
          gl_PointSize = clamp(leafScale * (.059 + .029 * flake.y) / depth, 1., 16.);
          float alpha = smoothstep(.01,.14,age) * (1. - smoothstep(.85, .995, age));
          alpha *= leafFade * smoothstep(.6, 1.7, depth);
          vec3 tint = mix(vec3(.53,.074,.012), vec3(.97,.52,.071), flake.y);
          leafPaint = vec4(tint * leafDay * (.83 + .16 * wave), alpha);
          leafTilt = vec3(roll, wave, .32 + .36 * abs(sin(phi * 1.43)));
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying vec4 leafPaint;
        varying vec3 leafTilt;
        #include <fog_pars_fragment>
        void main(){
          vec2 p = gl_PointCoord * 2. - 1.;
          vec2 l = vec2(dot(p,leafTilt.xy), dot(p,vec2(-leafTilt.y,leafTilt.x)));
          float mid = abs(l.y / leafTilt.z);
          float edge = l.x * l.x + mid * (.72 + .33 * mid);
          float a = leafPaint.a * (1. - smoothstep(.64, 1., edge));
          if (a < .018) discard;
          gl_FragColor = vec4(leafPaint.rgb * (1. - .20 * smoothstep(.02, .20, mid)), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`
    });
    resources.add(paint);
  }
  function pause() { previous = null; points.visible = false; }
  function update(now, camera, height, air, quality, night) {
    if (!air || !air.z || !sites.length || quality === 'low' || !Number.isFinite(now)) return pause();
    const pos = camera.position, y = pos.y - 5.5, d2 = pos.x * pos.x + y * y + pos.z * pos.z;
    if (d2 >= 54 * 54) return pause();
    // The standalone perspective camera has just been posed. Its inverse matrix can be one frame old.
    const m = camera.projectionMatrix.elements, sx = m[0], sy = m[5];
    if (camera.isPerspectiveCamera && !camera.parent && !m[8] && !m[9]) {
      if (!q) { q = new THREE.Quaternion(); eye = new THREE.Vector3(); }
      eye.set(-pos.x, -y, -pos.z).applyQuaternion(q.copy(camera.quaternion).invert());
      // A conservative 12 m radius covers every crown origin, its complete fall and lateral drift.
      if (eye.z > 12 || Math.abs(eye.x * sx) + eye.z > 12 * Math.sqrt(1 + sx * sx) ||
          Math.abs(eye.y * sy) + eye.z > 12 * Math.sqrt(1 + sy * sy)) return pause();
    }
    if (!mesh) build();
    const dt = previous === null ? 0 : now - previous;
    if (dt > 0 && dt < 500) t += Math.min(100, dt) * .001;
    previous = now;
    const u = paint.uniforms;
    u.leafTime.value = t;
    u.leafAir.value.copy(air);
    u.leafScale.value = height * sy;
    u.leafDay.value = 1 - .78 * night;
    u.leafFade.value = Math.min(1, (54 * 54 - d2) / (54 * 54 - 41 * 41));
    mesh.setDrawRange(0, quality === 'ultra' ? 36 : quality === 'high' ? 24 : 12);
    if (points.geometry !== mesh) {
      points.name = 'garden-oak-fall';
      points.geometry = mesh;
      points.material = paint;
    }
    points.visible = true;
  }
  return { site, pause, update };
}

export function createSnowfall(THREE, { scene, resources, economy = false }) {
  const seeds = flakeSeeds(SNOWFALL.count),
    geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(SNOWFALL.count * 3), 3)
  );
  geometry.setAttribute('flake', new THREE.Float32BufferAttribute(seeds, 4));
  geometry.setDrawRange(0, economy ? SNOWFALL.economyCount : SNOWFALL.count);
  resources.add(geometry);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        time: { value: 0 },
        centre: { value: new THREE.Vector3() },
        box: { value: new THREE.Vector3(...SNOWFALL.box) },
        fall: { value: SNOWFALL.fall },
        size: { value: SNOWFALL.size },
        scale: { value: 400 },
        level: { value: SNOWFALL.level }
      }
    ]),
    vertexShader: `attribute vec4 flake;
      uniform float time;
      uniform vec3 centre;
      uniform vec3 box;
      uniform float fall;
      uniform float size;
      uniform float scale;
      varying float flakeAlpha;
      #include <fog_pars_vertex>
      void main(){
        vec3 p=flake.xyz*box;
        p.y-=time*fall*(.75+.5*flake.w);
        p.x+=sin(time*.6+flake.w*6.283)*.6;
        p.z+=cos(time*.5+flake.w*4.1)*.5;
        // Wrap into the box around the camera, in world space.
        vec3 corner=centre-box*.5;
        p=corner+mod(p-corner,box);
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        float depth=max(.2,-mvPosition.z);
        gl_PointSize=clamp(size*scale/depth,1.,9.);
        // Fade at the box edges so the wrap never shows, and very close to the lens.
        vec3 q=abs(p-centre)/(box*.5);
        flakeAlpha=(1.-smoothstep(.75,1.,max(q.x,max(q.y,q.z))))*smoothstep(.3,1.2,depth);
        gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform float level;varying float flakeAlpha;
      #include <fog_pars_fragment>
      void main(){
        vec2 c=gl_PointCoord*2.-1.;
        float a=(1.-smoothstep(.35,1.,dot(c,c)))*flakeAlpha;
        if(a<.02)discard;
        gl_FragColor=vec4(vec3(level),a*.85);
        #include <fog_fragment>
      }`
  });
  resources.add(material);
  const points = new THREE.Points(geometry, material);
  points.name = 'garden-snowfall';
  points.frustumCulled = false;
  points.userData.dynamic = true;
  points.renderOrder = 5;
  points.visible = false;
  scene.add(points);
  const oak87 = createOakFall87(THREE, points, resources, seeds);
  let autumn87 = false, previous = null,
    elapsed = 0;
  return {
    points,
    oakSite87: oak87.site,
    setVisible(value, autumn = false) {
      oak87.pause();
      autumn87 = !!autumn && !value;
      points.name = "garden-snowfall";
      points.geometry = geometry;
      points.material = material;
      points.visible = !!value;
    },
    setEconomy(value) {
      geometry.setDrawRange(0, value ? SNOWFALL.economyCount : SNOWFALL.count);
    },
    // moving is false under reduced motion: the flakes stay where they are.
    update(now, camera, viewHeight, moving = true, air, quality, night = 0) {
      if (autumn87) return moving ? oak87.update(now, camera, viewHeight, air, quality, night) : oak87.pause();
      if (!points.visible) return;
      if (moving && previous !== null) elapsed += Math.min(0.1, (now - previous) / 1000);
      previous = now;
      material.uniforms.time.value = elapsed;
      material.uniforms.centre.value.copy(camera.position);
      material.uniforms.scale.value = viewHeight;
    },
    get visible() {
      return !autumn87 && points.visible; // Only snow requests continuous idle rendering.
    }
  };
}
