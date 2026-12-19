import { BOOTH_GIF_MAX_FRAMES } from './boothGifLimits.js';

export const SESSION_GIF_MAX_SIDE = 320;
export const SESSION_GIF_FRAMES_PER_POSE = 5;
export const SESSION_GIF_SAMPLE_MS = 170;
export const SESSION_GIF_MAX_BYTES = 3 * 1024 * 1024;

export const isSessionGifData = src => typeof src === 'string' &&
  /^data:image\/gif;base64,R0lGOD(?:dh|lh)/i.test(src) &&
  src.length <= Math.ceil(SESSION_GIF_MAX_BYTES * 4 / 3) + 32;

// Each draft contributes only its own accepted shutter interval. Live pauses
// (including a physical shutter) never create synthetic frames or frozen time.
export function createSessionGifSampler({ createCanvas = () => document.createElement('canvas') } = {}) {
  let canvas, ctx, width, height;
  let pending = null;
  let last;
  const accepted = new Map();

  const discard = () => { pending = null; };
  const reset = () => {
    discard();
    accepted.clear();
    last = undefined;
    if (canvas) canvas.width = canvas.height = 1;
    canvas = ctx = width = height = undefined;
  };

  function begin() {
    pending = [];
  }

  function sample(source, at) {
    if (!pending || !source || !Number.isFinite(at)) return;
    const {element, marker, mirror, stream, width: srcW, height: srcH} = source;
    if (!element || marker == null || ![srcW,srcH].every(n => Number.isFinite(n) && n >= 4)) return;
    const latest = pending.at(-1) || last;
    if (latest && ((pending.length > 0 && at - latest.at < SESSION_GIF_SAMPLE_MS) ||
        (latest.marker === marker && latest.stream === stream))) return;
    try {
      if (!ctx) {
        const scale = Math.min(1, SESSION_GIF_MAX_SIDE / Math.max(srcW, srcH));
        canvas = createCanvas();
        width = canvas.width = Math.max(4, Math.round(srcW*scale));
        height = canvas.height = Math.max(4, Math.round(srcH*scale));
        ctx = canvas.getContext('2d', {willReadFrequently:true});
        if (!ctx) { canvas = undefined; return; }
      }
      const scale = Math.max(width/srcW, height/srcH);
      const cropW = width/scale, cropH = height/scale;
      ctx.setTransform(mirror ? -1 : 1,0,0,1,mirror ? width : 0,0);
      ctx.drawImage(element,(srcW-cropW)/2,(srcH-cropH)/2,cropW,cropH,0,0,width,height);
      const {data} = ctx.getImageData(0,0,width,height);
      if (pending.length >= SESSION_GIF_FRAMES_PER_POSE) pending.splice(1,1); // Keep earliest + latest highlights.
      pending.push({rgba:data.buffer,at,marker,stream});
    } catch { /* an unavailable preview never stops a still photo */ }
  }

  function commit(photo) {
    if (!photo || !pending?.length) { discard(); return; }
    if (!accepted.has(photo) && accepted.size >= 6) accepted.delete(accepted.keys().next().value);
    accepted.set(photo,pending);
    const {at,marker,stream} = pending.at(-1);
    last = {at,marker,stream};
    discard();
  }

  function take(photos) {
    const frames = photos.flatMap((photo,poseIndex) => {
      const piece = accepted.get(photo) || [];
      return piece.map(({rgba,at}, index) => {
        const next = piece[index+1];
        const delay = next ? Math.min(22,Math.max(12,Math.round((next.at-at)/10))) : 18;
        return {rgba,delay,poseIndex};
      });
    }).slice(0,BOOTH_GIF_MAX_FRAMES);
    const clip = frames.length >= 2 ? {width,height,frames} : null;
    reset();
    return clip;
  }

  return { begin, sample, commit, discard, reset, take, remove: photo => accepted.delete(photo) };
}
