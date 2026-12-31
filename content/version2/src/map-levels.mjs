import { entryTrace871 } from './bench-entry.mjs';
// Use a level already present in the final sRGB mip chain while the large
// leaf and pine atlases are in transit. The normal image requests and original
// 1024² maps remain authoritative and continue regardless of this fetch.
import { gardenFile } from './garden-paths.mjs';

const leafSide = 64, pineSide = 128;
const leafBytes = leafSide * leafSide * 4;
const total = leafBytes + pineSide * pineSide * 4;
// Reject truncated files and mismatched cache entries, including files
// of the right length from a different pair of source maps.
function checkedLevel(data) {
  if (data?.byteLength !== total) return null;
  const bytes = new Uint8Array(data);
  let checksum = 2166136261;
  for (let i = 0; i < bytes.length; i++) checksum = Math.imul(checksum ^ bytes[i], 16777619);
  return (checksum >>> 0) === 1365787576 ? data : null;
}
let pending = null;
// Level downloads are optional. A stalled request must not keep the first
// world's provisional textures alive through a retry or page disposal.
let stopLevels = null;
function previewHeadstartMs(script) {
  // A completed, uncached same-origin main script is a more useful signal
  // than navigator.connection on iOS. No speculation with unavailable timing.
  if (!(script?.requestStart > 0 && script.responseStart > script.requestStart &&
      script.responseEnd > script.responseStart && script.encodedBodySize >= 90000 &&
      script.transferSize >= script.encodedBodySize)) return 0;
  const bytesPerMs = script.encodedBodySize / (script.responseEnd - script.responseStart);
  // ~40 kB Brotli preview. Leave some overlap, never wait for the reply
  // to the image requests, and bound our lead even for a stalled preview.
  const budget = Math.floor(Math.min(950,
    (script.responseStart - script.requestStart) * 0.7, 35000 / bytesPerMs));
  return budget >= 180 ? budget : 0;
}

let pictureTurn = null;
function stagePictures(script, enabled, failure, preview) {
  const delay = previewHeadstartMs(script);
  if (!delay || !enabled?.() || document.hidden || navigator.connection?.saveData || pictureTurn) return;
  const until = performance.now() + delay, queue = [];
  const turn = pictureTurn = {
    push(request, settle) {
      queue.push({ request, settle });
      if (performance.now() >= until || !enabled() || document.hidden || navigator.connection?.saveData) open();
    },
    cancel: () => flush(true)
  };
  function flush(drop) {
    if (pictureTurn !== turn) return;
    pictureTurn = null;
    clearTimeout(timer);
    let failed = false, error;
    for (const task of queue) {
      if (!drop && !failed) {
        try { task.request(); continue; }
        catch (cause) { failed = true; error = cause; }
      }
      task.settle?.();
    }
    queue.length = 0;
    if (failed) failure(error);
  }
  const open = () => flush(false);
  const timer = setTimeout(open, delay);
  preview.then(open, open);
}
export function requestFullMap(request, settle) {
  if (pictureTurn) pictureTurn.push(request, settle);
  else request();
}

export function cancelMapLevels() {
  pictureTurn?.cancel();
  if (typeof window !== 'undefined') window.gardenEntrance?.levels?.stop();
  stopLevels?.();
  pending = null;
}

export function beginMapLevels(enabled, failure) {
  if (typeof window === 'undefined' || typeof fetch !== 'function' || typeof ImageData !== 'function') return;
  const early = window.gardenEntrance?.levels?.take();
  const params = new URLSearchParams(location.search);
  const mode = params.get('mapLevels');
  if (mode === 'off' || (mode !== 'force' && (navigator.connection?.saveData || params.get('bake') === 'off'))) {
    early?.controller.abort();
    return;
  }
  const script = performance.getEntriesByType?.('resource')?.find(e => e.name.includes('/garden.bundle.min.js'));
  if (!early && mode !== 'force' && !(script?.responseEnd - script?.startTime > 650 ||
      (window.gardenFastEntry === false && script?.transferSize > 1000))) return;
  if (typeof AbortController !== 'function') return;
  const controller = early?.controller || new AbortController();
  const abort = () => controller.abort();
  stopLevels = abort;
  const timer = setTimeout(abort, 8000);
  const request = early?.request || Promise.resolve().then(() => fetch(gardenFile('assets/precomputed/map-levels-v1.bin?v=64x128'), {
    cache: 'force-cache', priority: 'high', signal: controller.signal
  })).then(response => response.ok ? response.arrayBuffer() : null);
  pending = request.then(data => controller.signal.aborted ? null : checkedLevel(data))
    .catch(() => null)
    .finally(() => {
      clearTimeout(timer);
      if (stopLevels === abort) stopLevels = null;
    });
  if (!early?.request && mode !== 'force' && !controller.signal.aborted)
    stagePictures(script, enabled, failure, pending);
}
export function stageMapLevel(key, texture, invalidate) {
  if (!pending || (key !== 'leaves' && key !== 'needles')) return;
  pending.then(data => {
    if (!data || texture.image) return;
    const offset = key === 'needles' ? leafBytes : 0;
    const side = key === 'needles' ? pineSide : leafSide;
    const pixels = new Uint8ClampedArray(data, offset, side * side * 4);
    texture.image = new ImageData(pixels, side, side);
    entryTrace871().texture(texture,'previewMs');
    texture.needsUpdate = true;
    invalidate();
  }).catch(() => {});
  if (key === 'needles') pending = null;
}
