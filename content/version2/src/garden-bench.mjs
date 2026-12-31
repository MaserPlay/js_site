// Built-in benchmark (?bench=1, ?bench=winter, or Settings > Benchmark): the camera flies one fixed ~38 s route
// through the garden at a fixed season and time of day with the UI hidden and input locked, then a glass card
// shows the score, frame-time statistics, a frame-time graph and the device specs. Nothing is sent anywhere;
// the last runs stay in this browser's localStorage. Nothing here runs until a test is started, so normal
// visitors pay nothing per frame.

import { opening, armPair, cancelPair, reloadAfter, takePair, copyKeys, entryBlock,
  entrySummary, offerReport, shareAvailable, runBreaks, qualityOrder, deviceLabels, offerSeries,
  nextSeriesPage, seriesRequested, observedEntry, entryComparison871, clockLabel871 } from './bench-entry.mjs';

export const BENCH = {
  // Seconds of the route not counted (shaders, textures and caches settle), and the whole route.
  warmup: 4,
  duration: 38,
  // The score is normalised to a Full HD frame.
  baselinePixels: 1920 * 1080,
  // Frames recorded per run (38 s at 400 fps), preallocated so a run allocates nothing per frame.
  capacity: 16000,
  gpuQueries: 8,
  historyKey: 'garden-bench-history',
  historySize: 10,
  // Overlay text refresh (ms), and the delay before ?bench=1 starts after the garden is ready.
  overlayMs: 250,
  autoDelay: 1500,
  // Common display rates the refresh estimate snaps to.
  rates: [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240, 360]
};
// Fixed scenes: summer sunset (the default) and the heavier winter night (snow, lit windows, glow).
export const BENCH_SCENES = {
  summer: { season: 'summer', time: 'sunset' },
  winter: { season: 'winter', time: 'night' }
};

// ?bench=1 | summer -> 'summer', ?bench=winter | night -> 'winter', otherwise null.
export function benchRequest(search = '') {
  const value = new URLSearchParams(search).get('bench');
  if (value === '1' || value === 'summer') return 'summer';
  if (value === 'winter' || value === 'night') return 'winter';
  return null;
}

// ---------- Route ----------
const TAU = Math.PI * 2;
const mod = (a, m) => ((a % m) + m) % m;
const key = (t, p, l, phase) => ({ t, p: [p.x, p.y, p.z], l: [l.x, l.y, l.z], phase });
const v = (x, y, z) => ({ x, y, z });

// The phases of the route in seconds (for the progress line and the tests).
export const BENCH_PHASES = [
  { name: 'orbit', from: 0, to: 11 },
  { name: 'bridge', from: 11, to: 16.5 },
  { name: 'trip', from: 16.5, to: 25.6 },
  { name: 'centre', from: 25.6, to: 31 },
  { name: 'horizon', from: 31, to: 38 }
];
export const benchPhase = t => (BENCH_PHASES.find(p => t < p.to) || BENCH_PHASES.at(-1)).name;

// Keyframes of the route from a plain description of the garden:
// { radius, segments, point(p, offset, eye), normal(p), station: { island: {x, z}, deck } | null, floor }.
// Pure and deterministic: the same garden gives the same route every run.
export function buildBenchRoute(g) {
  const r = Math.max(10, g.radius || 22),
    floor = Number.isFinite(g.floor) ? g.floor : -6,
    keys = [],
    centre = v(0, 1.3, 0),
    hasBridge = (g.segments || 0) >= 1 && typeof g.point === 'function';
  // Bridge: the middle of the first span, seen from its outer side.
  let bridge = v(r, 0.3, 0),
    side = v(1, 0, 0);
  if (hasBridge) {
    bridge = g.point(0.5, 0, 0);
    const n = g.normal(0.5),
      out = n.x * bridge.x + n.z * bridge.z >= 0 ? 1 : -1;
    side = v(n.x * out, 0, n.z * out);
  }
  const approach = v(bridge.x + side.x * 16, bridge.y + 9, bridge.z + side.z * 16);
  // 1. Orbit: from the overview's home direction round to the bridge's side (0.6 .. 2.6 half turns).
  const a0 = Math.atan2(2.15, 2.65),
    a1 = Math.atan2(approach.x, approach.z);
  let sweep = mod(a1 - a0, TAU);
  if (sweep < 0.6 * Math.PI) sweep += TAU;
  const R = r * 3.05,
    H = r * 1.6;
  for (let i = 0; i <= 6; i++) {
    const a = a0 + (sweep * i) / 6,
      // Closing in during the last third so the descent to the bridge is gentle.
      k = i < 4 ? 1 : 1 - (i - 3) * 0.12;
    keys.push(key((11 * i) / 6, v(Math.sin(a) * R * k, H * k, Math.cos(a) * R * k), centre, 'orbit'));
  }
  // 2. Zoom down to the bridge.
  keys.push(key(13.6, approach, bridge, 'bridge'));
  keys.push(key(16, v(bridge.x + side.x * 7, bridge.y + 3.2, bridge.z + side.z * 7), bridge, 'bridge'));
  // 3. Trip between two pavilions along the deck at walking eye height (over the next span).
  const from = hasBridge && g.segments >= 2 ? 1.1 : 0.1;
  if (hasBridge) {
    const roof = g.point(from - 0.05, 0, 7.5),
      ahead = g.point(from + 0.15, 0, 2.5);
    keys.push(key(17.4, roof, ahead, 'trip'));
    for (let k = 0; k <= 8; k++) {
      const p = from + k * 0.1;
      keys.push(key(18.6 + k * 0.875, g.point(p, 0, 3.3), g.point(p + 0.12, 0, 2.6), 'trip'));
    }
  } else {
    keys.push(key(18.6, v(r * 0.9, 9, r * 0.9), centre, 'trip'));
    keys.push(key(25.6, v(-r * 0.9, 9, r * 0.9), centre, 'trip'));
  }
  // 4. Over the central island, then past the balloon station's sky island.
  const last = keys.at(-1).p;
  keys.push(key(27.8, v(last[0] * 0.4, 13, last[2] * 0.4), v(0, 3.5, 0), 'centre'));
  const sky = g.station;
  let towards = v(0, 0, -1);
  if (sky?.island) {
    const ix = sky.island.x,
      iz = sky.island.z,
      d = Math.hypot(ix, iz) || 1,
      deck = Number.isFinite(sky.deck) ? sky.deck : 23;
    towards = v(ix / d, 0, iz / d);
    // Beside the island, off its flank, a little below the deck, looking up at it.
    keys.push(
      key(
        30.2,
        v(ix * 0.55 - towards.z * 14, deck - 3, iz * 0.55 + towards.x * 14),
        v(ix, deck + 1, iz),
        'centre'
      )
    );
  } else keys.push(key(30.2, v(-r * 0.5, 16, r * 0.3), v(0, 3, 0), 'centre'));
  // 5. Near the horizon: low over the cloud sea outside the ring, looking across the garden to the far sky.
  const out = v(-towards.x, 0, -towards.z),
    low = floor + 1.6;
  for (let k = 0; k < 3; k++) {
    const a = Math.atan2(out.x, out.z) + (k - 1) * 0.22,
      dx = Math.sin(a),
      dz = Math.cos(a),
      dist = r + 26 - k * 4;
    keys.push(
      key(32.8 + k * 2.6, v(dx * dist, low + k * 0.8, dz * dist), v(-dx * 260, low + 9, -dz * 260), 'horizon')
    );
  }
  keys.at(-1).t = BENCH.duration;
  return { keys, duration: BENCH.duration, floor };
}

// Non-uniform Catmull-Rom (cubic Hermite) through the keyframes; writes into `position` and `look`.
export function benchPose(route, t, position, look) {
  const keys = route.keys,
    n = keys.length,
    time = Math.max(0, Math.min(route.duration, t));
  let i = 0;
  while (i < n - 2 && time > keys[i + 1].t) i++;
  const a = keys[i],
    b = keys[i + 1],
    h = Math.max(1e-6, b.t - a.t),
    s = Math.max(0, Math.min(1, (time - a.t) / h)),
    s2 = s * s,
    s3 = s2 * s,
    h00 = 2 * s3 - 3 * s2 + 1,
    h10 = s3 - 2 * s2 + s,
    h01 = -2 * s3 + 3 * s2,
    h11 = s3 - s2,
    prev = keys[Math.max(0, i - 1)],
    next = keys[Math.min(n - 1, i + 2)];
  for (const [out, f] of [
    [position, 'p'],
    [look, 'l']
  ]) {
    for (let c = 0; c < 3; c++) {
      const axis = c === 0 ? 'x' : c === 1 ? 'y' : 'z',
        m0 = (b[f][c] - prev[f][c]) / Math.max(1e-6, b.t - prev.t),
        m1 = (next[f][c] - a[f][c]) / Math.max(1e-6, next.t - a.t);
      out[axis] = h00 * a[f][c] + h10 * h * m0 + h01 * b[f][c] + h11 * h * m1;
    }
  }
  // Never dip into the cloud sea.
  if (position.y < route.floor + 0.6) position.y = route.floor + 0.6;
  return position;
}

// ---------- Statistics ----------
// Linear-interpolated percentile (q in 0..1) of an ascending array.
export function percentile(sorted, q) {
  const n = sorted.length;
  if (!n) return 0;
  const x = Math.max(0, Math.min(1, q)) * (n - 1),
    lo = Math.floor(x),
    hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
}
// "1% low": the frame rate of the slowest `share` of frames (their mean frame time), at least one frame.
export function lowFps(sorted, share) {
  const n = sorted.length;
  if (!n) return 0;
  const k = Math.max(1, Math.round(n * share));
  let sum = 0;
  for (let i = n - k; i < n; i++) sum += sorted[i];
  return sum > 0 ? (1000 * k) / sum : 0;
}
const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const maxOf = a => a.reduce((m, x) => (x > m ? x : m), 0);
// Score = 10 x (0.7 x average FPS + 0.3 x 1% low FPS) x sqrt(frame pixels / 1920x1080).
// Rendering more pixels earns proportionally to the square root (the cost is not linear in pixels).
export function benchScore({ avgFps = 0, low1Fps = 0, pixels = BENCH.baselinePixels }) {
  const scale = Math.sqrt(Math.max(1, pixels) / BENCH.baselinePixels);
  return Math.round(10 * (0.7 * avgFps + 0.3 * low1Fps) * scale);
}
export const SCORE_FORMULA = '10 × (0.7 × avg FPS + 0.3 × 1% low FPS) × √(pixels / 1920×1080)';

// Snap the shortest steady frame interval (10th percentile of the warm-up) to a common display rate.
export function estimateRefresh(intervals) {
  const sorted = Array.from(intervals)
    .filter(x => x > 1 && x < 200)
    .sort((a, b) => a - b);
  if (sorted.length < 10) return null;
  const hz = 1000 / percentile(sorted, 0.1);
  return BENCH.rates.reduce((best, r) => (Math.abs(r - hz) < Math.abs(best - hz) ? r : best), BENCH.rates[0]);
}

