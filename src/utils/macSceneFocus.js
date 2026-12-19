const SAMPLE_GAP_MS = 420;
const FOCUS_COOLDOWN_MS = 24000;
const READY_WINDOW_MS = 8500;
const MIN_TEXTURE = 17;
const CHANGE = 12;
const SETTLED = 4.5;
const MAX_AUTOMATIC_AF = 2;

const averageDistance = (a, b) => a.reduce((acc, value, i) => acc + Math.abs(value - b[i]), 0) / a.length;

// Very small centered crop of a picture already displayed in this booth.
// Nothing is identified, transmitted, saved, or sampled outside CameraView.
export function measureMacScene(image, scratch) {
  if (scratch.disabled || !image?.naturalWidth || !image?.naturalHeight) return null;
  try {
    if (!scratch.ctx) {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 24;
      scratch.ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = scratch.ctx;
    if (!ctx) {
      scratch.disabled = true;
      return null;
    }
    const { naturalWidth: w, naturalHeight: h } = image;
    ctx.drawImage(image, w * .24, h * .24, w * .52, h * .52, 0, 0, 32, 24);
    const pixels = ctx.getImageData(0, 0, 32, 24).data;
    const gray = new Float32Array(32 * 24);
    const tiles = new Float32Array(12);
    let sum = 0;
    let squares = 0;
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 32; x++) {
        const i = y * 32 + x;
        const at = i * 4;
        const luma = .2126 * pixels[at] + .7152 * pixels[at + 1] + .0722 * pixels[at + 2];
        gray[i] = luma;
        tiles[(y >> 3) * 4 + (x >> 3)] += luma;
        sum += luma;
        squares += luma * luma;
      }
    }
    const mean = sum / gray.length;
    let edge = 0;
    for (let y = 1; y < 23; y++) {
      for (let x = 1; x < 31; x++) {
        const i = y * 32 + x;
        edge += Math.abs(4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - 32] - gray[i + 32]);
      }
    }
    return {
      mean,
      contrast: Math.sqrt(Math.max(0, squares / gray.length - mean * mean)),
      edge: edge / (30 * 22),
      tiles: Array.from(tiles, value => value / 64 - mean),
    };
  } catch {
    // If this browser cannot read a tiny local canvas, explicit Foto
    // keeps its normal post-AF path and the monitor does nothing.
    scratch.disabled = true;
    return null;
  }
}

export function newMacFocusMeter() {
  return { at: -Infinity, prev: null, anchor: null, stable: 0, peak: 0,
    blur: 0, change: 0, attempts: 0, attempted: [], nextAt: -Infinity, readyUntil: -Infinity, focusedScene: null };
}

export function observeMacFocus(meter, sample, now, mayFocus) {
  const ready = Boolean(sample && meter.focusedScene && now <= meter.readyUntil && meter.stable >= 2 &&
    sample.contrast >= MIN_TEXTURE && sample.edge >= 8 &&
    averageDistance(sample.tiles, meter.focusedScene) < CHANGE &&
    meter.prev && Math.abs(sample.mean - meter.prev.mean) <= 14 && averageDistance(sample.tiles, meter.prev.tiles) <= SETTLED);
  if (!sample || now - meter.at < SAMPLE_GAP_MS) return { ready, focus: false };
  const prev = meter.prev;
  const gap = now - meter.at;
  meter.at = now;
  meter.prev = sample;
  if (!prev || gap > 2600 || Math.abs(sample.mean - prev.mean) > 14 ||
      averageDistance(sample.tiles, prev.tiles) > SETTLED) {
    meter.stable = 0;
    meter.blur = 0;
    meter.change = 0;
    return { ready: false, focus: false };
  }
  if (++meter.stable < 3) return { ready, focus: false };

  const firstAnchor = !meter.anchor;
  if (firstAnchor) {
    meter.anchor = sample.tiles;
    meter.peak = sample.edge;
  }
  // A subject can already be present when the booth opens. An
  // initially soft but textured view gets one bounded attempt;
  // a low-detail wall or initially sharp scene does not.
  const initialSoft = firstAnchor && sample.contrast >= MIN_TEXTURE && sample.edge < 8;
  const changed = averageDistance(sample.tiles, meter.anchor) >= CHANGE;
  const lostDetail = !changed && meter.peak >= 12 && sample.edge < 8 && sample.edge < meter.peak * .52;
  meter.blur = lostDetail ? meter.blur + 1 : 0;
  meter.change = changed ? meter.change + 1 : 0;
  if (!changed) meter.peak = Math.max(meter.peak, sample.edge);
  if (sample.contrast < MIN_TEXTURE) {
    // A quiet, low-detail view is a useful scene baseline, not AF intent.
    if (changed) {
      meter.anchor = sample.tiles;
      meter.peak = 0;
    }
    return { ready: false, focus: false };
  }

  if ((!initialSoft && meter.change < 3 && meter.blur < 3) || !mayFocus || now < meter.nextAt || meter.attempts >= MAX_AUTOMATIC_AF ||
      meter.attempted.some(scene => averageDistance(sample.tiles, scene) < CHANGE)) {
    return { ready, focus: false };
  }
  meter.attempts += 1;
  meter.attempted.push(sample.tiles);
  meter.anchor = sample.tiles;
  meter.peak = sample.edge;
  markMacFocusStarted(meter, now);
  return { ready: false, focus: true };
}

export function markMacFocusStarted(meter, now) {
  meter.nextAt = now + FOCUS_COOLDOWN_MS;
  meter.readyUntil = -Infinity;
}

export function markMacFocusAccepted(meter, now) {
  if (!meter.prev || meter.prev.contrast < MIN_TEXTURE) return;
  // A recent accepted AF plus a detailed, steady same-scene sample can
  // avoid a redundant AF call. This is not optical focus confirmation.
  meter.focusedScene = meter.prev.tiles;
  meter.readyUntil = now + READY_WINDOW_MS;
  meter.stable = 0;
}
