import { supabase } from './supabaseClient';
import { backendRequest, getFramePhotoApiUrl } from './backendApi.js';
import { pairedCaptureCount, slotPoseIndex } from './smartFramePreset.js';

export const DEFAULT_FRAME_WIDTH = 1080;
export const DEFAULT_FRAME_HEIGHT = 1920;
const DISABLED_CUSTOM_FRAMES_KEY = 'jiwaluphoto_disabled_custom_frames';
const FRAME_USAGE_KEY = 'jiwaluphoto_frame_usage_counts';

const getFrameKey = (frame = {}) => frame.id || frame.name || frame.url || frame.frameImage || '';

export function getDisabledCustomFrameIds() {
  try {
    const raw = window.localStorage.getItem(DISABLED_CUSTOM_FRAMES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setCustomFrameDisabled(frameId, disabled = true) {
  try {
    const ids = new Set(getDisabledCustomFrameIds());
    if (disabled) {
      ids.add(frameId);
    } else {
      ids.delete(frameId);
    }
    window.localStorage.setItem(DISABLED_CUSTOM_FRAMES_KEY, JSON.stringify([...ids]));
    return true;
  } catch (err) {
    console.error('Failed to update disabled frame list', err);
    return false;
  }
}

export function getFrameUsageCounts() {
  try {
    const raw = window.localStorage.getItem(FRAME_USAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordFrameUsage(frameId) {
  if (!frameId) return false;
  try {
    const counts = getFrameUsageCounts();
    counts[frameId] = Number(counts[frameId] || 0) + 1;
    window.localStorage.setItem(FRAME_USAGE_KEY, JSON.stringify(counts));
    return true;
  } catch (err) {
    console.error('Failed to record frame usage', err);
    return false;
  }
}

export function validateFrameConfig(frame = {}) {
  const normalized = normalizeFrameConfig(frame);
  const errors = [];
  const warnings = [];

  if (!normalized.frameImage) {
    errors.push('File frame PNG tidak ditemukan.');
  }
  if (!Number.isFinite(normalized.width) || normalized.width < 100) {
    errors.push('Lebar frame tidak valid.');
  }
  if (!Number.isFinite(normalized.height) || normalized.height < 100) {
    errors.push('Tinggi frame tidak valid.');
  }
  if (!Number.isFinite(normalized.photoCount) || normalized.photoCount < 1) {
    errors.push('Jumlah foto user belum valid.');
  }
  if (!normalized.slots.length) {
    errors.push('Belum ada slot foto.');
  }

  normalized.slots.forEach((slot, index) => {
    const label = `Slot ${index + 1}`;
    if (![slot.x, slot.y, slot.width, slot.height].every(Number.isFinite)) {
      errors.push(label + ' memiliki koordinat tidak valid.');
    }
    if (slot.width < 40 || slot.height < 40) {
      errors.push(label + ' terlalu kecil.');
    }
    if (slot.x < 0 || slot.y < 0) {
      errors.push(`${label} berada di luar area frame.`);
    }
    if (slot.x + slot.width > normalized.width || slot.y + slot.height > normalized.height) {
      errors.push(`${label} melewati batas frame.`);
    }

    const sourceMatch = String(slot.source || '').match(/photo_(\d+)/);
    if (sourceMatch) {
      const sourceNumber = Number(sourceMatch[1]);
      if (sourceNumber < 1 || sourceNumber > normalized.photoCount) {
        errors.push(`${label} memakai source foto di luar jumlah foto user.`);
      }
    }
  });

  if (normalized.slots.length > normalized.photoCount) {
    warnings.push('Jumlah slot lebih banyak dari foto user. Ini boleh untuk duplikasi/manual pilih foto, tapi operator perlu cek mapping.');
  }

  const sourceNumbers = normalized.slots
    .map(slot => String(slot.source || '').match(/photo_(\d+)/))
    .filter(Boolean)
    .map(match => Number(match[1]));
  const uniqueSources = new Set(sourceNumbers);
  if (sourceNumbers.length && uniqueSources.size < Math.min(normalized.photoCount, normalized.slots.length)) {
    warnings.push('Ada source foto yang dipakai lebih dari sekali.');
  }

  return {
    isValid: errors.length === 0,
    isUsable: errors.length === 0 && normalized.active !== false,
    errors,
    warnings,
    normalized,
  };
}

export function normalizeFrameConfig(frame = {}) {
  const rawConfig = frame.frameConfig || frame.config || frame;
  const rawSlots = Array.isArray(rawConfig)
    ? rawConfig
    : Array.isArray(rawConfig.slots)
      ? rawConfig.slots
      : [];

  const normalizedSlots = rawSlots.map((slot, index) => ({
    id: slot.id || `photo${index + 1}`,
    source: slot.source || `photo_${index + 1}`,
    x: Number(slot.x || 0),
    y: Number(slot.y || 0),
    width: Number(slot.width || 0),
    height: Number(slot.height || 0),
    borderRadius: Number(slot.borderRadius || 0),
    rotate: Number(slot.rotate || 0),
    ...([90, -90].includes(Number(slot.sourceRotate)) ? { sourceRotate: Number(slot.sourceRotate) } : {}),
  })).filter((slot) => slot.width > 0 && slot.height > 0);

  const templateType = rawConfig.templateType || frame.templateType || 'strip';
  const paperSize = rawConfig.paperSize || frame.paperSize || (templateType === 'strip' ? 'strip-2x6' : '4r');
  const printMode = rawConfig.printMode || frame.printMode || (templateType === 'strip' ? 'auto' : 'same');

  return {
    frameImage: rawConfig.frameImage || rawConfig.url || frame.url || '',
    width: Number(rawConfig.width || frame.width || DEFAULT_FRAME_WIDTH),
    height: Number(rawConfig.height || frame.height || DEFAULT_FRAME_HEIGHT),
    background: rawConfig.background || frame.background || '#fffdf8',
    templateType,
    paperSize,
    orientation: rawConfig.orientation || frame.orientation || 'portrait',
    photoCount: Number(rawConfig.photoCount || frame.photoCount || frame.layoutCount || normalizedSlots.length || 3),
    layoutCount: Number(rawConfig.layoutCount || frame.layoutCount || rawConfig.photoCount || normalizedSlots.length || 3),
    printMode,
    printCopies: Number(rawConfig.printCopies || frame.printCopies || (printMode === 'auto' ? 2 : 1)),
    active: rawConfig.active !== false && frame.active !== false,
    slots: normalizedSlots,
  };
}

export async function fetchCustomFrames(options = {}) {
  const {
    includeInvalid = false,
    includeDisabled = false,
  } = options;
  
  try {
    const rawData = await backendRequest('/api/frames');
    const framesData = Array.isArray(rawData) ? rawData : rawData?.data || [];
    
    const usageCounts = getFrameUsageCounts();

    const frames = framesData.map(f => {
      let slots = null;
      try {
        if (f.slotJson) slots = JSON.parse(f.slotJson);
      } catch (e) {
        console.error('Failed to parse slots for frame:', f.name);
      }

      const normalized = normalizeFrameConfig({
        ...(Array.isArray(slots) ? { slots } : slots || {}),
        url: f.imageUrl,
        name: f.name,
        templateType: f.templateType,
        paperSize: f.paperSize,
        orientation: f.orientation,
        photoCount: f.layoutCount,
        layoutCount: f.layoutCount,
        printCopies: f.printCopies,
        active: f.active,
      });
        
      const frameData = {
        id: 'custom_' + f.id.toString(),
        name: f.name,
        url: f.imageUrl,
        category: f.category || 'Baru',
        frameImage: normalized.frameImage,
        width: normalized.width,
        height: normalized.height,
        background: normalized.background,
        templateType: normalized.templateType,
        paperSize: normalized.paperSize,
        orientation: normalized.orientation,
        photoCount: normalized.photoCount,
        layoutCount: normalized.layoutCount,
        printMode: normalized.printMode,
        printCopies: normalized.printCopies,
        active: normalized.active,
        slots: normalized.slots,
      };
      
      const validation = validateFrameConfig(frameData);
      
      return {
        ...frameData,
        disabled: !f.active,
        usageCount: usageCounts[frameData.id] || 0,
        validation,
      };
    });
    
    return frames
      .filter((frame) => {
        if (!includeDisabled && frame.disabled) return false;
        if (!includeInvalid && !frame.validation?.isUsable) return false;
        return true;
      })
      .sort((a, b) => {
        const disabledSort = Number(Boolean(a.disabled)) - Number(Boolean(b.disabled));
        if (disabledSort !== 0) return disabledSort;
        const validSort = Number(!a.validation?.isValid) - Number(!b.validation?.isValid);
        if (validSort !== 0) return validSort;
        return Number(b.usageCount || 0) - Number(a.usageCount || 0);
      });
  } catch (err) {
    console.error('Failed to fetch custom frames from Backend API', err);
    return [];
  }
}

// Frame Photo is authoritative for the customer print workflow. Unlike the
// legacy/admin helpers, this preserves dashboard order and surfaces failures.
export async function fetchPublishedPhotoFrames({ signal } = {}) {
  const apiBase = getFramePhotoApiUrl();
  const raw = await backendRequest('/api/frames', null, { apiBase, signal, cache: 'no-store', redirect: 'error' });
  return normalizePublishedPhotoFrames(raw, apiBase);
}

export function normalizePublishedPhotoFrames(raw, apiBase) {
  if (!Array.isArray(raw)) throw new Error('Daftar Frame Photo tidak valid.');
  const seen = new Set();
  const published = [];
  for (const frame of raw) {
    if (frame?.active !== true || !frame.id || seen.has(frame.id) || typeof frame.imageUrl !== 'string') continue;
    let geometry;
    try { geometry = typeof frame.slotJson === 'string' ? JSON.parse(frame.slotJson) : frame.slotJson; }
    catch { continue; }
    if (!geometry || typeof geometry !== 'object') continue;
    const physicalSlots = Array.isArray(geometry) ? geometry : geometry.slots;
    if (!Array.isArray(physicalSlots) || !physicalSlots.every(slot => slot && typeof slot === 'object' &&
        ['x', 'y', 'width', 'height'].every(key => Number.isFinite(Number(slot[key] ?? 0))) &&
        Number(slot.width) > 0 && Number(slot.height) > 0)) continue;
    const artwork = normalizeDashboardArtwork(frame.imageUrl, apiBase);
    if (!artwork) continue;
    const normalized = normalizeFrameConfig({
      ...(Array.isArray(geometry) ? { slots: geometry } : geometry),
      frameImage: artwork,
      url: artwork,
      templateType: frame.templateType || geometry.templateType,
      paperSize: frame.paperSize || geometry.paperSize,
      orientation: frame.orientation || geometry.orientation,
      photoCount: frame.layoutCount || geometry.photoCount,
      layoutCount: frame.layoutCount || geometry.layoutCount,
      printMode: frame.printMode || geometry.printMode,
      printCopies: frame.printCopies || geometry.printCopies,
      active: true,
    });
    normalized.frameImage = artwork;
    normalized.active = true;
    const paired = pairedCaptureCount(normalized.slots.length);
    // Older templates can have a stale saved pose count. Validate actual
    // geometry/art first; the paired customer plan will fit the saved groups
    // into the physical quota without changing the dashboard record.
    const validation = validateFrameConfig(paired ? {
      ...normalized, photoCount: Math.max(paired, ...normalized.slots.map((slot, index) => slotPoseIndex(slot, index) + 1)),
    } : normalized);
    if (!validation.isUsable) continue;
    seen.add(frame.id);
    published.push({ ...normalized, id: 'custom_' + frame.id, name: frame.name || 'Bingkai', url: artwork });
  }
  return published;
}

function normalizeDashboardArtwork(value, apiBase) {
  const source = value.trim();
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(source)) return source;
  try {
    const backend = /^https?:\/\//i.test(apiBase) ? new URL(apiBase) : new URL(apiBase, window.location.origin);
    const artwork = new URL(source, backend.origin);
    if (!source || !['http:', 'https:'].includes(artwork.protocol) || artwork.username || artwork.password) return '';
    const internalStorage = /^\/files\/frames\/[a-z0-9_-]+\.(?:png|jpe?g|webp|gif)$/i.test(artwork.pathname);
    if (internalStorage && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(artwork.hostname)) {
      // The kiosk can be served through its HTTPS tunnel while old saved
      // entries have the booth's historical loopback origin in imageUrl.
      return new URL(artwork.pathname + artwork.search, backend.origin).href;
    }
    return artwork.href;
  } catch {
    return '';
  }
}