// Summary of the measured frames: arrays (or typed arrays) of frame ms, CPU ms, draw calls, triangles, GPU ms.
export function summarizeRun({
  frame = [],
  cpu = [],
  calls = [],
  tris = [],
  gpu = [],
  pixels,
  refresh = null
}) {
  const sorted = Float64Array.from(frame).sort(),
    total = sorted.reduce((s, x) => s + x, 0),
    cpuSorted = Float64Array.from(cpu).sort(),
    gpuSorted = Float64Array.from(gpu).sort(),
    avgFps = total > 0 ? (1000 * sorted.length) / total : 0,
    low1Fps = lowFps(sorted, 0.01),
    low01Fps = lowFps(sorted, 0.001);
  return {
    frames: sorted.length,
    seconds: total / 1000,
    avgFps,
    low1Fps,
    low01Fps,
    frameMs: {
      median: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99)
    },
    cpuMs: { avg: mean(cpu), p95: percentile(cpuSorted, 0.95), p99: percentile(cpuSorted, 0.99) },
    gpuMs: gpu.length ? { avg: mean(gpu), p95: percentile(gpuSorted, 0.95), p99: percentile(gpuSorted, 0.99), samples: gpu.length } : null,
    calls: { avg: mean(calls), max: maxOf(calls) },
    triangles: { avg: mean(tris), max: maxOf(tris) },
    refresh,
    pixels,
    score: benchScore({ avgFps, low1Fps, pixels })
  };
}

// ---------- Device specs ----------
const safe = (f, fallback = null) => {
  try {
    const value = f();
    return value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
};
// Browser and OS from userAgentData when present (Chromium), else a plain parse of the UA string.
export function describeBrowser(nav = {}, high = null) {
  const ua = String(nav.userAgent || '');
  let browser = null,
    os = null;
  const brands = safe(() => nav.userAgentData?.brands, null);
  if (Array.isArray(brands) && brands.length) {
    const named = brands.filter(b => !/not.?a.?brand|chromium/i.test(b.brand));
    const pick = named[0] || brands.find(b => /chromium/i.test(b.brand)) || brands[0];
    const full = high?.fullVersionList?.find(b => b.brand === pick.brand);
    browser = `${pick.brand} ${full?.version || pick.version}`;
    os = safe(() => nav.userAgentData.platform, null);
    if (os === 'Windows' && high?.platformVersion)
      os = parseInt(high.platformVersion, 10) >= 13 ? 'Windows 11' : 'Windows 10';
    else if (os && high?.platformVersion) os += ' ' + high.platformVersion;
    if (high?.model) os = (os ? os + ' · ' : '') + high.model;
  }
  if(!browser){
    const ios=ua.match(/(CriOS|FxiOS|EdgiOS|OPiOS)\/([\d.]+)/);
    if(ios)browser=({CriOS:'Chrome',FxiOS:'Firefox',EdgiOS:'Edge',OPiOS:'Opera'})[ios[1]]+' iOS '+ios[2];
  }
  if (!browser) {
    const m =
      ua.match(/(Edg|OPR|YaBrowser|Firefox|SamsungBrowser)\/([\d.]+)/) ||
      ua.match(/(Chrome)\/([\d.]+)/) ||
      ua.match(/Version\/([\d.]+).*(Safari)/);
    if (m)
      browser = m[2] && /Safari/.test(m[2]) ? `Safari ${m[1]}` : `${m[1].replace('Edg', 'Edge')} ${m[2]}`;
  }
  if (!os) {
    const m =
      ua.match(/Windows NT [\d.]+/) ||
      ua.match(/Android [\d.]+/) ||
      ua.match(/(iPhone|iPad); CPU [^;)]*OS [\d_]+/) ||
      ua.match(/Mac OS X [\d_]+/) ||
      ua.match(/Linux|CrOS/);
    os = m ? m[0].replace(/_/g, '.') : null;
  }
  return { browser, os, ua };
}
// Every field is optional: a missing API gives null, never an exception.
export function collectSpecs({
  navigator: nav = {},
  screen: scr = null,
  devicePixelRatio: dpr = 1,
  gl = null,
  canvas = null,
  high = null,
  settings = {},
  build = null,
  projects = null,
  refresh = null,
  firstFrameMs = null
} = {}) {
  const debug = gl ? safe(() => gl.getExtension('WEBGL_debug_renderer_info')) : null;
  const param = p => (gl && p !== undefined && p !== null ? safe(() => gl.getParameter(p)) : null);
  const webgl2 =
    gl && typeof WebGL2RenderingContext !== 'undefined'
      ? safe(() => gl instanceof WebGL2RenderingContext, false)
      : false;
  const { browser, os } = describeBrowser(nav, high);
  return {
    gpu: (debug ? param(debug.UNMASKED_RENDERER_WEBGL) : null) || param(gl?.RENDERER),
    vendor: (debug ? param(debug.UNMASKED_VENDOR_WEBGL) : null) || param(gl?.VENDOR),
    webgl: gl ? param(gl.VERSION) || (webgl2 ? 'WebGL 2.0' : 'WebGL') : null,
    maxTexture: param(gl?.MAX_TEXTURE_SIZE),
    gpuTimer: gl ? !!safe(() => gl.getExtension('EXT_disjoint_timer_query_webgl2')) : false,
    cores: Number.isFinite(nav.hardwareConcurrency) ? nav.hardwareConcurrency : null,
    memory: Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : null,
    screen: scr && scr.width ? `${scr.width}×${scr.height}` : null,
    canvas: canvas ? `${canvas.width}×${canvas.height}` : null,
    dpr: Number.isFinite(dpr) ? dpr : null,
    browser,
    os,
    refresh,
    settings,
    build,
    projects,
    firstFrameMs
  };
}

// ---------- Recording ----------
export function createRecorder(capacity = BENCH.capacity) {
  const frame = new Float32Array(capacity),
    cpu = new Float32Array(capacity),
    calls = new Float32Array(capacity),
    tris = new Float32Array(capacity),
    warm = new Float32Array(1024);
  let count = 0,
    warmCount = 0;
  return {
    warm(ms) {
      if (warmCount < warm.length) warm[warmCount++] = ms;
    },
    record(frameMs, cpuMs, drawCalls, triangles) {
      if (count >= capacity) return;
      frame[count] = frameMs;
      cpu[count] = cpuMs;
      calls[count] = drawCalls;
      tris[count] = triangles;
      count++;
    },
    get count() {
      return count;
    },
    data() {
      return {
        frame: frame.subarray(0, count),
        cpu: cpu.subarray(0, count),
        calls: calls.subarray(0, count),
        tris: tris.subarray(0, count),
        warm: warm.subarray(0, warmCount)
      };
    }
  };
}
// GPU time per frame from EXT_disjoint_timer_query_webgl2 with a small reused pool of queries. It stands in for
// renderer.gardenFrameProbe while a run lasts (garden.mjs brackets the render with begin()/end()).
export function createGpuTimer(gl, capacity = BENCH.capacity) {
  let ext = gl ? safe(() => gl.getExtension('EXT_disjoint_timer_query_webgl2')) : null;
  const eligible = new WeakSet();
  const free = [],
    pending = [],
    samples = new Float32Array(capacity);
  let active = null,
    count = 0,
    disjoint = 0;
  if (ext) for (let i = 0; i < BENCH.gpuQueries; i++) {
    const q = gl.createQuery();
    if (q) free.push(q);
  }
  function poll() {
    if (!ext) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      disjoint++;
      while (pending.length) free.push(pending.shift());
      return;
    }
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift(),
        ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      free.push(q);
      if (eligible.has(q) && count < capacity && Number.isFinite(ns) && ns > 0) samples[count++] = ns / 1e6;
    }
  }
  const timer = {
    recording: false,
    get supported() {
      return !!ext;
    },
    begin() {
      if (!ext || active || gl.isContextLost()) return;
      poll();
      const q = free.pop();
      if (!q) return;
      if (timer.recording) eligible.add(q);
      else eligible.delete(q);
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      active = q;
    },
    end() {
      if (!active) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push(active);
      active = null;
    },
    poll,
    lost() {
      ext = null;
      active = null;
      pending.length = free.length = 0;
    },
    restored() {},
    samples: () => samples.subarray(0, count),
    snapshot: () => ({
      gpuSupported: !!ext,
      gpuMs: Array.from(samples.subarray(Math.max(0, count - 180), count)),
      gpuDisjointEvents: disjoint
    }),
    dispose() {
      if (gl && !gl.isContextLost()) {
        if (active && ext) gl.endQuery(ext.TIME_ELAPSED_EXT);
        for (const q of [...free, ...pending, active]) if (q) gl.deleteQuery(q);
      }
      active = null;
      free.length = pending.length = 0;
    }
  };
  return timer;
}

// ---------- History (this browser only) ----------
export function loadHistory(storage) {
  try {
    const list = JSON.parse(storage?.getItem(BENCH.historyKey) || '[]');
    return Array.isArray(list) ? list.filter(r => r && Number.isFinite(r.score)) : [];
  } catch {
    return [];
  }
}
export function saveHistory(storage, entry) {
  const list = [entry, ...loadHistory(storage)].slice(0, BENCH.historySize);
  try {
    storage?.setItem(BENCH.historyKey, JSON.stringify(list));
  } catch {}
  return list;
}

