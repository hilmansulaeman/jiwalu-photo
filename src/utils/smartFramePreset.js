import { checkFrameName } from './adminFrameName.js';

export const SMART_FRAME_PRESETS = Object.freeze([
  { id: 'single', label: '111|111', poses: [1, 1, 1, 1, 1, 1], hint: '1 pose · sama semua' },
  { id: 'alternate', label: '121|212', poses: [1, 2, 1, 2, 1, 2], hint: '2 pose · bergantian' },
  { id: 'repeat', label: '123|123', poses: [1, 2, 3, 1, 2, 3], hint: '3 pose · kedua sisi sama' },
  { id: 'reverse', label: '123|321', poses: [1, 2, 3, 3, 2, 1], hint: '3 pose · kanan dibalik' },
  { id: 'rotate-right', label: '123|231', poses: [1, 2, 3, 2, 3, 1], hint: '3 pose · kanan mulai dari 2' },
  { id: 'six', label: '123456', poses: [1, 2, 3, 4, 5, 6], hint: '6 pose berbeda' },
]);

export const SMART_FRAME_ROTATIONS = Object.freeze([
  { id: 'left', label: 'Kiri', sign: '↶', degrees: 90 },
  { id: 'normal', label: 'Normal', sign: '□', degrees: 0 },
  { id: 'right', label: 'Kanan', sign: '↷', degrees: -90 },
]);

export function slotPoseIndex(slot, fallback = 0) {
  const match = /^photo_([1-9][0-9]*)$/.exec(String(slot?.source || ''));
  return match ? Number(match[1]) - 1 : fallback;
}

export const aperturePreviewKey = slot => [slot.x, slot.y, slot.width, slot.height].join(':');

export function pairedCaptureCount(slotCount) {
  return slotCount === 6 ? 3 : slotCount === 8 ? 4 : slotCount === 10 ? 5 : null;
}

const centerX = slot => slot.x + slot.width / 2;
const centerY = slot => slot.y + slot.height / 2;
const fromTop = (a, b) => centerY(a) - centerY(b) || centerX(a) - centerX(b);

export function orderSmartFrameSlots(slots) {
  const half = pairedCaptureCount(slots.length);
  if (!half) return [...slots];
  const byX = [...slots].sort((a, b) => centerX(a) - centerX(b) || fromTop(a, b));
  const left = byX.slice(0, half);
  const right = byX.slice(half);
  const gap = centerX(right[0]) - centerX(left.at(-1));
  const width = byX.map(slot => slot.width).sort((a,b) => a-b)[half - 1];
  const isTwoStrips = gap > Math.max(width * .40,
    centerX(left.at(-1)) - centerX(left[0]), centerX(right.at(-1)) - centerX(right[0]));
  return isTwoStrips ? [...left.sort(fromTop), ...right.sort(fromTop)] : [...slots].sort(fromTop);
}

export function smartFrameLayout(input, presetId = 'six', rotationId = 'normal') {
  const detected = input.slots.length ? input.slots : [{
    x: Math.round(input.width * .1), y: Math.round(input.height * .08),
    width: Math.round(input.width * .8), height: Math.round(input.height * .84), borderRadius: 20,
  }];
  const six = detected.length === 6;
  const pairCount = pairedCaptureCount(detected.length);
  const preset = SMART_FRAME_PRESETS.find(option => option.id === presetId) || SMART_FRAME_PRESETS.find(option => option.id === 'six');
  const sourceRotate = SMART_FRAME_ROTATIONS.find(option => option.id === rotationId)?.degrees || 0;
  const slots = (pairCount ? orderSmartFrameSlots(detected) : detected).map((slot, i) => ({
    ...slot, id: slot.id || 'photo' + (i + 1),
    source: 'photo_' + (six ? preset.poses[i] : (pairCount ? i % pairCount : i) + 1), sourceRotate,
  }));
  return { ...input, slots, photoCount: six ? Math.max(...preset.poses) : pairCount || slots.length };
}

export function readSmartFrameSlots(slotJson) {
  try {
    const data = JSON.parse(slotJson || '[]');
    return Array.isArray(data) ? data : Array.isArray(data?.slots) ? data.slots : [];
  } catch { return []; }
}

export function makeSmartFramePayload(assetUrl, layout, draftName) {
  const { name, error } = checkFrameName(draftName);
  if (error) throw new Error(error);
  if (typeof assetUrl !== 'string' || !assetUrl.trim()) throw new Error('File frame belum tersedia.');
  const slots = layout.slots;
  const count = layout.photoCount || slots.length;
  return {
    name, imageUrl: assetUrl,
    templateType: 'print_sheet', layoutCount: count, paperSize: '4r',
    orientation: layout.width > layout.height ? 'landscape' : 'portrait', printCopies: 2, active: true,
    slotJson: JSON.stringify({
      slots, width: layout.width, height: layout.height, photoCount: count,
      orientation: layout.width > layout.height ? 'landscape' : 'portrait',
    }),
  };
}
