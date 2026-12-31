import { entryDetails } from './entry-report.mjs';
// Passive phone diagnostics. Count rendered frames only. A single timer clears
// a stale value when the renderer goes to sleep. It never requests another draw.
export function perfEnabled(search = '') {
  return new URLSearchParams(search).get('perf') === '1';
}

export function summarize(frames, cpu) {
  const sorted = [...cpu].sort((a, b) => a - b);
  const intervals = [];
  for (let i = 1; i < frames.length; i++) intervals.push(frames[i] - frames[i - 1]);
  intervals.sort((a, b) => a - b);
  const span = frames.length > 1 ? frames[frames.length - 1] - frames[0] : 0;
  return {
    fps: span > 0 ? (1000 * (frames.length - 1)) / span : 0,
    cpu: sorted.length ? sorted[sorted.length >> 1] : 0,
    p95: intervals.length ? intervals[Math.ceil(intervals.length * .95) - 1] : 0
  };
}

// Optional phone check. Count only actual scene draws during a single
// continuous drag. The summary stays in the settings panel, in memory only.
function dragReport(document) {
  const canvas = document.getElementById('garden-scene');
  const toggle = document.getElementById('show-fps');
  if (!canvas || !toggle) return null;
  const ru = document.documentElement.lang === 'ru';
  const out = document.createElement('small');
  out.id = 'drag-report';
  out.className = 'economy-hint';
  Object.assign(out.style, { whiteSpace: 'pre-line', userSelect: 'text', fontVariantNumeric: 'tabular-nums' });
  out.textContent = ru
    ? 'Вращайте сад одним пальцем не меньше 3 секунд. Здесь появится результат последнего жеста.'
    : 'Drag the garden with one finger for at least 3 seconds. Your last result will appear here.';
  toggle.closest('label').after(out);
  const removeStartup = entryDetails(document, out, ru);
  let start = null, run = null;
  const cancel = () => { start = run = null; };
  const down = e => {
    cancel();
    if (e.isPrimary) start = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const move = e => {
    if (e.pointerId !== start?.id || run) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 9) return;
    const selected = document.querySelector('#graphics-quality [aria-pressed=true]');
    run = { times: [], min: Infinity, max: 0, name: selected?.textContent.trim() || '' };
  };
  const up = e => {
    if (e && e.pointerId !== start?.id) return;
    const r = run;
    cancel();
    if (!r || r.times.length < 2) return;
    const times = r.times, last = times.length - 1;
    const span = times[last] - times[0], frames = r.end - r.begin;
    if (span < 2000 || frames !== last) return;
    const fps = (i, j) => (1000 * (j - i) / (times[j] - times[i])).toFixed(1);
    const gaps = [];
    for (let i = 1; i <= last; ++i) gaps.push(times[i] - times[i - 1]);
    gaps.sort((a, b) => a - b);
    const p95 = gaps[Math.ceil(.95 * gaps.length) - 1];
    const ms = ru ? ' мс' : ' ms', seconds = ru ? ' с' : ' s';
    const render = ru ? 'Кадры ' : 'Frames ';
    const range = '×' + r.min.toFixed(2) + (r.max > r.min ? '–' + r.max.toFixed(2) : '');
    const lines = [(ru ? 'Последний жест · ' : 'Last drag · ') + r.name + ' · ' + range,
      (span / 1000).toFixed(1) + seconds + ' · ' + fps(0, last) + ' FPS',
      render + frames + ' · p95 ' + p95.toFixed(1) + ms];
    if (span >= 10000) {
      let firstEnd = 1, lastStart = last - 1;
      while (firstEnd < last && times[firstEnd] - times[0] < 5000) ++firstEnd;
      while (lastStart > 0 && times[last] - times[lastStart] < 5000) --lastStart;
      lines.push((ru ? 'Первые и последние 5 с · ' : 'First and last 5 s · ') + fps(0, firstEnd) + ' → ' + fps(lastStart, last) + ' FPS');
    }
    const ready = performance.getEntriesByName('garden:ready', 'mark')[0];
    if (ready) lines.push((ru ? 'Загрузка сада · ' : 'Garden ready · ') + (ready.startTime / 1000).toFixed(2) + seconds);
    out.textContent = lines.join('\n');
    out.dataset.count = String(frames);
    out.dataset.ms = span.toFixed(2);
  };
  const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel, lostpointercapture: cancel };
  for (const [type, fn] of Object.entries(events)) canvas.addEventListener(type, fn, { passive: true });
  return {
    draw(now, ratio, count) {
      if (!run) return;
      run.begin ??= count;
      run.end = count;
      run.times.push(now);
      run.min = Math.min(run.min, ratio);
      run.max = Math.max(run.max, ratio);
      if (run.times.length >= 18000 || now - run.times[0] >= 120000) up();
    },
    cancel,
    dispose() {
      cancel();
      for (const [type, fn] of Object.entries(events)) canvas.removeEventListener(type, fn);
      removeStartup();
      out.remove();
    }
  };
}

export function createPerfHud(document) {
  const report = dragReport(document);
  const box = document.createElement('div');
  box.id = 'perf-hud';
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, {
    position: 'fixed', top: 'calc(65px + env(safe-area-inset-top))', left: 'max(12px, env(safe-area-inset-left))',
    zIndex: '60', padding: '4px 8px',
    borderRadius: '8px', background: '#0d0a18df', color: '#f1eaff',
    font: '11px/1.4 ui-monospace, monospace', pointerEvents: 'none',
    whiteSpace: 'pre-line', textAlign: 'center', width: 'max-content', maxWidth: '45vw'
  });
  document.body.append(box);
  const frames = [], cpu = [];
  let shown = -Infinity, timer = 0, last = 0, details = '';
  const reset = () => {
    report?.cancel();
    clearTimeout(timer);
    timer = 0;
    frames.length = cpu.length = 0;
    shown = -Infinity;
    box.dataset.fps = '0.0';
    box.textContent = '0 fps' + details;
  };
  const expire = () => {
    const remaining = 1100 - (performance.now() - last);
    if (remaining > 0) timer = setTimeout(expire, Math.ceil(remaining));
    else reset();
  };
  reset();
  return {
    tick(now, cpuMs, { calls = 0, triangles = 0 } = {}, ratio = 1, glow = false, count = 0) {
      last = performance.now();
      report?.draw(last, ratio, count);
      if (!timer) timer = setTimeout(expire, 1100);
      frames.push(now);
      cpu.push(cpuMs);
      while (frames.length && now - frames[0] > 1000) frames.shift();
      while (cpu.length > frames.length) cpu.shift();
      if (now - shown < 450) return;
      box.dataset.renderCount = String(count);
      shown = now;
      const { fps, cpu: median, p95 } = summarize(frames, cpu);
      details = '\n' + calls + ' draws · ' + Math.round(triangles / 1000) + 'K';
      box.textContent = fps.toFixed(0) + ' fps · p95 ' + p95.toFixed(1) + ' ms' +
        '\nCPU ' + median.toFixed(1) + ' ms · ×' + ratio.toFixed(2) + details;
      box.dataset.fps = fps.toFixed(1);
    },
    reset,
    dispose() {
      clearTimeout(timer);
      report?.dispose();
      box.remove();
    }
  };
}
