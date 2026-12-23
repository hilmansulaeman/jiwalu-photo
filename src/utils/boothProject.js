import { backendRequest, getBackendApiUrl, getFramePhotoApiUrl } from './backendApi.js';
import { normalizePublishedPhotoFrames } from './customFrameConfig.js';
import { captureCountForFrame, getFrameChoices } from './boothPhotoPlan.js';

const VERSION = 1;
const BINDING_ROUTE = '/api/admin/booth-project';
const publicQuery = '/api/settings?boothContext=1';
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));

export function parseBoothProject(value) {
  if (!record(value) || value.boothProjectVersion !== VERSION || typeof value.configured !== 'boolean' ||
      !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      value.configured !== (value.revision > 0) ||
      (value.project !== null && (!value.configured || !record(value.project) ||
        typeof value.project.id !== 'string' || !value.project.id || typeof value.project.name !== 'string' || !value.project.name.trim()))) {
    throw new Error('Status proyek booth tidak valid.');
  }
  return { configured:value.configured, revision:value.revision, project:value.project };
}

async function readPublicContext({ signal, summary = false, cameraOnly = false } = {}) {
  const apiBase = getFramePhotoApiUrl();
  const response = await fetch(apiBase + (summary ? '/api/booth-project-status' : publicQuery + (cameraOnly ? '&cameraOnly=1' : '')), {signal,cache:'no-store',redirect:'error'});
  if (summary && response.status === 404) return {kind:'legacy'};
  if (!response.ok) throw new Error('Setelan booth tidak dapat dibaca.');
  const payload = typeof response.text === 'function' ? JSON.parse(await response.text()) : await response.json();
  const data = payload?.data ?? payload;
  if (!record(data)) throw new Error('Setelan booth tidak valid.');
  if (!Object.hasOwn(data,'boothProjectVersion')) {
    if (summary) throw new Error('Status proyek booth tidak valid.');
    return {kind:'legacy',data};
  }
  return {kind:'managed',data,apiBase,binding:parseBoothProject(data)};
}

export async function readBoothSummary({ signal } = {}) {
  return readPublicContext({ signal, summary:true });
}

export async function readBoothCameraSettings({ signal } = {}) {
  const context = await readPublicContext({signal,cameraOnly:true});
  if (context.kind !== 'managed' || !context.binding.configured) return null;
  if (!record(context.data.settings)) throw new Error('Setelan kamera proyek belum tersedia.');
  return { settings:context.data.settings, binding:context.binding };
}

export async function readNewBoothSession({ signal } = {}) {
  const result = await readPublicContext({signal});
  if (result.kind !== 'managed') return null;
  // Older unconfigured installs sent only the binding summary. Keep that
  // compatibility without delaying the catalog freeze on catalog-aware installs.
  if (!result.binding.configured && !Object.hasOwn(result.data, 'frames')) return null;
  if (!Array.isArray(result.data.frames) || (result.binding.configured && !record(result.data.settings))) {
    throw new Error('Setelan atau daftar frame booth belum tersedia.');
  }
  const frames = normalizePublishedPhotoFrames(result.data.frames,result.apiBase);
  if (!getFrameChoices(frames).some(captureCountForFrame)) {
    throw new Error('Belum ada frame aktif yang bisa dipakai. Minta operator mengecek Bingkai di Admin.');
  }
  // The catalog is global in either mode. An unconfigured booth still uses
  // its existing browser/device settings, not an implicit project selection.
  return {
    project:result.binding.project, revision:result.binding.revision,
    settings:result.binding.configured ? result.data.settings : undefined,
    frames, apiBase:result.binding.configured ? result.apiBase : undefined,
    trackCapturedFrame:result.data.frameChoiceVersion === 1 && result.apiBase === window.location.origin &&
      (result.binding.configured || getBackendApiUrl() === result.apiBase),
  };
}

export function canAdminControlThisBooth() {
  return getFramePhotoApiUrl() === getBackendApiUrl();
}

export async function readAdminBoothBinding(adminToken, signal) {
  if (!canAdminControlThisBooth()) throw new Error('Alamat Admin dan booth berbeda. Aktivasi tidak tersedia.');
  const data = await backendRequest(BINDING_ROUTE, adminToken, { apiBase:getFramePhotoApiUrl(), signal, cache:'no-store', redirect:'error' });
  return parseBoothProject(data);
}

export async function saveAdminBoothBinding(adminToken, binding, project, signal) {
  if (!canAdminControlThisBooth()) throw new Error('Alamat Admin dan booth berbeda. Aktivasi tidak tersedia.');
  const projectId = project?.id ?? null;
  const data = parseBoothProject(await backendRequest(BINDING_ROUTE, adminToken, {
    apiBase:getFramePhotoApiUrl(), signal, method:'PUT', cache:'no-store',redirect:'error',
    body:JSON.stringify({projectId,expectedRevision:binding.revision}),
  }));
  if (!data.configured || data.revision !== binding.revision + 1 || (data.project?.id ?? null) !== projectId) {
    throw new Error('Server belum memberi konfirmasi yang cocok. Muat ulang sebelum mencoba lagi.');
  }
  return data;
}
