import './cliff-worker.mjs';
// The first visit can use the same two tile painters during the engine
// transfer. Transfer packed pixels rather than a second canvas or GL texture.
import { paintGrassTexture } from './terrain-materials.mjs';
import { granitePictures } from './bridge-material.mjs';
import { paintContext } from './paint-canvas.mjs';

const size = 512;
const canvas = () => new OffscreenCanvas(size, size);
function pixels(surface) {
  const result = paintContext(surface).getImageData(0, 0, size, size).data;
  surface.width = surface.height = 1;
  return result;
}

const lawn = canvas();
paintGrassTexture(paintContext(lawn), size);
const grass = pixels(lawn);
postMessage({ grass }, [grass.buffer]);
const tiles = granitePictures({ createElement: canvas });
const granite = pixels(tiles.colorCanvas), relief = pixels(tiles.reliefCanvas);
postMessage({ granite, relief }, [granite.buffer, relief.buffer]);
