import { pairedCaptureCount, slotPoseIndex } from './smartFramePreset.js';

export const BOOTH_PHOTO_EFFECTS = [
  { id: 'ORIGINAL', name: 'Original' }, { id: 'B&W', name: 'Hitam putih' },
  { id: 'WARM', name: 'Hangat' }, { id: 'VINTAGE', name: 'Vintage' },
  { id: 'COOL', name: 'Dingin' },
];

export function getFrameChoices(customFrames) {
  return customFrames.filter(frame => frame?.id && frame.slots?.length).map(frame => {
    const count = frame.slots.length;
    const paired = pairedCaptureCount(count);
    const raw = frame.slots.map((slot, index) => {
      const source = slotPoseIndex(slot, index);
      return Number.isSafeInteger(source) && source >= 0 ? source : index;
    });
    // Keep authored group relationships where possible. Compact sparse IDs
    // and fold older oversubscribed layouts into this session's exact quota.
    const byRawPose = paired
      ? new Map([...new Set(raw)].sort((a, b) => a - b).map((id, index) => [id, index % paired]))
      : null;
    const defaults = byRawPose ? raw.map(id => byRawPose.get(id)) : raw;
    const grouped = new Map();
    defaults.forEach((id, index) => {
      if (!grouped.has(id)) grouped.set(id, {id, slots: []});
      grouped.get(id).slots.push(index);
    });
    const groups = [...grouped.values()];
    if (paired) groups.sort((a, b) => a.id - b.id);
    const required = groups.length;
    // This copy is pinned for the customer session. The dashboard record is
    // never rewritten and authored dimensions, art and per-slot rotation stay intact.
    const custom = paired ? {
      ...frame, photoCount: paired, layoutCount: paired,
      slots: frame.slots.map((slot, index) => ({ ...slot, source: 'photo_' + (defaults[index] + 1) })),
    } : frame;
    return {
      id: frame.id,
      name: frame.name,
      frameId: frame.id,
      layoutId: 'custom-' + frame.slots.length,
      paperSizeId: frame.paperSize,
      count,
      note: count + ' kotak · ' + required + ' pose',
      defaults,
      groups,
      required,
      custom,
    };
  });
}

export function captureCountForFrame(frame) {
  const groups = frame?.required;
  if (!Number.isInteger(groups) || groups < 1 || groups > 6) return null;
  return pairedCaptureCount(frame.count) || (groups === 6 ? 6 : 5);
}

export function fillPhotoSlots(slotCount, photoCount, previous = [], defaults) {
  return Array.from({ length: slotCount }, (_, index) => {
    const chosen = previous[index];
    const original = defaults?.[index] ?? index;
    return Number.isInteger(chosen) && chosen >= 0 && chosen < photoCount
      ? chosen : original >= 0 && original < photoCount ? original : null;
  });
}


export function fillGroupPhotos(groups, photoCount, previous = []) {
  // Retain valid manual choices before filling gaps so a later group's
  // explicit assignment is never stolen by an earlier group's default.
  const used = new Set();
  const chosen = Array.from({ length: groups.length }, (_, index) => {
    const pose = previous[index];
    if (!Number.isInteger(pose) || pose < 0 || pose >= photoCount || used.has(pose)) return null;
    used.add(pose);
    return pose;
  });
  let firstUnused = 0;
  return chosen.map(pose => {
    if (pose !== null) return pose;
    while (used.has(firstUnused)) firstUnused++;
    if (firstUnused >= photoCount) return null;
    used.add(firstUnused);
    return firstUnused++;
  });
}

export function chooseGroupPhoto(assigned, groupIndex, pose, photoCount) {
  if (!Number.isInteger(groupIndex) || groupIndex < 0 || groupIndex >= assigned.length ||
      !Number.isInteger(pose) || pose < 0 || pose >= photoCount || assigned[groupIndex] === pose) return assigned;
  const next = [...assigned];
  const other = next.indexOf(pose);
  if (other >= 0) next[other] = next[groupIndex];
  next[groupIndex] = pose;
  return next;
}

export function photosForFrameSlots(frame, choices) {
  const byGroup = new Map(frame.groups.map((group, index) => [group.id, choices[index]]));
  return frame.defaults.map(groupId => byGroup.get(groupId) ?? null);
}

export function makePrintPlan(frame, assignment, photos, effect, slotCrops = [], { mirrorPhoto = false } = {}) {
  const usedPhotos = [];
  const remap = new Map();
  const slotState = assignment.map((photoIdx, slotIndex) => {
    if (!photos[photoIdx]) return { photoIdx: null, filter: effect };
    if (!remap.has(photoIdx)) {
      remap.set(photoIdx, usedPhotos.length);
      usedPhotos.push(photos[photoIdx]);
    }
    return {
      photoIdx: remap.get(photoIdx), filter: effect,
      ...(slotCrops[slotIndex] ? { crop: slotCrops[slotIndex] } : {}),
      ...(mirrorPhoto ? { mirrorPhoto: true } : {}),
    };
  });
  return {
    photos: usedPhotos,
    slotState,
    frameId: frame.frameId,
    frameConfig: frame.custom,
    requireCustomArtwork: Boolean(frame.custom),
    portablePhotoEffects: true,
    modeId: frame.layoutId,
    paperSizeId: frame.paperSizeId,
    filterId: 'normal',
    mimeType: 'image/jpeg',
  };
}