// ---------- Strings ----------
const STRINGS = {
  ru: {
    title: 'Тест производительности',
    heading: 'Производительность',
    intro:
      'Камера ~40 секунд летит по одному и тому же маршруту: облёт, мост, поездка между павильонами, центральный остров и станция шаров, вид у горизонта. Первые 4 с — разогрев. Интерфейс скрыт, управление заблокировано.',
    summer: 'Лето, закат',
    winter: 'Зима, ночь — тяжелее',
    start: 'Начать',
    stop: 'Остановить',
    warmup: 'Разогрев',
    orbit: 'Облёт',
    bridge: 'Мост',
    trip: 'Между павильонами',
    centre: 'Центр и станция шаров',
    horizon: 'У горизонта',
    score: 'баллов',
    formula: 'Баллы = 10 × (0,7 × средний FPS + 0,3 × 1% low) × √(пикселей в кадре / 1920×1080)',
    // Owner, 2026-10-31: with Economy (a 0.75 frame) a smoother run scored lower; the size of the frame counts too.
    formulaNote:
      'Меньший кадр (например, в «Экономии») даёт больше FPS, но меньше баллов: сравнивайте при одном размере кадра.',
    avgFps: 'Средний FPS',
    low1: '1% low',
    low01: '0,1% low',
    median: 'Кадр, медиана',
    p95: 'Кадр, p95',
    p99: 'Кадр, p99',
    cpu: 'CPU на кадр',
    gpu: 'GPU на кадр',
    // The device list says whether the GPU timer exists; it read «GPU на кадр» like the frame time above it.
    gpuTimer: 'Таймер GPU',
    na: 'недоступно',
    draws: 'Вызовы отрисовки',
    tris: 'Треугольники',
    heap: 'JS-память',
    load: 'До первого кадра',
    frames: 'Кадров',
    avg: 'сред.',
    max: 'макс.',
    specs: 'Устройство',
    gpuName: 'Видеокарта',
    vendor: 'Производитель',
    webgl: 'WebGL',
    maxTex: 'Макс. текстура',
    cores: 'Потоки CPU',
    memory: 'Память устройства',
    screen: 'Экран',
    canvas: 'Кадр (canvas)',
    browser: 'Браузер',
    os: 'Система',
    refresh: 'Частота экрана (оценка)',
    quality: 'Качество',
    build: 'Сборка',
    projects: 'Проектов',
    sceneName: 'Сцена',
    economy: 'экономия',
    full: 'полное',
    low: 'низкое',
    medium: 'среднее',
    high: 'высокое',
    ultra: 'ультра',
    reduced: 'меньше движения',
    bloom: 'свечение',
    copy: 'Скопировать результат',
    copied: 'Скопировано',
    repeat: 'Повторить',
    close: 'Закрыть',
    history: 'Прошлые запуски',
    stopped: 'Тест остановлен — результат не засчитан.',
    hidden: 'Вкладка была скрыта — тест прерван.',
    resized: 'Размер окна менялся во время теста — сравнивать осторожно.',
    privacy: 'Результат хранится в браузере. Отправка возможна только вручную.',
    vsync: 'FPS не бывает выше частоты экрана (vsync) — сравнивайте и время кадра CPU/GPU.',
    best: 'лучший',
    graph: 'Время кадра, мс',
    gb: 'ГБ',
    mb: 'МБ',
    s: 'с',
    ms: 'мс',
    hz: 'Гц'
  },
  en: {
    title: 'Benchmark',
    heading: 'Performance',
    intro:
      'For about 40 seconds the camera flies one fixed route: an orbit, a bridge, a trip between pavilions, the central island and the balloon station, a view near the horizon. The first 4 s warm up. The UI is hidden and input is locked.',
    summer: 'Summer sunset',
    winter: 'Winter night — heavier',
    start: 'Start',
    stop: 'Stop',
    warmup: 'Warm-up',
    orbit: 'Orbit',
    bridge: 'Bridge',
    trip: 'Between pavilions',
    centre: 'Centre and balloon station',
    horizon: 'Near the horizon',
    score: 'points',
    formula: 'Score = 10 × (0.7 × average FPS + 0.3 × 1% low) × √(frame pixels / 1920×1080)',
    formulaNote:
      'A smaller frame (Economy, say) gives more FPS but a lower score: compare runs at the same frame size.',
    avgFps: 'Average FPS',
    low1: '1% low',
    low01: '0.1% low',
    median: 'Frame, median',
    p95: 'Frame, p95',
    p99: 'Frame, p99',
    cpu: 'CPU per frame',
    gpu: 'GPU per frame',
    gpuTimer: 'GPU timer',
    na: 'unavailable',
    draws: 'Draw calls',
    tris: 'Triangles',
    heap: 'JS heap',
    load: 'To first frame',
    frames: 'Frames',
    avg: 'avg',
    max: 'max',
    specs: 'Device',
    gpuName: 'GPU',
    vendor: 'Vendor',
    webgl: 'WebGL',
    maxTex: 'Max texture',
    cores: 'CPU threads',
    memory: 'Device memory',
    screen: 'Screen',
    canvas: 'Frame (canvas)',
    browser: 'Browser',
    os: 'OS',
    refresh: 'Refresh rate (estimate)',
    quality: 'Quality',
    build: 'Build',
    projects: 'Projects',
    sceneName: 'Scene',
    economy: 'economy',
    full: 'full',
    low: 'low',
    medium: 'medium',
    high: 'high',
    ultra: 'ultra',
    reduced: 'reduced motion',
    bloom: 'glow',
    copy: 'Copy result',
    copied: 'Copied',
    repeat: 'Run again',
    close: 'Close',
    history: 'Previous runs',
    stopped: 'Benchmark stopped — no result recorded.',
    hidden: 'The tab was hidden — benchmark aborted.',
    resized: 'The window was resized during the run — compare with care.',
    privacy: 'Results stay here unless you choose to share them.',
    vsync: 'FPS cannot exceed the display refresh rate (vsync) — compare CPU/GPU frame times too.',
    best: 'best',
    graph: 'Frame time, ms',
    gb: 'GB',
    mb: 'MB',
    s: 's',
    ms: 'ms',
    hz: 'Hz'
  }
};
export function benchStrings(locale = 'ru', labels = {}) {
  const base = STRINGS[locale === 'ru' ? 'ru' : 'en'];
  const out = { ...base };
  // Server labels (benchTitle, ...) win when present.
  for (const k of Object.keys(base)) {
    const label = labels?.['bench' + k[0].toUpperCase() + k.slice(1)];
    if (typeof label === 'string' && label) out[k] = label;
  }
  return out;
}

// ---------- Plain-text summary (for messengers) ----------
const fmt = (locale, x, digits = 1) =>
  Number.isFinite(x)
    ? x.toLocaleString(locale === 'ru' ? 'ru-RU' : 'en-US', {
        maximumFractionDigits: digits,
        minimumFractionDigits: 0
      })
    : '—';
function settingsText(s, S) {
  const set = s.settings || {};
  return [
    (set.graphics && S[set.graphics]) || (set.economy ? S.economy : S.full),
    `${S.bloom} ${set.bloom ? '✓' : '✗'}`,
    set.reduced ? S.reduced : null,
    Number.isFinite(set.pixelRatio) ? `×${set.pixelRatio.toFixed(2)}` : null
  ]
    .filter(Boolean)
    .join(', ');
}
export function formatSummary(result, S, locale = 'ru') {
  const r = result.stats,
    s = result.specs,
    f = (x, d) => fmt(locale, x, d),
    lines = [
      `${S.title} — ${S[result.scene] || result.scene}`,
      `${f(r.score, 0)} ${S.score}`,
      `${S.avgFps}: ${f(r.avgFps)} · ${S.low1}: ${f(r.low1Fps)} · ${S.low01}: ${f(r.low01Fps)}`,
      `${S.median}/p95/p99: ${f(r.frameMs.median, 2)} / ${f(r.frameMs.p95, 2)} / ${f(r.frameMs.p99, 2)} ${S.ms}`,
      `${S.cpu}: ${f(r.cpuMs.avg, 2)} ${S.ms} (p95 ${f(r.cpuMs.p95, 2)})`,
      `${S.gpu}: ${r.gpuMs ? `${f(r.gpuMs.avg, 2)} ${S.ms} (p95 ${f(r.gpuMs.p95, 2)})` : S.na}`,
      `${S.draws}: ${f(r.calls.avg, 0)} ${S.avg} / ${f(r.calls.max, 0)} ${S.max} · ${S.tris}: ${f(r.triangles.avg / 1000, 0)}K / ${f(r.triangles.max / 1000, 0)}K`,
      result.heapMb ? `${S.heap}: ${f(result.heapMb, 0)} ${S.mb}` : null,
      s.firstFrameMs ? `${S.load}: ${f(s.firstFrameMs / 1000, 2)} ${S.s}` : null,
      `${S.gpuName}: ${s.gpu || '—'}`,
      `${S.cores}: ${s.cores ?? '—'} · ${S.memory}: ${s.memory ? s.memory + ' ' + S.gb : '—'}`,
      `${S.screen}: ${s.screen || '—'} · ${S.canvas}: ${s.canvas || '—'} · DPR ${s.dpr ?? '—'} · ${S.refresh}: ${s.refresh ? s.refresh + ' ' + S.hz : '—'}`,
      `${S.browser}: ${s.browser || '—'} · ${S.os}: ${s.os || '—'}`,
      `${S.quality}: ${settingsText(s, S)} · ${s.webgl || '—'}`,
      `${S.build}: ${s.build || '—'} · ${S.projects}: ${s.projects ?? '—'} · ${new Date(result.at).toISOString().slice(0, 16).replace('T', ' ')}`,
      result.resized ? S.resized : null
    ];
  return lines.filter(Boolean).join('\n');
}

