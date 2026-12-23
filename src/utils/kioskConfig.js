import { backendRequest, getBackendApiUrl } from './backendApi.js';

const STORAGE_KEY = 'potobox_kiosk_settings';
const DEVICE_PIN_KEY = 'jiwalu_device_setup_pin';

export const defaultSettings = {
  boothId: '',
  kioskName: 'Urbanmenphoto Booth',
  eventName: '',
  boothLocation: '',
  operatorName: '',
  publicFrontendUrl: '',
  publicGalleryBaseUrl: '',
  backendApiUrl: '',
  defaultCamera: 'user', // 'user' (front) or 'environment' (rear)
  cameraDeviceId: '',
  cameraDeviceLabel: '',
  mirrorCamera: true,
  // Each position is a physical camera. deviceId is supplied by the browser.
  // Camera 1 is kept compatible with the previous single-camera setup.
  cameraProfiles: [],
  idleTimeout: 60, // in seconds
  cameraTimer: 3,
  sessionTimer: 5
};

const createLegacyCameraProfiles = (settings = {}) => ([
  {
    id: 'camera-1',
    name: 'Cam 1 (Normal Angle)',
    deviceId: settings.cameraDeviceId || '',
    deviceLabel: settings.cameraDeviceLabel || '',
    captureMode: 'webcam',
    tetherPort: '',
    facingMode: settings.defaultCamera || 'user',
    mirror: settings.mirrorCamera !== false,
    enabled: true,
  },
  {
    id: 'camera-2',
    name: 'Cam 2 (Wide Angle)',
    deviceId: '',
    deviceLabel: '',
    captureMode: 'webcam',
    tetherPort: '',
    facingMode: 'environment',
    mirror: false,
    enabled: false,
  },
]);

export const normalizeCameraProfiles = (settings = {}) => {
  const source = Array.isArray(settings.cameraProfiles) && settings.cameraProfiles.length
    ? settings.cameraProfiles
    : createLegacyCameraProfiles(settings);

  return ['camera-1', 'camera-2'].map((id, index) => {
    const profile = source.find(item => item?.id === id) || source[index] || {};
    return {
      id,
      name: profile.name || (index === 0 ? 'Cam 1 (Normal Angle)' : 'Cam 2 (Wide Angle)'),
      deviceId: profile.deviceId || '',
      ...(profile.captureMode === 'webcam' && profile.useBrowserDefault === true ? { useBrowserDefault: true } : {}),
      // Older admin dropdowns saved placeholder text as if it were a camera name.
      deviceLabel: !profile.deviceId && ['Default Kamera (Depan)', 'Default Kamera (Belakang)'].includes(profile.deviceLabel)
        ? '' : profile.deviceLabel || '',
      // Allow dynamic captureMode (webcam or dslr). Defaults to dslr for compatibility.
      captureMode: profile.captureMode || 'dslr',
      tetherPort: (profile.captureMode || 'dslr') === 'dslr' ? (profile.tetherPort || '') : '',
      facingMode: profile.facingMode || (index === 0 ? settings.defaultCamera || 'user' : 'environment'),
      mirror: typeof profile.mirror === 'boolean' ? profile.mirror : index === 0 ? settings.mirrorCamera !== false : false,
      enabled: profile.enabled !== false,
    };
  });
};

