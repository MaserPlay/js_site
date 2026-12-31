// Use the existing terrain worker only while building the first world.
// Seed, position, material, owner and insertion order stay on this thread.
import { DRAPE, planDrape, createCliffSurface } from './vine-drape.mjs';
const stride = DRAPE.strands * DRAPE.knots;
let next = 0;
function synchronous(group) {
  const { cliff, frame, paths, plans } = group;
  const surface = createCliffSurface(cliff);
  for (const p of plans) {
    const fit = planDrape({ surface, frame, paths, origin: p, yaw: p.yaw, width: p.width, length: p.length });
    p.length = fit.length;
    p.drape = fit.offsets;
  }
}
export function createCliffQueue() {
  const candidate = globalThis.gardenTiles?.vines;
  const worker = candidate?.addEventListener && candidate.removeEventListener && candidate.postMessage
    ? candidate : null;
  const waiting = new Map();
  let lastPaths;
  function collect(event) {
    const { id, lengths, offsets } = event.data || {};
    const block = waiting.get(id);
    if (!block) return;
    const batch = block.plans;
    if (!(lengths instanceof Float64Array) || lengths.length !== batch.length ||
        !(offsets instanceof Float32Array) || offsets.length !== batch.length * stride ||
        !lengths.every(Number.isFinite) || !offsets.every(Number.isFinite)) return;
    waiting.delete(id);
    for (let j=0; j<batch.length; ++j) {
      const p = batch[j];
      p.length = lengths[j];
      p.drape = offsets.subarray(j * stride, (j + 1) * stride);
    }
  }
  worker?.addEventListener('message', collect);
  function queue(cliff, frame, paths, plans) {
    const block = { cliff, frame, paths, plans };
    if (worker && globalThis.gardenTiles?.vines === worker && cliff.userData.grid && waiting.size < 64) {
      const id = ++next;
      try {
        const positions = cliff.attributes.position.array.slice();
        const panels = new Float64Array(plans.length * 5);
        for (let j = 0; j < plans.length; ++j) {
          const p = plans[j], i = j * 5;
          panels[i] = p.x; panels[i + 1] = p.z; panels[i + 2] = p.yaw;
          panels[i + 3] = p.width; panels[i + 4] = p.length;
        }
        worker.postMessage({ id, frame, positions, panels, columns: cliff.userData.grid.columns,
          strandPaths: paths !== lastPaths ? paths : null }, [positions.buffer, panels.buffer]);
        lastPaths = paths;
        waiting.set(id, block);
        return;
      } catch {}
    }
    synchronous(block);
  }
  function finish() {
    worker?.removeEventListener('message', collect);
    for (const group of waiting.values()) synchronous(group);
    waiting.clear();
  }
  return { queue, finish };
}
