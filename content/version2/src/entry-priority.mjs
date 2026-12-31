// A first gesture still unlocks audio immediately. The two short birds,
// synthesizers and UI are independent of the two long CC0 field recordings.
// Only queue recordings behind visible assets while those maps are loading.
const maps = new Set(), water = new Set(), waiters = new Set();
function ticket(group) {
  const token = {};
  group.add(token);
  return () => {
    if (!group.delete(token)) return;
    for (const wake of waiters) wake();
  };
}
export const trackMap = () => ticket(maps);
export const trackWater = () => maps.size ? ticket(water) : () => {};
// Use the measured, same-origin engine transfer when the connection API
// is absent or reports a misleading fast desktop connection. Cached and
// tiny resources say nothing about network bandwidth.
function largeTransferDelay(last) {
  let limited = false;
  try {
    const net = navigator.connection;
    limited = net?.saveData || /^(slow-2g|2g|3g)$/.test(net?.effectiveType);
    if (!limited) {
      const script = performance.getEntriesByType('resource')
        .find(entry => entry.name.includes('/garden.bundle.min.js') &&
          entry.transferSize > 0 && entry.encodedBodySize >= 90000);
      if (script && script.responseEnd - script.responseStart > 3500) limited = true;
    }
  } catch { /* Mobile browsers may hide network information. */ }
  return limited ? (last ? 105000 : 80000) : (last ? 23000 : 16500);
}
export function waitForMaps(signal, last = false) {
  const ready = () => !maps.size && (!last || !water.size);
  if (ready() || signal?.aborted) return Promise.resolve(!signal?.aborted);
  return new Promise(resolve => {
    function settle() {
      clearTimeout(timer);
      waiters.delete(wake);
      signal?.removeEventListener('abort', settle);
      resolve(!signal?.aborted);
    }
    function wake() {
      if (ready()) settle();
    }
    // Bound both delays in case an atlas or a fetch hangs on a broken link.
    const timer = setTimeout(settle, largeTransferDelay(last));
    waiters.add(wake);
    signal?.addEventListener('abort', settle, { once: true });
  });
}