const createBoothId = () => `booth-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const trimTrailingSlash = (value = '') => String(value || '').trim().replace(/\/$/, '');

export function getKioskSettings() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const settings = { ...defaultSettings, ...JSON.parse(stored) };
      return { ...settings, boothId: settings.boothId || createBoothId(), cameraProfiles: normalizeCameraProfiles(settings) };
    }
  } catch (e) {
    console.error('Failed to read kiosk settings', e);
  }
  return { ...defaultSettings, boothId: createBoothId(), cameraProfiles: normalizeCameraProfiles(defaultSettings) };
}

export function getCameraProfiles(settings = getKioskSettings()) {
  return normalizeCameraProfiles(settings).filter(profile => profile.enabled);
}

// A paid customer can open only the actual saved primary, never a
// synthesized defaults object. Camera 2 is usable only if it is the first
// explicitly present enabled profile, not as recovery from an enabled Cam 1.
export function getSavedBoothCameraProfile(snapshot) {
  let settings = snapshot;
  if (snapshot === undefined) {
    try { settings = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); }
    catch { return null; }
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const present = Array.isArray(settings.cameraProfiles) && settings.cameraProfiles.length
    ? ['camera-1', 'camera-2'].map((id, i) => {
      const raw = settings.cameraProfiles.find(profile => profile?.id === id)
        || (settings.cameraProfiles[i] && !settings.cameraProfiles[i].id ? settings.cameraProfiles[i] : null);
      return raw && typeof raw === 'object' ? { ...raw, id } : null;
    })
    : (settings.cameraDeviceId || settings.cameraDeviceLabel ? createLegacyCameraProfiles(settings) : []);
  const saved = present.find(profile => profile && profile.enabled !== false);
  if (!saved || !['dslr', 'webcam'].includes(saved.captureMode)) return null;
  if (saved.captureMode === 'dslr' && !(typeof saved.tetherPort === 'string' && saved.tetherPort.trim())) return null;
  if (saved.captureMode === 'webcam') {
    const id = typeof saved.deviceId === 'string' ? saved.deviceId : '';
    const label = typeof saved.deviceLabel === 'string' ? saved.deviceLabel.trim() : '';
    if (!id.trim() && !label && saved.useBrowserDefault !== true) return null;
    if ((id === 'default' || id === 'communications') && !label) return null;
    if ((saved.deviceId && !id) || (saved.deviceLabel && typeof saved.deviceLabel !== 'string')) return null;
  }
  // Keep the saved raw USB port (including spaces) verbatim.
  const profile = normalizeCameraProfiles({ ...settings, cameraProfiles: [saved] }).find(candidate => candidate.id === saved.id);
  if (!profile || (profile.captureMode === 'webcam' && !profile.deviceId &&
      !profile.deviceLabel && !profile.useBrowserDefault)) return null;
  return profile;
}

function prepareKioskSettings(settings) {
  const cameraProfiles = normalizeCameraProfiles(settings);
  const firstCamera = cameraProfiles[0];
  return {
    ...settings,
    cameraProfiles,
    // Preserve these legacy fields for existing kiosk configurations.
    cameraDeviceId: firstCamera.deviceId,
    cameraDeviceLabel: firstCamera.deviceLabel,
    defaultCamera: firstCamera.facingMode,
    mirrorCamera: firstCamera.mirror,
    boothId: settings.boothId || createBoothId(),
    publicFrontendUrl: trimTrailingSlash(settings.publicFrontendUrl),
    publicGalleryBaseUrl: trimTrailingSlash(settings.publicGalleryBaseUrl),
    backendApiUrl: trimTrailingSlash(settings.backendApiUrl),
  };
}

// The Device Setup PIN belongs to this browser, not an active project or
// the kiosk settings cache that a server sync may replace on reload.
export function readLocalDevicePin() {
  try {
    const local = localStorage.getItem(DEVICE_PIN_KEY);
    if (local) return local;
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')?.lockFullscreenPin || '000000';
  } catch { return '000000'; }
}
export function saveLocalDevicePin(pin) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) return false;
  try { localStorage.setItem(DEVICE_PIN_KEY, pin); return true; }
  catch { return false; }
}

export function saveKioskSettings(settings, { projectId = getActiveProjectId(), apiBase } = {}) {
  try {
    const saved = prepareKioskSettings(settings);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    saveKioskSettingsToServer(saved, projectId, apiBase);
    return true;
  } catch (e) {
    console.error('Failed to save kiosk settings', e);
    return false;
  }
}

function matchesSettingsReceipt(expected, acknowledged) {
  if (expected === acknowledged) return true;
  if (!expected || !acknowledged || typeof expected !== 'object' || typeof acknowledged !== 'object' ||
      Array.isArray(expected) !== Array.isArray(acknowledged)) return false;
  const keys = Object.keys(expected);
  return keys.length === Object.keys(acknowledged).length &&
    keys.every(key => Object.hasOwn(acknowledged,key) && matchesSettingsReceipt(expected[key], acknowledged[key]));
}

// Admin changes have one explicit destination. Do not optimistically replace
// the live booth cache or reuse the Device Setup's best-effort sync path.
export async function saveAdminKioskSettings({ settings, projectId = null, projectName, projectCover, adminToken, apiBase = getBackendApiUrl() }) {
  const saved = prepareKioskSettings(settings);
  const response = await backendRequest(
    projectId ? '/api/admin/projects/' + encodeURIComponent(projectId) : '/api/settings',
    projectId ? adminToken : null,
    {
      apiBase,
      redirect: 'error',
      method: projectId ? 'PATCH' : 'POST',
      body: JSON.stringify(projectId ? { settings: saved, name: projectName, coverImage: projectCover } : saved),
    }
  );
  const acknowledged = projectId ? response?.settings : response;
  const expectedSettings = JSON.parse(JSON.stringify(saved));
  const matchesProject = !projectId || (response?.id === projectId &&
    (typeof projectName !== 'string' || response.name === projectName.trim()) &&
    (typeof projectCover !== 'string' || (response.coverImage ?? response.cover ?? '') === projectCover));
  if (!matchesProject || !matchesSettingsReceipt(expectedSettings, acknowledged)) {
    throw new Error('Konfirmasi penyimpanan tidak lengkap. Muat ulang pengaturan sebelum mencoba lagi.');
  }
  try {
    // Editing another project must never move or overwrite the current booth.
    // Recheck after the request, since another tab can switch the project.
    if (getActiveProjectId() === projectId && getBackendApiUrl() === apiBase) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(acknowledged));
    }
    return { settings: acknowledged, project: projectId ? response : null, cacheError: false };
  } catch {
    return { settings: acknowledged, project: projectId ? response : null, cacheError: true };
  }
}

// Source/type is explicit: browser IDs and raw EDSDK ports are unrelated.
export function selectCameraDevice(settings, profileId, selection) {
  if (!selection) return settings;
  return {
    ...settings,
    cameraProfiles: settings.cameraProfiles.map(profile => profile.id !== profileId ? profile : {
      ...profile,
      captureMode: selection.kind === 'dslr' ? 'dslr' : 'webcam',
      useBrowserDefault: selection.kind === 'default',
      deviceId: selection.kind === 'webcam' ? selection.deviceId : '',
      deviceLabel: selection.label || '',
      tetherPort: selection.kind === 'dslr' ? selection.port : '',
    }),
  };
}

export function applyRecoveredWebcam(settings, previous, resolved) {
  if (!resolved?.recovered || !resolved.deviceId || !resolved.deviceLabel || !previous?.id) return settings;
  const current = settings.cameraProfiles.find(profile => profile.id === previous.id);
  if (!current || current.captureMode !== 'webcam' || current.deviceId !== previous.deviceId
    || current.deviceLabel !== previous.deviceLabel) return settings;
  return selectCameraDevice(settings, current.id, {
    kind: 'webcam',
    deviceId: resolved.deviceId,
    label: resolved.deviceLabel,
  });
}

export function persistRecoveredWebcam(previous, resolved, projectId) {
  if (!resolved?.recovered || projectId !== getActiveProjectId()) return;
  const settings = getKioskSettings();
  const updated = applyRecoveredWebcam(settings, previous, resolved);
  if (updated !== settings) saveKioskSettings(updated);
}

export function getPublicGalleryBaseUrl(settings = getKioskSettings()) {
  const configured = trimTrailingSlash(settings.publicGalleryBaseUrl || settings.publicFrontendUrl);
  if (configured) return configured;
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function getConfiguredBackendApiUrl(fallback = '') {
  const configured = trimTrailingSlash(getKioskSettings().backendApiUrl);
  return configured || trimTrailingSlash(fallback);
}


export function getActiveProjectId() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('jiwaluphoto_kiosk_project_id') || null;
}

export function setActiveProjectId(id) {
  if (typeof window === 'undefined') return;
  if (id) {
    localStorage.setItem('jiwaluphoto_kiosk_project_id', id);
  } else {
    localStorage.removeItem('jiwaluphoto_kiosk_project_id');
  }
}

export async function syncKioskSettings() {
  try {
    const projectId = getActiveProjectId();
    const t = Date.now();
    const url = projectId ? `${getBackendApiUrl()}/api/settings?projectId=${projectId}&t=${t}` : `${getBackendApiUrl()}/api/settings?t=${t}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) {
      const text = await res.text();
      try {
        const json = JSON.parse(text);
        if (json && json.data && Object.keys(json.data).length > 0) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(json.data));
        }
      } catch (e) {
        console.warn('API returned invalid JSON:', text.substring(0, 100));
      }
    }
  } catch (err) {
    console.error('Failed to sync settings from server', err);
  }
}

export async function saveKioskSettingsToServer(settings, projectId = getActiveProjectId(), apiBase = getBackendApiUrl()) {
  try {
    const url = projectId ? `${apiBase}/api/settings?projectId=${encodeURIComponent(projectId)}` : `${apiBase}/api/settings`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    if (!res.ok) throw new Error('Failed to save to server');
  } catch (err) {
    console.error(err);
  }
}
