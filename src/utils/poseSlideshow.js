import { BOOTH_GIF_MAX_SIDE } from './boothGifLimits.js';
import { gifPhotoLayout } from './gifPhotoLayout.js';

const POSES = 3;
const POSE_DELAY = 92; // GIF centiseconds per still
const MAX_SOURCE_BYTES = 14 * 1024 * 1024;
const PHOTO_TYPES = /^image\/(?:jpeg|png|webp)$/i;
const INLINE = /^data:image\/(?:jpeg|png|webp);base64,/i;

async function localPhotoURL(src, signal) {
  if (typeof src !== 'string') throw new Error('Foto tidak tersedia.');
  if (INLINE.test(src)) {
    if (src.length > Math.ceil(MAX_SOURCE_BYTES * 4/3) + 32) throw new Error('Foto GIF terlalu besar.');
    return { src };
  }
  const url = new URL(src, window.location.href);
  if (!['http:','https:'].includes(url.protocol) || url.origin !== window.location.origin ||
      url.username || url.password || url.hash) throw new Error('Foto GIF harus berasal dari booth ini.');
  const response = await fetch(url, { mode:'same-origin', credentials:'same-origin', redirect:'error', cache:'no-store', signal });
  const mime = response.headers.get('content-type')?.split(';')[0] || '';
  if (!response.ok || !PHOTO_TYPES.test(mime) || Number(response.headers.get('content-length')) > MAX_SOURCE_BYTES || !response.body) {
    throw new Error('Foto GIF tidak dapat dibaca.');
  }
  const reader = response.body.getReader();
  let total = 0;
  const chunks = [];
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_SOURCE_BYTES) throw new Error('Foto GIF terlalu besar.');
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  signal.throwIfAborted();
  const tmp = URL.createObjectURL(new Blob(chunks, {type:mime}));
  return {src:tmp, release: () => URL.revokeObjectURL(tmp)};
}

async function readLocalPhoto(src, signal) {
  const input = await localPhotoURL(src, signal);
  try {
    signal.throwIfAborted();
    return await new Promise((resolve,reject) => {
      const image = new Image();
      const cleanup = () => {
        signal.removeEventListener('abort', abort);
        image.onload = null;
        image.onerror = null;
      };
      const abort = () => {
        cleanup();
        image.removeAttribute('src');
        reject(signal.reason);
      };
      image.onload = () => {
        cleanup();
        if (!gifPhotoLayout(image.naturalWidth,image.naturalHeight)) {
          reject(new Error('Ukuran foto GIF tidak valid.'));
        } else resolve(image);
      };
      image.onerror = () => { cleanup(); reject(new Error('Foto GIF tidak dapat dibuka.')); };
      signal.addEventListener('abort', abort, { once:true });
      image.src = input.src;
    });
  } finally {
    input.release?.();
  }
}

// Accept the final camera-review order (including accepted retakes), not
// editor group assignments, print crops, or previously sampled live motion.
export async function createPoseSlideshowClip(photos, signal, {
  cameraLayout, readPhoto = readLocalPhoto, createCanvas = () => document.createElement('canvas'),
} = {}) {
  if (photos.length < POSES) return null;
  const canvas = createCanvas();
  const frames = [];
  try {
    for (const pose of photos.slice(0,POSES)) {
      signal.throwIfAborted();
      const image = await readPhoto(pose?.src, signal);
      signal.throwIfAborted();
      const natural = gifPhotoLayout(image.naturalWidth,image.naturalHeight);
      if (!natural) throw new Error('Ukuran foto GIF tidak valid.');
      const {width:w,height:h} = natural;
      if (!frames.length) {
        const layout = gifPhotoLayout(cameraLayout?.width,cameraLayout?.height) || natural;
        const scale = Math.min(1, BOOTH_GIF_MAX_SIDE / Math.max(layout.width,layout.height));
        const width = Math.round(layout.width*scale), height = Math.round(layout.height*scale);
        if (Math.min(width,height) < 4) throw new Error('Rasio kamera tidak tersedia untuk GIF.');
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      if (!ctx) throw new Error('Browser tidak dapat menyiapkan GIF.');
      // Preserve the complete still. A different aspect gets a matte, not
      // silent crop/stretch or a change to its full-resolution original.
      const scale = Math.min(canvas.width/w, canvas.height/h);
      const dw = w*scale, dh = h*scale;
      ctx.fillStyle = '#16202b';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,(canvas.width-dw)/2,(canvas.height-dh)/2,dw,dh);
      frames.push({rgba:ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer,delay:POSE_DELAY});
    }
    signal.throwIfAborted();
    return { kind:'poses', width:canvas.width, height:canvas.height, frames };
  } finally {
    canvas.width = canvas.height = 1;
  }
}