// ---------- UI and run ----------
const STYLE = `
  #bench-card #bench-series-text {margin-top:12px;min-width:0}
#bench-card #bench-series-text[hidden] {display:none}
#bench-card #bench-series-source {display:block;width:100%;box-sizing:border-box;min-width:0;max-width:100%;height:clamp(112px,25vh,245px);padding:10px;border:1px solid #cfd8ff52;border-radius:12px;background:#151125b8;color:#f6f0ff;font:16px/1.35 ui-monospace,monospace;user-select:text;-webkit-user-select:text;-webkit-touch-callout:default;touch-action:auto;resize:vertical;overflow:auto}
#bench-card #bench-series-source:focus-visible {outline:2px solid #c2ffdf;outline-offset:2px}
#bench-card .series-box {
    background:#16132670;
    border:1px solid #d9dcff38;
    padding:12px 14px;
    margin:.75rem 0;
    border-radius:16px;
    font-variant-numeric:tabular-nums;
  }
  #bench-card .series-box summary { margin:0; color:#ecf5ff; font-size:14px; font-weight:700 }
  #bench-card .series-options { display:flex; flex-wrap:wrap; gap:8px 14px; margin:12px 0 8px }
  #bench-card .series-options label { flex:1 1 145px; min-width:0; font-size:12px; color:#e1e3ff }
  #bench-card .series-options select {
    width:100%; margin-top:4px; border-radius:12px; padding:8px; font:500 16px/1.2 system-ui,sans-serif;
    color:#fff; border:1px solid #d7e6ff61; background:#282741; min-height:42px; color-scheme:dark
  }
  #bench-card .series-options select:focus-visible { outline:2px solid #c2ffdf; outline-offset:2px }
  #bench-card .series-box .bench-button { white-space:normal; line-height:1.2; min-height:42px; padding:9px 13px; max-width:100% }
  #bench-card .series-stats { width:100%; border-spacing:0; text-align:right; margin-top:10px; font-size:13px }
  #bench-card .series-stats :is(td,th) { padding:6px 0; border-bottom:1px solid #cfd8ff26; white-space:nowrap }
  #bench-card .series-stats :is(td,th):first-child {text-align:left}
  #bench-card .series-stats th {font-weight:500; color:#c4d3ef }
  #bench-card .series-stats td:nth-child(2) {color:#b0f5e0; font-weight:700}
  #bench-card .series-box .bench-note { color:#d7d8ea; line-height:1.4; margin:8px 0; font-size:12px }
  #bench-card .series-list { overflow:auto }
  @media(max-width:400px) {
    #bench-card .series-box { padding:10px }
    #bench-card .series-stats {font-size:12px}
  }

  #garden-app.is-benchmark>:not(#garden-scene),body.bench-running>:not(#garden-app,#bench-shield,#bench-card,script,style) {
    visibility:hidden!important
  }
  #bench-shield {
    position:fixed;
    inset:0;
    z-index:90;
    touch-action:none;
    cursor:wait;
    background:transparent
  }
  #bench-shield .bench-pill {
    position:absolute;
    top:max(12px,env(safe-area-inset-top));
    left:50%;
    translate:-50% 0;
    display:flex;
    align-items:center;
    gap:12px;
    padding:6px 6px 6px 16px;
    border-radius:999px;
    cursor:default;
    max-width:calc(100vw - 32px);
    box-sizing:border-box;
    background:linear-gradient(180deg,var(--glass-solid-top,rgba(56,45,82,.93)),var(--glass-solid-bottom,rgba(27,21,43,.95)));
    border:1px solid var(--glass-edge,rgba(238,228,255,.19));
    box-shadow:var(--glass-highlight,inset 0 1px 0 rgba(255,255,255,.16)),0 10px 28px rgba(10,5,30,.3);
    color:#f6f0ff;
    font:500 13px/1.3 system-ui,sans-serif
  }
  #bench-shield .bench-status {
    white-space:nowrap;
    overflow:hidden;
    text-overflow:ellipsis;
    font-variant-numeric:tabular-nums
  }
  #bench-shield .bench-bar {
    position:absolute;
    left:18px;
    right:18px;
    bottom:-1px;
    height:2px;
    border-radius:2px;
    background:rgba(255,255,255,.12);
    overflow:hidden
  }
  #bench-shield .bench-bar i {
    display:block;
    height:100%;
    transform:scaleX(0);
    transform-origin:left;
    will-change:transform;
    background:linear-gradient(90deg,#b79bff,#7ad0ff)
  }
  .bench-button {
    min-height:38px;
    padding:0 16px;
    border-radius:999px;
    border:1px solid rgba(238,228,255,.28);
    cursor:pointer;
    background:linear-gradient(180deg,rgba(86,70,124,.5),rgba(38,30,62,.62));
    color:#f6f0ff;
    font:600 13px/1 system-ui,sans-serif;
    white-space:nowrap
  }
  .bench-button:hover {
    border-color:rgba(228,212,255,.6)
  }
  .bench-button:focus-visible {
    outline:2px solid #f4ecff;
    outline-offset:2px
  }
  .bench-button.is-primary {
    background:linear-gradient(135deg,#fefcff,#ede3ff 50%,#cfbaff);
    color:#22163a;
    border-color:rgba(255,255,255,.78)
  }
  #bench-card {
    position:fixed;
    z-index:91;
    top:50%;
    left:50%;
    translate:-50% -50%;
    width:min(780px,calc(100vw - 32px));
    max-height:calc(100vh - 32px);
    max-height:calc(100dvh - 32px);
    overflow:auto;
    box-sizing:border-box;
    padding:20px 22px 18px;
    border-radius:26px;
    color:#f6f0ff;
    font:14px/1.45 system-ui,sans-serif;
    overscroll-behavior:contain;
    background:linear-gradient(180deg,var(--glass-solid-top,rgba(56,45,82,.93)),var(--glass-solid-bottom,rgba(27,21,43,.95)));
    border:1px solid var(--glass-edge,rgba(238,228,255,.19));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 24px 60px rgba(10,5,30,.5)
  }
  #bench-card h2 {
    margin:0;
    font-size:18px;
    font-weight:650;
    flex:1
  }
  #bench-card .bench-head {
    display:flex;
    align-items:center;
    gap:12px;
    margin:-20px -22px 10px;
    padding:16px 22px 8px;
    position:sticky;
    top:-20px;
    z-index:1;
    background:var(--glass-solid-top,rgba(56,45,82,.97))
  }
  #bench-card .bench-x {
    width:38px;
    height:38px;
    padding:0;
    border-radius:50%;
    font-size:20px
  }
  #bench-card p {
    margin:6px 0;
    color:#d9cff0
  }
  #bench-card .bench-note {
    font-size:12px;
    color:#bfb3da
  }
  #bench-card .bench-alert {
    color:#ffd59a
  }
  #bench-card .bench-scenes {
    display:flex;
    gap:6px;
    padding:4px;
    margin:12px 0;
    border-radius:999px;
    background:rgba(12,8,24,.45);
    border:1px solid rgba(238,228,255,.12)
  }
  #bench-card .bench-scenes button {
    flex:1;
    min-height:38px;
    border:0;
    border-radius:999px;
    background:transparent;
    color:#e6dcff;
    font:600 13px/1.2 system-ui,sans-serif;
    cursor:pointer
  }
  #bench-card .bench-scenes button[aria-pressed=true] {
    background:linear-gradient(180deg,rgba(150,120,230,.55),rgba(90,66,170,.6));
    color:#fff;
    box-shadow:inset 0 1px 0 rgba(255,255,255,.25)
  }
  #bench-card .bench-score {
    display:flex;
    align-items:baseline;
    gap:10px;
    margin:2px 0 4px
  }
  #bench-card .bench-score b {
    font-size:54px;
    line-height:1;
    font-weight:700;
    letter-spacing:-.02em;
    background:linear-gradient(135deg,#fff,#cdb8ff);
    -webkit-background-clip:text;
    background-clip:text;
    color:transparent
  }
  #bench-card .bench-score span {
    color:#cfc2ec
  }
  #bench-card .bench-grid {
    display:grid;
    grid-template-columns:repeat(4,1fr);
    gap:6px;
    margin:10px 0
  }
  #bench-card .bench-grid div {
    padding:7px 10px;
    border-radius:14px;
    background:rgba(255,255,255,.05);
    border:1px solid rgba(238,228,255,.1);
    min-width:0
  }
  #bench-card .bench-grid small {
    display:block;
    font-size:11px;
    color:#bfb3da;
    white-space:nowrap;
    overflow:hidden;
    text-overflow:ellipsis
  }
  #bench-card .bench-grid strong {
    font-size:15px;
    font-weight:650;
    font-variant-numeric:tabular-nums
  }
  #bench-card canvas {
    display:block;
    width:100%;
    height:96px;
    border-radius:14px;
    background:rgba(12,8,24,.45);
    border:1px solid rgba(238,228,255,.1)
  }
  #bench-card details {
    margin-top:10px
  }
  #bench-card summary {
    cursor:pointer;
    font-weight:600
  }
  #bench-card dl {
    display:grid;
    grid-template-columns:auto 1fr auto 1fr;
    gap:3px 12px;
    margin:8px 0 0;
    font-size:12.5px
  }
  #bench-card dt {
    color:#bfb3da
  }
  #bench-card dd {
    margin:0;
    word-break:break-word
  }
  #bench-card .bench-actions {
    display:flex;
    flex-wrap:wrap;
    gap:8px;
    margin-top:14px
  }
  #bench-card ol {
    margin:6px 0 0;
    padding-left:20px;
    font-size:12.5px;
    color:#d9cff0;
    font-variant-numeric:tabular-nums
  }
  #bench-card ol .is-best {
    color:#fff;
    font-weight:600
  }
  #bench-card { overflow-wrap:anywhere; }
  #bench-card .bench-opening {
    padding:12px 14px;
    margin:12px 0;
    background:rgba(14,12,36,.32);
    border:1px solid rgba(215,208,243,.18);
    border-radius:18px;
    font-variant-numeric:tabular-nums
  }
  #bench-card .bench-loads { display:flex; gap:10px; }
  #bench-card .bench-loads>div { flex:1; min-width:0 }
  #bench-card .bench-loads small { color:#d6cbef; font-size:12px; line-height:1.3; display:block }
  #bench-card .bench-loads strong { font-size:23px; color:#e2d7ff }
  #bench-card .bench-loads>div+div strong { color:#adf0cd }
  #bench-card table { width:100%; table-layout:fixed; font-size:12px; border-collapse:collapse; }
  #bench-card th,#bench-card td { vertical-align:top; text-align:right; padding:6px 1px; border-bottom:1px solid #f7f2ff1c; }
  #bench-card th { font-weight:550; color:#d6ceef; }
  #bench-card th:first-child { width:39%; text-align:left; padding-right:4px; }
  #bench-card .bench-button { white-space:normal; overflow-wrap:anywhere; max-width:100%; }
  #bench-card .bench-actions button { min-height:44px; }
  #bench-card .bench-actions [data-act=pair] { border-color:#b9a2fa; color:#f5f0ff; }
  #bench-card .bench-grid small { white-space:normal; line-height:1.27; }
  #bench-card .bench-results-actions { margin:8px 0; }
  #bench-card .bench-id { user-select:text; font-size:11px; color:#c9bfdf; }
  #bench-card th, #bench-card td, #bench-card dl { min-width:0; }
  #bench-card summary:focus-visible,#bench-card button:focus-visible { outline:2px solid #c2ffdf; outline-offset:2px; }
  @media (max-width:740px) {
    #bench-card {
      top:auto;
      bottom:max(8px,env(safe-area-inset-bottom));
      translate:-50% 0;
      width:calc(100vw - 16px);
      padding:16px 16px 14px;
      border-radius:24px;
      max-height:calc(100vh - 24px);
      max-height:calc(100dvh - 16px - max(8px,env(safe-area-inset-top)) - max(8px,env(safe-area-inset-bottom)))
    }
    #bench-card .bench-head {
      margin:-16px -16px 10px;
      padding:14px 16px 8px;
      top:-16px
    }
    #bench-card .bench-grid {
      grid-template-columns:repeat(2,1fr)
    }
    #bench-card dl {
      grid-template-columns:auto 1fr
    }
    #bench-card .bench-score b {
      font-size:44px
    }
  }
`;

const esc = s =>
  String(s ?? '—').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

// host (garden.mjs): { document, window, labels, locale, canvas, gl(), garden(), enter(scene, runner, probe),
// leave(), info(), settings(), projects(), build, firstFrameMs() }.

