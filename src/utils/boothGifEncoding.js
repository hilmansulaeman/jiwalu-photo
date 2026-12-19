import GifWriter from 'gifshot/src/modules/dependencies/gifWriter.js';
import NeuQuant from 'gifshot/src/modules/dependencies/NeuQuant.js';

import { BOOTH_GIF_LIMIT_MS, BOOTH_GIF_MAX_BYTES, BOOTH_GIF_MAX_FRAMES, BOOTH_GIF_MAX_SIDE } from './boothGifLimits.js';

// Use the installed gifshot codecs, but not its blob-URL worker or webcam
// capture code. This function is bundled into a same-origin static worker.
export function encodeBoothGif({ width, height, frames }) {
  const pixels = width * height;
  if (![width, height].every(n => Number.isInteger(n) && n >= 4 && n <= BOOTH_GIF_MAX_SIDE) ||
      !Array.isArray(frames) || frames.length < 2 || frames.length > BOOTH_GIF_MAX_FRAMES ||
      frames.some(({ rgba, delay }) => !(rgba instanceof ArrayBuffer) || rgba.byteLength !== pixels * 4 ||
        !Number.isInteger(delay) || delay < 2 || delay > BOOTH_GIF_LIMIT_MS / 10)) {
    throw new Error('Frame GIF tidak valid.');
  }
  const out = new Uint8Array(Math.min(BOOTH_GIF_MAX_BYTES, Math.ceil((pixels * 1.65 + 1100) * frames.length + 1024)));
  const writer = new GifWriter(out, width, height, { loop: 0 });
  for (const { rgba, delay } of frames) {
    const data = new Uint8Array(rgba);
    const rgb = new Uint8Array(pixels * 3);
    for (let i=0, j=0; i<data.length; i+=4) {
      rgb[j++] = data[i];
      rgb[j++] = data[i+1];
      rgb[j++] = data[i+2];
    }
    const quant = new NeuQuant(rgb, rgb.length, 12);
    const colors = quant.process();
    const palette = new Uint32Array(256);
    for (let i=0; i<256; i++) palette[i] = colors[i*3] << 16 | colors[i*3+1] << 8 | colors[i*3+2];
    const indexed = new Uint8Array(pixels);
    for (let i=0, j=0; i<indexed.length; i++, j+=3) indexed[i] = quant.map(rgb[j], rgb[j+1], rgb[j+2]);
    writer.addFrame(0, 0, width, height, indexed, { palette, delay });
  }
  const bytes = writer.end();
  if (bytes > out.length || bytes <= 20) throw new Error('GIF terlalu besar.');
  return out.slice(0, bytes).buffer;
}
