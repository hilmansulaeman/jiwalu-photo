import { FRAME_PHOTO_WIDTH, FRAME_PHOTO_HEIGHT, verifyFramePhotoFile } from './framePhotoSize.js';
import { aperturePreviewKey } from './smartFramePreset.js';

// Work on a bounded copy; retain authored transparent apertures before
// interpreting any green pixels as a key.
export function findSmartFrameHoles(data, width, height, onAperture) {
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const holes = [];
  const enqueue = (pixel, tail) => {
    if (visited[pixel] || data[pixel * 4 + 3] >= 50) return tail;
    visited[pixel] = 1;
    queue[tail] = pixel;
    return tail + 1;
  };
  for (let i = 0; i < visited.length; i++) {
    if (visited[i] || data[i * 4 + 3] >= 50) continue;
    let head = 0, tail = enqueue(i, 0), atEdge = false;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    while (head < tail) {
      const n = queue[head++];
      const x = n % width, y = Math.floor(n / width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (!x || x === width - 1 || !y || y === height - 1) atEdge = true;
      if (x) tail = enqueue(n - 1, tail);
      if (x < width - 1) tail = enqueue(n + 1, tail);
      if (y) tail = enqueue(n - width, tail);
      if (y < height - 1) tail = enqueue(n + width, tail);
    }
    if (!atEdge && maxX - minX >= 39 && maxY - minY >= 39) {
      const slot = {x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1, borderRadius: 0};
      holes.push(slot);
      onAperture?.(slot, queue, tail, width);
    }
  }
  return holes;
}

// Ink is centered where possible, but a sticker through the center of a
// window should not make its pose number unreadable. All coordinates stay
// local to the original aperture; rotation changes only the glyph.
export function smartFrameDigitAnchor(mask, width, height, quarterTurn = false) {
  const size = Math.min(width, height);
  const midX = width / 2, midY = height / 2;
  const offsets = [0, -.10, .10, -.20, .20, -.30, .30];
  let best = null;
  for (const ratio of [.53, .48, .42, .36, .30, .25]) {
    const fontSize = size * ratio;
    const halfX = fontSize * (quarterTurn ? .43 : .34);
    const halfY = fontSize * (quarterTurn ? .34 : .43);
    for (const dx of offsets) for (const dy of offsets) {
      const x = midX + dx * width, y = midY + dy * height;
      if (x - halfX < 0 || x + halfX >= width || y - halfY < 0 || y + halfY >= height) continue;
      let valid = true;
      for (const gx of [-1, -.5, 0, .5, 1]) {
        for (const gy of [-1, -.5, 0, .5, 1]) {
          if (!mask[Math.floor(y + gy * halfY) * width + Math.floor(x + gx * halfX)]) { valid = false; break; }
        }
        if (!valid) break;
      }
      if (!valid) continue;
      const priority = ratio - .43 * Math.hypot(dx, dy);
      if (!best || priority > best.priority) best = {x,y,fontSize,priority};
    }
    if (best && ratio < best.priority) break;
  }
  return best ? {x: best.x, y: best.y, fontSize: best.fontSize} : {x: midX, y: midY, fontSize: size * .26};
}

function makeAperturePreview(slot, queue, count, fullWidth) {
  const { width, height } = slot;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const pixels = ctx.createImageData(width, height);
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < count; i++) {
    const absolute = queue[i];
    const local = (Math.floor(absolute / fullWidth) - slot.y) * width + (absolute % fullWidth - slot.x);
    mask[local] = 1;
    pixels.data[local * 4 + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return { src: canvas.toDataURL('image/png'), normal: smartFrameDigitAnchor(mask,width,height),
    turned: smartFrameDigitAnchor(mask,width,height,true) };
}

export async function detectSmartFrameFile(file) {
  const image = await verifyFramePhotoFile(file);
  const width = FRAME_PHOTO_WIDTH, height = FRAME_PHOTO_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Pendeteksi gambar tidak tersedia.');
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  const previewMasks = {};
  const keepMask = (slot, queue, count, rowSize) => {
    const mask = makeAperturePreview(slot, queue, count, rowSize);
    if (mask) previewMasks[aperturePreviewKey(slot)] = mask;
  };
  let slots = findSmartFrameHoles(pixels.data, width, height, keepMask);
  let convertedColorKey = false;
  if (!slots.length) {
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 1] > 80 && data[i + 1] > data[i] * 1.1 && data[i + 1] > data[i + 2] * 1.1) data[i + 3] = 0;
    }
    slots = findSmartFrameHoles(data, width, height, keepMask);
    if (slots.length) {
      ctx.putImageData(pixels, 0, 0);
      convertedColorKey = true;
    }
  }
  slots.sort((a,b) => Math.abs(a.y - b.y) > 50 ? a.y - b.y : a.x - b.x);
  const blob = convertedColorKey ? await new Promise(resolve => canvas.toBlob(resolve, 'image/png')) : file;
  if (!blob) throw new Error('Gambar hasil deteksi tidak dapat disiapkan.');
  return { width, height, slots, previewMasks, blob, convertedColorKey, previewUrl: canvas.toDataURL('image/png'), originalName: file.name };
}
