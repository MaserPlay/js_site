// Worker end. Uses the exact solver used by the synchronous fallback.
import { DRAPE, planDrape, createCliffSurface } from './vine-drape.mjs';
let paths;
self.addEventListener('message', event => {
  const { id, panels, frame, positions, columns, strandPaths } = event.data;
  if (strandPaths) paths = strandPaths;
  if (!paths || !id) return;
  const position = {
    count: positions.length / 3,
    getX: i => positions[3*i], getY: i => positions[3*i+1], getZ: i => positions[3*i+2]
  };
  const surface = createCliffSurface({ attributes: { position }, userData: { grid: { columns } } });
  const stride = DRAPE.strands * DRAPE.knots;
  const lengths = new Float64Array(panels.length / 5), offsets = new Float32Array(stride * lengths.length);
  for (let j = 0; j < lengths.length; j++) {
    const i = j * 5;
    const fit = planDrape({ surface, frame, paths,
      origin: { x: panels[i], z: panels[i+1] }, yaw: panels[i+2], width: panels[i+3], length: panels[i+4]
    });
    lengths[j] = fit.length;
    offsets.set(fit.offsets, j * stride);
  }
  postMessage({ id, offsets, lengths }, [lengths.buffer, offsets.buffer]);
});