const qualityTitle = s => s[0].toUpperCase()+s.slice(1);
const seriesLabels={realme:'Realme 11 Pro+',iphone:'iPhone 16 Pro',poco:'Poco X6 Pro',other:null};
function sceneTiming(o,ru,fmt,point) {
  const p=o?.projects&&{...o.projects,...point};
  if(!p)return '';
  const t=(a,b)=>ru?a:b;
  const time=n=>Number.isFinite(n)?esc(fmt(n/1000,2))+t(' с',' s'):'—';
  const late=p.allLocalDrawnMs==null;
  const info=[p.failed?.length?t('ошибок ','failed ')+p.failed.length:'',
    p.pending?.length?t('загружается ','pending ')+p.pending.length:'',
    p.unseen?.length?t('вне кадра ','unseen ')+p.unseen.length:''].filter(Boolean).join(', ');
  return t('Первый проект','First project')+' '+time(p.firstProjectMs)+' · '+t('восемь доступны','eight selectable')+' '+time(p.eighthProjectMs)+
   '<br>'+t('Все в списке','Whole list')+' '+time(p.allProjectsMs)+' · '+
    (late?t('Последняя замеченная деталь','Last observed detail'):t('Все отслеживаемые детали','All tracked details'))+' '+time(p.lastLocalDrawMs)+
    (info?' ('+esc(info)+')':'');
}
function ordinarySeries871(report){
  return !!report && !report.sustained && report.status==='complete';
}
function finalSeries871(report){
  if(!ordinarySeries871(report)||report.comparable!==true||!report.again)return false;
  const p=report.again.projects;
  // An archived original catalogue may retain the count still pending at its cutoff.
  // The newer catalogue can never finish that original sample.
  return !p?.pending?.length || p.revision?.sealed===true;
}
function exportRow871(report,t){
  if(!ordinarySeries871(report))return '</div>';
  return '<button type="button" class="bench-button" data-act="suite-text" aria-controls="bench-series-text" aria-expanded="false">'+
    t('Показать JSON','Show JSON')+'</button></div>'+
    '<div id="bench-series-text" hidden>'+
    '<label for="bench-series-source">'+t('Серия в JSON','Series JSON')+'</label>'+
    '<p id="bench-series-hint" class="bench-note" role="status"></p>'+
    '<textarea id="bench-series-source" rows="6" readonly spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" translate="no" dir="ltr" aria-describedby="bench-series-hint"></textarea>'+
    '<div class="bench-actions"><button type="button" class="bench-button" data-act="suite-select">'+
    t('Выделить всё','Select all')+'</button><button type="button" class="bench-button" data-act="suite-hide">'+
    t('Скрыть JSON','Hide JSON')+'</button></div></div>';
}
function makeSeriesActions871(panel,host){
  let serial=0;
  const el=sel=>panel.querySelector(sel);
  const t=(r,e)=>host.ru?r:e;
  const live=()=>host.current()&&panel.isConnected;
  const focus=area=>{
    if(host.hidden())return;
    area.focus();
    try{area.select()}catch{}
    try{area.setSelectionRange(0,area.value.length)}catch{}
  };
  function hide(back){
    const box=el('#bench-series-text'),button=el('[data-act=suite-text]');
    if(!box||box.hidden)return;
    box.hidden=true;
    el('#bench-series-source').value='';
    button.setAttribute('aria-expanded','false');
    if(back)button.focus();
  }
  return function seriesAction(action) {
    if(!live())return;
    const token=++serial;
    if(action==='suite-hide'){hide(true);return}
    if(action==='suite-select'){
      const box=el('#bench-series-text');
      if(box&&!box.hidden)focus(el('#bench-series-source'));
      return;
    }
    const data=host.snapshot();
    if(!data)return;
    const regular=ordinarySeries871(data),box=el('#bench-series-text');
    function present(reason){
      // A share sheet can finish after the card closed or another export started.
      if(!live()||serial!==token)return;
      const fallback=el('#bench-feedback');
      if(!regular||!box){if(fallback)fallback.textContent=host.failed;return}
      const area=el('#bench-series-source');
      try{area.value=JSON.stringify(data,null,2)}catch{
        hide(false);
        if(fallback)fallback.textContent=t('Не удалось подготовить JSON.','Could not prepare JSON.');
        return;
      }
      const msg=reason==='fail'?t('Сохранить файл не удалось. ','Could not save the file. '):
        reason==='cancel'?t('Отправка отменена. ','Sharing canceled. '):'';
      const pending=data.again?.projects?.pending?.length&&!data.again.projects.revision?.sealed;
      box.hidden=false;
      el('[data-act=suite-text]').setAttribute('aria-expanded','true');
      el('#bench-series-hint').textContent=msg+
        t('Скопируйте выделенный текст через меню телефона или клавиатуру.','Copy the selected text using the device menu or keyboard.')+
        (pending?t(' Детали ещё загружаются. Снова нажмите «Показать JSON» для нового снимка.',' Details are loading. Choose Show JSON again for a new snapshot.'):'');
      focus(area);
    }
    if(action==='suite-text'){present();return}
    hide(false);
    host.offer(data,action==='suite-share',()=>present('fail'),regular?()=>present('cancel'):undefined);
  };
}
function seriesMarkup(ru, report, initial, fmt) {
  const t=(r,e)=>ru?r:e;
  const labelName=l=>seriesLabels[l] || t('Другое устройство','Other device');
  const sustained=report?.sustained;
  const heatValues=[['unspecified',t('Без отметки','No rating')],['cool',t('Почти не ощущается','Little or none')],['warm',t('Тёплый','Warm')],['hot',t('Горячий','Hot')],['stopped',t('Остановил из-за нагрева','Stopped due to heat')]];
  function heatMarkup(){
    if(!sustained)return '';
    const delta=report.endurance;
    const signed=v=>v>0?'+'+fmt(v):fmt(v);
    const title=t('Нагрев на ощупь · необязательно','How warm it felt · optional');
    return (delta?'<p class="bench-note">'+
      t('Первый → шестой круг','First → sixth lap')+'<br>FPS '+fmt(delta.initial.avgFps)+' → '+fmt(delta.last.avgFps)+' ('+signed(delta.fpsChangePct)+'%)<br>p95 '+
      fmt(delta.initial.frameMs.p95)+' → '+fmt(delta.last.frameMs.p95)+t(' мс',' ms')+' ('+signed(delta.p95ChangeMs)+t(' мс',' ms')+')</p>':'')+
      '<div class="series-options"><label>'+title+'<select id="bench-sustain-heat">'+
      heatValues.filter(([v])=>v!=='stopped'||report.status==='stopped').map(([v,x])=>'<option value="'+v+'"'+(report.heat===v?' selected':'')+'>'+x+'</option>').join('')+
      '</select></label></div><p class="bench-note">'+t('Это ваша оценка. Данных датчика температуры нет.','Your impression only. No temperature readings.')+'</p>';
  }
  function enduranceChoice(){
    return '<details class="series-box" id="bench-sustain"><summary>'+t('Длительный тест · 3 мин 28 с','Endurance test · 3 min 28 s')+
      '</summary><p class="bench-note">'+
      t('Только по вашему выбору. Один режим, зимняя ночь. После 4 с прогрева камера повторит один маршрут 6 раз по 34 с. Сравним первый и последний круг.',
        'Optional. One preset, winter night. After a 4 s warmup the camera repeats the same 34 s route six times. Compare the first and last lap.')+
      '</p><p class="bench-note"><b>'+t('Если телефон сильно нагреется, нажмите «Остановить».','If the phone gets hot, press Stop.')+'</b> '+
      t('Перед началом дайте ему остыть. Вкладка должна оставаться открытой. В начале и конце страница обновится. Результаты останутся у вас.',
      'Let it cool first. Keep this tab visible. This page reloads before and after the run. Results stay with you.')+
      '</p><div class="series-options"><label>'+t('Устройство для отчёта','Report label')+
      '<select id="bench-sustain-model"><option value="">'+t('Выберите…','Choose…')+'</option>'+
      deviceLabels.map(v=>'<option value="'+v+'"'+selected(v)+'>'+labelName(v)+'</option>').join('')+
      '</select></label><label>'+t('Режим','Preset')+'<select id="bench-sustain-quality"><option value="high">High</option><option value="ultra"'+(sustained==='ultra'?' selected':'')+'>Ultra</option></select></label></div>'+
      '<button type="button" class="bench-button is-primary" data-act="cruise">'+t('Начать длительный тест','Start endurance test')+'</button>'+
      '<p data-cruise-error role="status" class="bench-alert"></p></details>';
  }
  const buttons='<div class="bench-actions"><button type="button" class="bench-button is-primary" data-act="suite-json">'+
    t('Скачать серию JSON','Download series JSON')+'</button>'+
    (shareAvailable()?'<button type="button" class="bench-button" data-act="suite-share">'+t('Поделиться','Share')+'</button>':'')+exportRow871(report,t);
  let results='';
  if(report) {
    const rows=report.runs;
    const line=(tag,f,p,q)=>'<tr><td>'+esc(tag)+'</td><td>'+esc(fmt(f))+'</td><td>'+esc(fmt(p))+'</td><td>'+esc(fmt(q))+'</td></tr>';
    const table=(data)=>'<div class="series-list"><table class="series-stats"><thead><tr><th scope="col">'+
      t('Режим','Preset')+'</th><th scope="col">FPS</th><th scope="col">p95</th><th scope="col">p99</th></tr></thead><tbody>'+
      data.map(v=>line((v.round && report.rounds>1 ? v.round+' · ':'')+qualityTitle(v.quality),v.stats.avgFps,v.stats.frameMs.p95,v.stats.frameMs.p99)).join('')+'</tbody></table></div>';
    const clock=report.comparison;
    const seconds=o=>Number.isFinite(o?.readyMs) ? fmt(o.readyMs/1000,2)+t(' с',' s'):'—';
    const warn=report.interrupted ? t('Вкладка была в фоне или приостановлена. Серия не подходит для сравнения.','The tab was hidden or suspended. Exclude this series from comparisons.') :
      report.longGap ? t('Пауза от двух секунд. Повторите серию для сравнения.','Frame gap of at least two seconds. Repeat the series.') :
      !report.matched&&!clock.partial ? t('Условия входа различаются.','Entry settings differ.') :
      !report.consistent ? t('Размер экрана или параметры маршрута изменились.','Viewport or route settings changed.'):'';
    results='<section id="bench-suite-results" class="series-box" aria-label="'+t('Отчёт серии','Series results')+'"><strong>'+
      (sustained?t('Длительный тест','Endurance'):t('Серия','Series'))+' · '+esc(labelName(report.label))+' · '+(sustained?qualityTitle(sustained):rows.length+'/'+report.rounds*4)+'</strong>'+
      (report.status!=='complete'?'<p class="bench-alert">'+t('Серия остановлена. Сохранены завершённые прогоны.','Stopped. Completed runs retained.')+'</p>':'')+
      '<p class="bench-note">'+t('Первое открытие','First observed')+' '+seconds(clock.first)+' · '+t('после серии','after series')+' '+seconds(clock.again)+
      '. '+t('Кеш при первом входе неизвестен.','Initial cache state unknown.')+'</p>'+
      '<p class="'+(clock.partial?'bench-alert':'bench-note')+'">'+clockLabel871(clock,ru)+'</p>'+
      (warn?'<p class="bench-alert">'+warn+'</p>':'')+
      '<p class="bench-note"><b>'+t('Первый вход','First entry')+'</b><br>'+sceneTiming(report.opening,ru,fmt,clock.first)+'</p>'+
      (report.again?'<p class="bench-note"><b>'+t('Повтор','Reload')+'</b><br><span data-late-draw>'+sceneTiming(report.again,ru,fmt,clock.again)+'</span></p>':'')+
      '<p class="bench-note">'+t('Проекты считаются с момента доступности выбора. Деталь учитывается при первой отрисовке основной камерой.','Project times reflect selectability. Details count on their first main-camera draw.')+' '+t('При смене списка сохраняется снимок исходных проектов.','Replacing the list freezes the original project measurements.')+'</p>'+
      (!rows.length?'':report.summary?.length && report.rounds>1?
        '<p class="bench-note">'+t('Медианы прогонов','Run medians')+' · p95, p99 '+t('в мс','in ms')+'</p>'+table(report.summary)+
        '<details><summary>'+t('Все прогоны','All runs')+'</summary>'+table(rows)+'</details>':
        '<p class="bench-note">p95, p99 '+t('в миллисекундах','in milliseconds')+'</p>'+table(rows))+
        heatMarkup()+buttons+'</section>';
  }
  const selected=(name)=>name===report?.label?' selected':'';
  const expanded=initial&&!report;
  return results+'<details class="series-box"'+(expanded?' open':'')+'><summary>'+t('Серия из четырёх режимов','Four-preset series')+'</summary>'+
    '<p class="bench-note">Low → Medium → High → Ultra · '+t('Зима, ночь. Камера движется сама. На режим 4 с прогрева и 34 с замера.','Winter night. Automatic camera. Per preset 4 s warmup and 34 s measured.')+'</p>'+
    '<div class="series-options"><label>'+t('Устройство для отчёта','Report label')+'<select id="bench-suite-model"><option value="">'+t('Выберите…','Choose…')+'</option>'+
    deviceLabels.map(name=>'<option value="'+name+'"'+selected(name)+'>'+labelName(name)+'</option>').join('')+
    '</select></label><label>'+t('Повторы','Repetitions')+'<select id="bench-suite-reps">'+
    [1,2,3].map(n=>'<option value="'+n+'"'+(report?.rounds===n?' selected':'')+'>'+n+' × 4 '+t('режима','presets')+'</option>').join('')+
    '</select></label></div><p class="bench-note">'+
    t('От 3 минут. Перед каждым режимом и в конце страница обновится. Оставьте экран включённым, не сворачивайте вкладку и не поворачивайте телефон.',
    'Allow 3 minutes or more. Each preset and the final report reload this page. Keep the screen on, this tab visible and the phone steady.')+
    '</p><p class="bench-note">'+t('Маршрут использует один набор проектов из сборки. Вход до и после серии обычный. Ничего не отправляется автоматически.',
    'The route uses the same bundled project list. Entry before and after the series is normal. No automatic upload.')+'</p>'+
    '<button type="button" class="bench-button is-primary" data-act="suite">'+t('Начать серию','Start series')+'</button>'+
    '<p data-series-error role="status" class="bench-alert"></p></details>'+enduranceChoice();
}
// Same measured 4–38 s interval on every pass. A cut back to the
// first measured pose at the boundary leaves the benchmark path intact.
// Assign the complete frame crossing a lap boundary to the earlier lap.
function lapsFromCuts(frame,cuts){
  let begin=0;
  const laps=[];
  for(const end of cuts) {
    if(!Number.isInteger(end)||end<=begin||end>frame.length)return [];
    const ordered=frame.slice(begin,end);
    if(Array.isArray(ordered))ordered.sort((a,b)=>a-b);
    else ordered.sort();
    if(!(ordered[0]>0))return [];
    const ms=ordered.reduce((s,v)=>s+v,0);
    if(!Number.isFinite(ms)||ms<=0)return [];
    laps.push({frames:end-begin,ms,avgFps:(end-begin)*1000/ms,
      frameMs:{p95:percentile(ordered,.95),p99:percentile(ordered,.99)}});
    begin=end;
  }
  return begin===frame.length?laps:[];
}
function enduranceDelta(laps) {
  if(!Array.isArray(laps)||laps.length!==6)return null;
  for(const lap of laps) {
    if(!Number.isSafeInteger(lap?.frames)||lap.frames<=0||
      !Number.isFinite(lap.ms)||lap.ms<=0||!Number.isFinite(lap.avgFps)||lap.avgFps<=0||
      Math.abs(lap.avgFps-lap.frames*1000/lap.ms)>1e-5||
      !Number.isFinite(lap.frameMs?.p95)||lap.frameMs.p95<=0||
      !Number.isFinite(lap.frameMs.p99)||lap.frameMs.p99<lap.frameMs.p95)return null;
  }
  const initial=laps[0],last=laps[5];
  return {initial,last,fpsChangePct:100*(last.avgFps/initial.avgFps-1),p95ChangeMs:last.frameMs.p95-initial.frameMs.p95};
}
function seriesReport(s,again) {
  const pick=o=>o&&['graphics','autoQuality','ratio','width','height','season','time','lighting','projects'].map(k=>o.settings[k]);
  const comparison=entryComparison871(s.opening,again);
  const matched=comparison.compatible&&JSON.stringify(pick(s.opening))===JSON.stringify(pick(again));
  const med=a=>{const b=[...a].sort((a,b)=>a-b);return (b[(b.length-1)>>1]+b[b.length>>1])/2};
  const rows=s.runs;
  const summary=qualityOrder.flatMap(quality=>{
    const xs=rows.filter(r=>r.quality===quality);
    if(!xs.length)return [];
    return [{quality,n:xs.length,stats:{avgFps:med(xs.map(r=>r.stats.avgFps)),frameMs:{
      p95:med(xs.map(r=>r.stats.frameMs.p95)),p99:med(xs.map(r=>r.stats.frameMs.p99))}}}];
  });
  const consistent=rows.every(r=>!r.resized && r.stats.countMatches &&
    r.specs.projects===rows[0].specs.projects && r.route.radius===rows[0].route.radius &&
    r.route.segments===rows[0].route.segments && r.route.viewport===rows[0].route.viewport &&
    r.specs.settings.reduced===rows[0].specs.settings.reduced &&
    r.specs.canvas===rows.find(other=>other.quality===r.quality).specs.canvas);
  const interrupted=s.interrupted||s.opening.interrupted||again?.interrupted||null;
  const longGap=rows.some(r=>r.stats.pauses?.maxMs>=2000);
  const endurance=s.sustained?enduranceDelta(rows[0]?.stats?.laps):null;
  const recorded=rows.length===(s.sustained?1:4*s.rounds)&&rows.length>0&&
    rows.every((row,i)=>row.quality===(s.sustained||qualityOrder[i%4])&&
      Number.isFinite(row.stats.pauses?.maxMs)&&row.stats.pauses.maxMs>0&&
      row.stats.frames>0&&row.stats.frames===row.stats.renderCount);
  const first=rows[0]?.stats;
  const lapsAgree=!s.sustained||!!(endurance&&
    first.laps.reduce((a,b)=>a+b.frames,0)===first.frames&&
    Math.abs(first.laps.reduce((a,b)=>a+b.ms,0)-first.seconds*1000)<.01);
  const comparable=recorded&&lapsAgree&&s.heat!=='stopped'&&!interrupted&&!longGap&&consistent&&matched&&s.status==='complete';
  return {...s,...(s.sustained?{heat:s.heat||'unspecified',endurance}:{}),again,comparison,matched,consistent,summary,interrupted,longGap,comparable,notes:{
    entry:'First observed, cache unknown. Use comparison.first and comparison.again on comparison.basis. Raw opening and again retain original timestamps. Again is a normal reload after the series, not a guaranteed cold or fully cached load. Times end at a rendered frame and bound controls.',
    presets:'Fixed public projects in this build, no festival, winter night, natural lighting. Reload before each preset. No adaptive resolution, native preset limits, uncapped motion. Preset startup times are separate from normal arrival.',
    repeat:s.sustained?'One preset, four seconds to warm up then six laps of seconds 4 to 38. Camera cuts to the starting pose at each boundary. Compare lap 1 with lap 6. Heat is an optional subjective rating only.':'Low, Medium, High, Ultra in that order per round. No cooling period inferred. Rows preserve run order. Summary uses medians of per-run statistics.',
    timing:'Frame percentiles in ms. CPU includes submission and waits. GPU timers may include gaps. Memory is sampled JS heap only. Null indicates unavailable. No temperature sensor.',
    revision:'projects tracks the original list until revision.untilMs. latestCatalog belongs to the later API state. firstDrawContent classifies the first panel draw. canvasContent counts CPU paints only. lastObservedDrawMs covers first local and panel draws, not image presentation.',
    projects:'Project marks are selectable UI, not icon requests. Local details end at first main-camera draw submission. Stored times use 3D navigation, add offsetMs for the wrapper. Deferred, unseen and failed are distinct. Catalog timing is separate from the local list.',
    valid:'Exclude stopped, backgrounded, mismatched or long-gap series from comparisons. A gap >= 2 s is a warning, not proof of a screen lock.',
    label:'Device selected by tester, not inferred. Browser and OS reported by browser. No user or device identifier.'
  }};
}

