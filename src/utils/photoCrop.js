export const MIN_PHOTO_ZOOM = 1;
export const MAX_PHOTO_ZOOM = 2.5;
export const DEFAULT_PHOTO_CROP = Object.freeze({zoom: 1, panX: 0, panY: 0});

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function normalizePhotoCrop(values = {}) {
  return {
    zoom: bounded(values.zoom, MIN_PHOTO_ZOOM, MAX_PHOTO_ZOOM, 1),
    panX: bounded(values.panX, -1, 1, 0),
    panY: bounded(values.panY, -1, 1, 0),
  };
}

export function photoCropPlacement(slot, imageWidth, imageHeight, values) {
  const { zoom, panX, panY } = normalizePhotoCrop(values);
  if (![slot.width, slot.height, imageWidth, imageHeight].every(size => size > 0 && Number.isFinite(size))) return null;
  const rotation = slot.sourceRotate === 90 || slot.sourceRotate === -90 ? slot.sourceRotate : 0;
  const turned = rotation !== 0;
  const orientedW = turned ? imageHeight : imageWidth;
  const orientedH = turned ? imageWidth : imageHeight;
  const scale = Math.max(slot.width / orientedW, slot.height / orientedH) * zoom;
  return {
    rotation,
    width: imageWidth * scale,
    height: imageHeight * scale,
    // Pan is in the aperture's axes before the photograph itself is rotated.
    // No combination of controls can expose space outside the scaled raster.
    x: panX * Math.max(0, (orientedW * scale - slot.width) / 2),
    y: panY * Math.max(0, (orientedH * scale - slot.height) / 2),
  };
}