export function mountBench(host) {
  const doc = host.document,
    win = host.window,
    S = benchStrings(host.locale, host.labels),
    L = host.locale,
    ru = L === 'ru', words = copyKeys(ru),
    storage = safe(() => win.localStorage);
  let pendingStart = null;
  let card = null,
    shield = null,
    run = null,
    scene = 'summer',
    last = null,
    returnFocus = null;
  if (!doc.getElementById('bench-style')) {
    const style = doc.createElement('style');
    style.id = 'bench-style';
    style.textContent = STYLE;
    doc.head.append(style);
  }

  let series=null, suiteReport=null, waitingForPage=false, keepAwake=null;
  async function planSeries(cruise=false) {
    if (waitingForPage||pendingStart||run||doc.hidden) return;
    const model=card.querySelector(cruise?'#bench-sustain-model':'#bench-suite-model'),label=model.value;
    const rounds=cruise?1:Number(card.querySelector('#bench-suite-reps').value);
    const sustained=cruise?card.querySelector('#bench-sustain-quality').value:null;
    if(cruise&&!['high','ultra'].includes(sustained))return;
    const error=card.querySelector(cruise?'[data-cruise-error]':'[data-series-error]');
    if (!deviceLabels.includes(label)) {
      error.textContent=ru?'Выберите устройство для подписи отчёта.':'Select a report label.';
      model.focus(); return;
    }
    const panel=card, start=panel.querySelector(cruise?'[data-act=cruise]':'[data-act=suite]'), limit=Date.now()+45000;
    if (start.disabled) return;
    const lockButtons=lock=>panel.querySelectorAll('[data-act="cruise"],[data-act="suite"],[data-act="start"],[data-act="pair"],.series-options select').forEach(el=>el.disabled=lock);
    lockButtons(true);
    // Allow the first visible details of the ordinary page to finish. Only a
    // tester pressing Start enters this wait. A dismissed card cancels it.
    for(;;) {
      if(!panel.isConnected||card!==panel||run||pendingStart)return;
      const entry=observedEntry(),p=entry?.projects;
      if(doc.hidden||entry?.interrupted){
        lockButtons(false);
        error.textContent=ru?'Вкладка уходила в фон. Обновите страницу перед серией.':'This tab was hidden. Reload before starting a series.';
        return;
      }
      if(!p?.pending?.length||p.revision?.sealed||Date.now()>=limit)break;
      error.textContent=(ru?'Дожидаемся деталей сада. Осталось загрузить — ':'Waiting for garden details. Still loading — ')+p.pending.length;
      await new Promise(ok=>win.setTimeout(ok,500));
    }
    error.textContent='';
    if (!opening() || !nextSeriesPage({schema:'garden-series/1',status:'progress',
        label,rounds,...(sustained?{sustained}:{}),opening:observedEntry(),runs:[],scene:'winter'})) {
      lockButtons(false);error.textContent=words.fail; return;
    }
    waitingForPage=true;
    start.disabled=true;
  }
  function finishSeries(report,feedback='',repeat=observedEntry()) {
    suiteReport=win.__gardenSeries=seriesReport(report,repeat);
    showCard(feedback);
    const panel=card,target=panel?.querySelector('[data-late-draw]'),end=Date.now()+45000;
    const heatAtOpen=()=>suiteReport?.heat||'unspecified';
    const refresh=()=>{
      if(!target?.isConnected||card!==panel||doc.hidden||Date.now()>=end||finalSeries871(suiteReport))return;
      const x=observedEntry();
      suiteReport=win.__gardenSeries=seriesReport(report.sustained?{...report,heat:heatAtOpen()}:suiteReport,x);
      target.innerHTML=sceneTiming(x,ru,(v,d)=>fmt(L,v,d),suiteReport.comparison.again);
      if(x?.projects?.pending?.length&&!x.projects.revision?.sealed)win.setTimeout(refresh,700);
    };
    if(suiteReport.again?.projects?.pending?.length&&!suiteReport.again.projects.revision?.sealed)win.setTimeout(refresh,700);
  }
  function progressTitle(){
    if (!series) return S.title;
    if(series.sustained)return qualityTitle(series.sustained);
    const i=series.runs.length;
    return qualityTitle(qualityOrder[i%4])+' · '+(i+1)+'/'+(series.rounds*4);
  }
  // Each sessionStorage ticket has exactly one consumer. A hidden tab,
  // cancellation or lost context can never continue to the next quality.
  function finishLevel(item=null,present=true) {
    const data=series;
    if(!data)return;
    series=null;
    const lock=keepAwake;
    keepAwake=null;
    try { lock?.release()?.catch?.(()=>{}); } catch {}
    const entry=observedEntry();
    data.interrupted ||= entry?.interrupted||data.opening?.interrupted||null;
    const quality=data.sustained||qualityOrder[data.runs.length%4];
    const valid=item && item.stats?.countMatches && item.specs.settings.graphics===quality
      && item.stats.frames>0 && item.scene==='winter' && item.opening?.settings.graphics===quality;
    if(valid) {
      // The motion rows carry the same stats as single runs. A device label
      // comes from the tester. No raw UA string, history token or URL in JSON.
      const {stats,opening,specs,route,scene,resized,heapMb}=item;
      const g=host.garden();
      const view=win.innerWidth+'x'+win.innerHeight;
      data.runs.push({quality,round:1+(data.runs.length>>2),opening:entry,scene,stats,specs,resized,heapMb,
        route:{...route,radius:g.radius,segments:g.segments,viewport:view,version:1}});
    }
    if(!valid || item.resized || entry?.interrupted) data.status='stopped';
    if(data.runs.length===(data.sustained?1:data.rounds*4)) data.status='complete';
    if(!present)return;
    const go=()=>{
      if (doc.hidden) return;
      doc.removeEventListener('visibilitychange',go);
      waitingForPage=nextSeriesPage(data);
      if(!waitingForPage) {
        data.status=data.status==='complete'?'complete':'stopped';
        suiteReport=win.__gardenSeries=seriesReport(data,null);
        showCard((ru?'Сохраните данные и обновите страницу для возврата настроек. ':'Save the data and refresh to restore your settings. ')+words.fail);
      }
    };
    if(doc.hidden)doc.addEventListener('visibilitychange',go);
    else go();
  }
  function restoreSeries(ticket,trigger) {
    returnFocus=trigger;
    if(ticket?.lost || !ticket?.data || !opening()) { showCard(words.lost);return; }
    if(!ticket.quality) { finishSeries(ticket.data);return; }
    series=ticket.data;
    if(doc.hidden || observedEntry()?.interrupted || host.settings().graphics!==ticket.quality || !host.available()) {
      finishLevel();return;
    }
    const batch=series;
    try {
      win.navigator.wakeLock?.request('screen').then(lock=>{
        if (series===batch)keepAwake=lock;
        else lock.release().catch(()=>{});
      }).catch(()=>{});
    } catch {}
    start('winter').catch(()=>{ if(run||pendingStart) abort(S.stopped);else finishLevel(); });
  }

  function closeCard() {
    card?.remove();
    card = null;
    returnFocus?.focus?.();
    returnFocus = null;
  }
  function onCardKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeCard();
    }
  }
  function showCard(message = '') {
    card?.remove();
    card = doc.createElement('aside');
    card.id = 'bench-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-labelledby', 'bench-title');
    const history = loadHistory(storage),
      best = history.reduce((m, h) => Math.max(m, h.score), 0),
      r = last?.stats,
      s = last?.specs,
      f = (x, d = 1) => fmt(L, x, d),
      cell = (label, value) => `<div><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`,
      row = (label, value) =>
        value === null || value === undefined || value === ''
          ? ''
          : `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`;
    let body;
    if (r) {
      body =
        `<div class="bench-score"><b>${esc(f(r.score, 0))}</b><span>${esc(S.score)} · ${esc(S[last.scene])}</span></div>` +
        `<p class="bench-note">${esc(S.formula)} ${esc(S.formulaNote)}</p>` +
        `<div class="bench-grid">` +
        cell(S.avgFps, f(r.avgFps)) +
        cell(S.low1, f(r.low1Fps)) +
        cell(S.low01, f(r.low01Fps)) +
        cell(S.median, `${f(r.frameMs.median, 2)} ${S.ms}`) +
        cell(S.p95, `${f(r.frameMs.p95, 2)} ${S.ms}`) +
        cell(S.p99, `${f(r.frameMs.p99, 2)} ${S.ms}`) +
        cell(ru ? 'Макс. пауза' : 'Max frame', f(r.pauses.maxMs, 1) + ' ' + S.ms) +
        cell(ru ? 'Дольше 25 / 50 мс' : 'Over 25 / 50 ms', r.pauses.above25 + ' / ' + r.pauses.above50) +
        cell(ru ? 'Первые 5 с' : 'First 5 s', f(r.pauses.firstFiveFps) + ' FPS') +
        cell(ru ? 'Последние 5 с' : 'Last 5 s', f(r.pauses.lastFiveFps) + ' FPS') +
        cell(S.cpu, `${f(r.cpuMs.avg, 2)} ${S.ms}`) +
        cell(S.gpu, r.gpuMs ? `${f(r.gpuMs.avg, 2)} ${S.ms}` : S.na) +
        cell(S.draws, `${f(r.calls.avg, 0)} / ${f(r.calls.max, 0)}`) +
        cell(S.tris, `${f(r.triangles.avg / 1000, 0)}K / ${f(r.triangles.max / 1000, 0)}K`) +
        cell(S.heap, last.heapMb ? `${f(last.heapMb, 0)} ${S.mb}` : S.na) +
        cell(S.load, s.firstFrameMs ? `${f(s.firstFrameMs / 1000, 2)} ${S.s}` : S.na) +
        `</div><canvas aria-label="${esc(S.graph)}" role="img"></canvas>` +
        `<p class="bench-note">${esc(S.graph)} · ${esc(S.frames)}: ${esc(f(r.frames, 0))} · ${esc(S.vsync)}</p>` +
        '<p class="bench-note">' + (ru
          ? 'CPU включает отправку команд и ожидание драйвера. Память — пик JS-кучи по выборкам. Число замеров GPU '
          : 'CPU includes draw submission and driver waits. Memory is sampled JS heap peak. GPU samples ') +
          esc(r.gpuMs?.samples || 0) + '.</p>' +
        (r.countMatches===false?'<p class="bench-alert">'+(ru?'Счётчики разошлись. Повторите тест.':'Frame counts differ. Repeat this run.')+'</p>':'')+
        (last.resized ? `<p class="bench-alert">${esc(S.resized)}</p>` : '') +
        `<details open><summary>${esc(S.specs)}</summary><dl>` +
        row(S.gpuName, s.gpu) +
        row(S.vendor, s.vendor) +
        row(S.webgl, s.webgl) +
        row(S.maxTex, s.maxTexture) +
        row(S.cores, s.cores) +
        row(S.memory, s.memory ? `${s.memory} ${S.gb}` : S.na) +
        row(S.screen, s.screen) +
        row(S.canvas, s.canvas) +
        row('devicePixelRatio', s.dpr) +
        row(S.refresh, s.refresh ? `${s.refresh} ${S.hz}` : S.na) +
        row(S.browser, s.browser) +
        row(S.os, s.os) +
        row(S.quality, settingsText(s, S)) +
        row(S.gpuTimer, s.gpuTimer ? 'EXT_disjoint_timer_query_webgl2' : S.na) +
        row(S.build, s.build) +
        row(S.projects, s.projects) +
        `</dl></details>`;
    } else body = `<p>${esc(S.intro)}</p>`;
    const scenes = `<div class="bench-scenes" role="group" aria-label="${esc(S.sceneName)}">${[
      'summer',
      'winter'
    ]
      .map(k => `<button type="button" data-scene="${k}" aria-pressed="${k === scene}">${esc(S[k])}</button>`)
      .join('')}</div>`;
    const list = history.length
      ? `<details${r ? '' : ' open'}><summary>${esc(S.history)}</summary><ol>${history
          .slice(0, 6)
          .map(
            h =>
              `<li class="${h.score === best ? 'is-best' : ''}">${esc(new Date(h.at).toLocaleString(L === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))} · ${esc(S[h.scene] || h.scene)} · ${esc(f(h.score, 0))} ${esc(S.score)} · ${esc(f(h.avgFps))} FPS · ${esc(h.canvas || '')}${h.score === best && history.length > 1 ? ' · ' + esc(S.best) : ''}</li>`
          )
          .join('')}</ol></details>`
      : '';
    card.innerHTML =
      `<div class="bench-head"><h2 id="bench-title">${esc(S.title)}</h2><button type="button" class="bench-button bench-x" data-act="close" aria-label="${esc(S.close)}">×</button></div>` +
      (message ? `<p class="bench-alert">${esc(message)}</p>` : '') +
      (opening()?seriesMarkup(ru,suiteReport,seriesRequested()&&!r,f):'')+
      (last?.pair ? '<p class="bench-id">ID ' + esc(last.pair.id) + ' · ' +
        (ru?'FPS до обновления':'FPS before reload') + ' · ' + esc(f(r.avgFps)) + '</p>' : '') +
      (r ? '<div class="bench-actions bench-results-actions">' +
       '<button type="button" class="bench-button" data-act="json">' + words.export + '</button>' +
       (shareAvailable()?'<button type="button" class="bench-button" data-act="share">' + words.share + '</button>':'') +
       '<button type="button" class="bench-button" data-act="copy">' + esc(S.copy) + '</button></div>' : '') +
      '<p id="bench-feedback" role="status" class="bench-alert"></p>' +
      entryBlock(last||(suiteReport?{opening:suiteReport.opening,pair:suiteReport.again?{again:suiteReport.again,matched:suiteReport.matched}:null}:null),ru,esc) +
      body +
      scenes +
      '<p class="bench-note">' + words.warn + '</p>' +
      `<div class="bench-actions">` +
      (opening()?'<button type="button" class="bench-button" data-act="pair">'+words.action+'</button>':'') +
      `<button type="button" class="bench-button is-primary" data-act="start">${esc(r ? S.repeat : S.start)}</button>` +
      // Owner, 2026-10-31: on a phone the card stood taller than the visible screen and its × was out of reach;
      // a close button next to the others is always at hand.
      `<button type="button" class="bench-button" data-act="close">${esc(S.close)}</button></div>` +
      list +
      `<p class="bench-note">${esc(S.privacy)}</p>`;
    if(suiteReport?.sustained)card.querySelector('#bench-sustain-heat')?.addEventListener('change',event=>{
      const heat=event.target.value;
      if(['unspecified','cool','warm','hot','stopped'].includes(heat)){
        if(heat==='stopped'&&suiteReport.status!=='stopped')return;
        suiteReport=win.__gardenSeries={...suiteReport,heat};
      }
    });
    card.addEventListener('keydown', onCardKey);
    const panel871=card;
    const export871=suiteReport&&makeSeriesActions871(panel871,{
      ru,failed:words.failedSave,current:()=>card===panel871,hidden:()=>doc.hidden,offer:offerSeries,
      snapshot(){
        if(!suiteReport||finalSeries871(suiteReport))return suiteReport;
        const x=suiteReport.again?observedEntry():null;
        suiteReport=win.__gardenSeries=seriesReport(suiteReport,x);
        const target=ordinarySeries871(suiteReport)&&panel871.querySelector('[data-late-draw]');
        if(target&&x)target.innerHTML=sceneTiming(x,ru,(v,d)=>fmt(L,v,d),suiteReport.comparison.again);
        return suiteReport;
      }
    });
    card.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.scene) {
        scene = button.dataset.scene;
        card
          .querySelectorAll('[data-scene]')
          .forEach(b => b.setAttribute('aria-pressed', String(b === button)));
      } else if (button.dataset.act === 'close') closeCard();
      else if (button.dataset.act === 'suite') planSeries();
      else if (button.dataset.act === 'cruise') planSeries(true);
      else if (['suite-json','suite-share','suite-text','suite-select','suite-hide'].includes(button.dataset.act)) export871?.(button.dataset.act);
      else if (button.dataset.act === 'pair') start(scene, true);
      else if (button.dataset.act === 'start') start(scene);
      else if (button.dataset.act === 'json' || button.dataset.act === 'share') {
        const panel = card;
        if(last?.pair){
          last.pair.again=observedEntry()||last.pair.again;
          last.pair.comparison=entryComparison871(last.opening,last.pair.again);
          last.pair.matched&&=last.pair.comparison.compatible;
        }
        offerReport(last, button.dataset.act === 'share', () => {
          const field = panel.querySelector('#bench-feedback');
          if (field) field.textContent=words.failedSave;
        });
      }
      else if (button.dataset.act === 'copy') copy(button);
    });
    doc.body.append(card);
    if (r) drawGraph(card.querySelector('canvas'), last.graph);
    const initial=suiteReport?'[data-act=suite-json]':r?'[data-act=json]':
      seriesRequested()&&opening()?'#bench-suite-model':'[data-act=start]';
    card.querySelector(initial)?.focus({ preventScroll: true });
  }
  async function copy(button) {
    const text = [entrySummary(last,ru),formatSummary(last, S, L)].filter(Boolean).join('\n');
    let ok;
    try {
      await win.navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const area = doc.createElement('textarea');
      area.value = text;
      area.style.cssText = 'position:fixed;opacity:0';
      doc.body.append(area);
      area.select();
      ok = safe(() => doc.execCommand('copy'), false);
      area.remove();
    }
    if (ok) {
      button.textContent = S.copied;
      win.setTimeout(() => (button.textContent = S.copy), 1600);
    } else if(card) card.querySelector('#bench-feedback').textContent=words.copyFail;
  }
  function drawGraph(canvas, graph) {
    if (!canvas || !graph?.length) return;
    const ratio = win.devicePixelRatio || 1,
      w = Math.max(1, Math.round(canvas.clientWidth * ratio)),
      h = Math.max(1, Math.round(canvas.clientHeight * ratio)),
      ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = w;
    canvas.height = h;
    const top = Math.min(100, Math.max(40, Math.max(...graph) * 1.15)),
      y = ms => h - (Math.min(ms, top) / top) * (h - 6 * ratio) - 2 * ratio;
    ctx.font = `${10 * ratio}px system-ui,sans-serif`;
    for (const [ms, label] of [
      [1000 / 60, '60 FPS'],
      [1000 / 30, '30 FPS']
    ]) {
      if (ms > top) continue;
      ctx.strokeStyle = 'rgba(238,228,255,.22)';
      ctx.setLineDash([4 * ratio, 4 * ratio]);
      ctx.beginPath();
      ctx.moveTo(0, y(ms));
      ctx.lineTo(w, y(ms));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(238,228,255,.6)';
      ctx.fillText(label, 6 * ratio, y(ms) - 3 * ratio);
    }
    ctx.strokeStyle = '#b79bff';
    ctx.lineWidth = 1.5 * ratio;
    ctx.beginPath();
    graph.forEach((ms, i) => {
      const x = (i / Math.max(1, graph.length - 1)) * w;
      if (i) ctx.lineTo(x, y(ms));
      else ctx.moveTo(x, y(ms));
    });
    ctx.stroke();
  }
  // Up to `buckets` points: the slowest frame of each slice, so a hitch is never averaged away.
  function graphOf(frame, buckets = 240) {
    const n = frame.length,
      out = [];
    if (!n) return out;
    const step = Math.max(1, n / buckets);
    for (let b = 0; b * step < n; b++) {
      let m = 0;
      for (let i = Math.floor(b * step); i < Math.min(n, Math.floor((b + 1) * step)); i++)
        if (frame[i] > m) m = frame[i];
      out.push(Math.round(m * 100) / 100);
    }
    return out;
  }
  function onKey(event) {
    if (!run && !pendingStart) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      abort(S.stopped);
      return;
    }
    // Only Tab/Enter/Space on the Stop button get through; everything else is locked.
    if (event.target?.closest?.('#bench-shield button') && ['Tab', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  const block = event => {
    if (event.target?.closest?.('#bench-shield button')) return;
    event.preventDefault();
    event.stopPropagation();
  };
  function onVisibility() {
    if ((run || pendingStart) && doc.hidden) abort(S.hidden);
  }
  function suspended(event) {
    const pending=series;
    if(pending)pending.interrupted||=event.type==='freeze'?'freeze':'page-cache';
    abort(S.stopped,false);
    if (!pending) return;
    // If a page survives a navigation or an OS freeze, a stopped report
    // is the only allowed continuation. Never start the next preset.
    const onReturn=()=>{
      if(doc.hidden)return;
      win.removeEventListener('pageshow',onReturn);
      doc.removeEventListener('resume',onReturn);
      doc.removeEventListener('visibilitychange',onReturn);
      if(!waitingForPage && !(waitingForPage=nextSeriesPage(pending)))
        finishSeries(pending,words.fail,null);
    };
    win.addEventListener('pageshow',onReturn);
    doc.addEventListener('resume',onReturn);
    doc.addEventListener('visibilitychange',onReturn);
  }
  function contextGone() {
    run?.gpu?.lost();
    abort(S.stopped, !!series);
  }
  function offLifecycle() {
    win.removeEventListener('pagehide', suspended);
    doc.removeEventListener('freeze',suspended);
    doc.removeEventListener('visibilitychange', onVisibility);
    host.canvas.removeEventListener('webglcontextlost', contextGone);
    win.removeEventListener('keydown', onKey, true);
  }
  function mountShield() {
    shield = doc.createElement('div');
    shield.id = 'bench-shield';
    shield.innerHTML = `<div class="bench-pill" role="status" aria-live="off"><span class="bench-status"></span><button type="button" class="bench-button">${esc(S.stop)} · Esc</button><span class="bench-bar"><i></i></span></div>`;
    for (const type of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'wheel',
      'touchstart',
      'touchmove',
      'contextmenu',
      'dblclick'
    ])
      shield.addEventListener(type, block, { passive: false });
    shield.querySelector('button').addEventListener('click', () => abort(S.stopped));
    doc.body.append(shield);
    shield.querySelector('button').focus();
  }
  async function start(name = 'summer', paired = false) {
    if (run || pendingStart || doc.hidden || waitingForPage) return;
    if (host.available && !host.available()) { if(series)finishLevel();else showCard(words.stopped);return; }
    scene = BENCH_SCENES[name] ? name : 'summer';
    returnFocus ??= doc.activeElement;
    card?.remove();
    card = null;
    const ticket=paired?armPair(scene):null;
    if (paired && !ticket) { showCard(words.fail); return; }
    const attempt=pendingStart={ticket};
    win.addEventListener('pagehide',suspended);
    doc.addEventListener('freeze',suspended);
    host.canvas.addEventListener('webglcontextlost',contextGone);
    win.addEventListener('keydown', onKey, true);
    doc.addEventListener('visibilitychange', onVisibility);
    const high = await safe(
      () =>
        win.navigator.userAgentData?.getHighEntropyValues?.(['platformVersion', 'model', 'fullVersionList']),
      null
    )?.catch?.(() => null);
    if (pendingStart !== attempt) return;
    if (doc.hidden || (host.available && !host.available())) { abort(doc.hidden ? S.hidden : words.stopped);return; }
    try { begin(scene, high, ticket); }
    catch { abort(S.stopped); }
  }
  function begin(scene, high, ticket) {
    const laps = series?.sustained ? 6 : 1,
      cycle = BENCH.duration-BENCH.warmup,
      duration = BENCH.warmup+laps*cycle,
      cuts = laps>1 ? new Uint32Array(laps) : null,
      capacity = laps*BENCH.capacity,
      route = buildBenchRoute(host.garden()),
      recorder = createRecorder(capacity),
      gpu = createGpuTimer(host.gl(),capacity),
      canvas = host.canvas;
    let t0 = 0,
      nextLap = 0,
      prev = 0,
      shown = 0,
      line = '',
      heapMax = 0,
      heapAt = 0,
      finished = false,
      width=0,height=0,resized=false, previousCount=null, startCount=null,endCount=null;
    const elapsed = () => host.renderCount?.() ?? null;
    const status = () => shield?.querySelector('.bench-status'),
      bar = () => shield?.querySelector('.bench-bar i');
    const active = run = {
      scene,
      high,
      ticket,
      recorder,
      gpu,
      // Called by garden.mjs at the start of every frame of the run.
      pose(now, position, look) {
        if (!t0) t0 = now;
        const t = (now - t0) / 1000;
        gpu.recording = t >= BENCH.warmup;
        const pathT=!cuts||t<BENCH.duration?t:t>=duration?BENCH.duration:BENCH.warmup+(t-BENCH.warmup)%cycle;
        benchPose(route,pathT,position,look);
        if (now - shown >= BENCH.overlayMs) {
          shown = now;
          // The pill is part of what the phone draws: a new line of text is new layout and paint over the live
          // canvas, and the old blurred pill gave the Realme 108 long frames a run against 19 (2026-11-01). So
          // nothing is blurred here and the pill changes once a second, when its text does.
          const text = `${progressTitle()} · ${t < BENCH.warmup ? S.warmup : S[benchPhase(pathT)]} · ${Math.min(duration, t).toFixed(0)} / ${duration} ${S.s}`;
          if (text !== line) {
            line = text;
            const el = status(),
              b = bar();
            if (el) el.textContent = text;
            if (b) b.style.transform = `scaleX(${Math.min(1, t / duration).toFixed(3)})`;
          }
        }
      },
      // Called after the frame is rendered, with its CPU time and renderer counters.
      sample(now, cpuMs, info) {
        if (finished || !t0) return;
        const t = (now - t0) / 1000;
        resized ||= width!==canvas.width || height!==canvas.height;
        const count=elapsed();
        if (prev) {
          const ms = now - prev;
          if (t >= BENCH.warmup) {
            startCount ??= previousCount;
            endCount=count;
            recorder.record(ms, cpuMs, info?.calls || 0, info?.triangles || 0);
            while(cuts&&nextLap<laps&&t>=BENCH.warmup+cycle*(nextLap+1))cuts[nextLap++]=recorder.count;
          } else recorder.warm(ms);
        }
        prev = now;
        previousCount=count;
        if (now - heapAt > 1000) {
          heapAt = now;
          const used = safe(() => win.performance.memory.usedJSHeapSize, 0);
          if (used > heapMax) heapMax = used;
        }
        if (t >= duration) {
          finished = true;
          win.setTimeout(() => {
            if (run !== active) return;
            try { finish(); } catch { cancelPair(ticket); abort(S.stopped); }
          }, 0);
        }
      }
    };
    pendingStart=null;
    doc.body.classList.add('bench-running');
    mountShield();
    host.enter(BENCH_SCENES[scene], run, gpu);
    width=canvas.width;
    height=canvas.height;
    function finish() {
      if (!run) return;
      gpu.poll();
      const data = recorder.data(),
        gpuSamples = Float32Array.from(gpu.samples()),
        refresh = estimateRefresh(data.warm),
        pixels = canvas.width * canvas.height,
        stats = summarizeRun({ ...data, gpu: gpuSamples, pixels, refresh }),
        specs = collectSpecs({
          navigator: win.navigator,
          screen: win.screen,
          devicePixelRatio: win.devicePixelRatio,
          gl: host.gl(),
          canvas,
          high: run.high,
          settings: host.settings(),
          build: host.build,
          projects: host.projects(),
          refresh,
          firstFrameMs: host.firstFrameMs()
        });
      stats.pauses=runBreaks(data.frame);
      if(cuts)stats.laps=lapsFromCuts(data.frame,cuts);
      stats.renderCount=startCount==null||endCount==null ? null : endCount-startCount;
      stats.gpuDisjoint=gpu.snapshot().gpuDisjointEvents;
      stats.countMatches=stats.renderCount==null?null:stats.renderCount===stats.frames;
      const loaded=observedEntry();
      last = {
        at: Date.now(),
        opening:loaded,route:{duration,warmup:BENCH.warmup,uncapped:true,...(cuts?{laps,cycle,cut:true}:{})},
        scene: run.scene,
        stats,
        specs,
        heapMb: heapMax ? heapMax / 1048576 : null,
        resized,
        graph: graphOf(data.frame)
      };
      teardown();
      if (series) { finishLevel(last);return; }
      saveHistory(storage, {
        at: last.at,
        scene: last.scene,
        score: stats.score,
        avgFps: Math.round(stats.avgFps * 10) / 10,
        low1Fps: Math.round(stats.low1Fps * 10) / 10,
        canvas: specs.canvas,
        gpu: specs.gpu
      });
      win.__gardenBench = last;
      if (ticket) {
        const {opening:omit,...flight}=last;
        if (reloadAfter(ticket,flight)) return;
        showCard(words.fail);
      } else showCard();
    }
  }
  function teardown() {
    const current = run;
    run = null;
    offLifecycle();
    shield?.remove();
    shield = null;
    doc.body.classList.remove('bench-running');
    try { host.leave(); } finally { current?.gpu.dispose(); }
  }
  function abort(message,present=true) {
    if (!run && !pendingStart) return;
    cancelPair(run?.ticket||pendingStart?.ticket);
    pendingStart=null;
    if (run) teardown(); else offLifecycle();
    if (series) finishLevel(null,present);
    else if (present) showCard(message);
  }
  return {
    restoreSeries,
    restore(trigger=null) {
      returnFocus=trigger;
      const previous=takePair();
      if (previous) {
        last=previous;scene=last.scene;
        win.__gardenBench=last;
      }
      showCard(previous?'':words.lost);
    },
    open(trigger = null) {
      returnFocus = trigger;
      showCard();
    },
    start,
    get running() {
      return !!run || !!pendingStart;
    },
    get result() {
      return last;
    }
  };
}
