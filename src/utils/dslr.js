import { getBackendApiUrl } from './backendApi.js';

const localAgentMessage = 'Canon EDSDK bridge belum terhubung. Pastikan CanonBridge.exe dan backend booth berjalan di mini PC.';

async function tetherRequest(path, options) {
  // The local Go backend handles the default Windows bridge or the opt-in
  // USB capture provider on Mac.
  const agentUrl = getBackendApiUrl();
  try {
    const response = await fetch(`${agentUrl}${path}`, {
      ...options,
      headers: {
        ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options?.headers || {}),
      },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(payload?.error?.message || `Request failed with status ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return payload?.data ?? payload;
  } catch (error) {
    if (error?.status === 404 || error?.status === 501) throw new Error(localAgentMessage);
    throw error;
  }
}

let pendingDslrList;

export function listDslrCameras() {
  if (!pendingDslrList) {
    pendingDslrList = tetherRequest('/api/dslr/cameras').finally(() => {
      pendingDslrList = undefined;
    });
  }
  return pendingDslrList;
}

export async function captureDslrPhoto(port, { sessionId, sessionToken, adminToken } = {}) {
  return tetherRequest('/api/dslr/capture', {
    method: 'POST',
    headers: {
      ...(sessionToken ? { 'X-Session-Token': sessionToken } : {}),
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
    },
    body: JSON.stringify({ port, sessionId }),
  });
}

export const MAC_DSLR_SELECTOR = 'gphoto2:canon-eos-1200d';

async function postMacPreview(path, port, { sessionId, sessionToken, adminToken } = {}, signal) {
  if (port !== MAC_DSLR_SELECTOR || window.location.protocol !== 'http:' || window.location.hostname !== '127.0.0.1') {
    throw new Error('Buka booth Mac lewat alamat lokal 127.0.0.1 untuk menyalakan live preview.');
  }
  const response = await fetch(path, {
    method: 'POST',
    signal,
    cache: 'no-store',
    redirect: 'error',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(sessionToken ? { 'X-Session-Token': sessionToken } : {}),
      ...(adminToken ? { Authorization: 'Bearer ' + adminToken } : {}),
    },
    body: JSON.stringify({ port, sessionId }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const error = new Error(payload?.error?.message || 'Operasi kamera USB tidak bisa dimulai.');
    error.status = response.status;
    throw error;
  }
  return response;
}

export async function readMacDslrPreview(port, credentials, signal, onFrame) {
  const response = await postMacPreview('/api/dslr/liveview', port, credentials, signal);
  if (!response.headers.get('Content-Type')?.startsWith('application/vnd.jiwalu.jpeg-stream') || !response.body) {
    throw new Error('Respons live preview Canon tidak valid.');
  }
  await consumeMacPreview(response.body.getReader(), signal, onFrame);
}

export async function focusMacPreview(port, credentials, signal) {
  const response = await postMacPreview('/api/dslr/focus-preview', port, credentials, signal);
  if (response.headers.get('X-Jiwalu-Focus') !== 'requested-lock-unverified') {
    throw new Error('Respons autofocus Canon tidak valid. Belum ada pose tersimpan.');
  }
  const frame = await response.blob();
  if (frame.type !== 'image/jpeg' || frame.size < 4 || frame.size > 2 * 1024 * 1024) {
    throw new Error('Frame baru Canon tidak valid. Belum ada pose tersimpan.');
  }
  return frame;
}

// Give the canceled stream time to reach the local server before the
// still POST. The backend still owns the USB lease and waits for the
// old process to exit, or rejects an active/competing stream.
export const MAC_STILL_HANDOFF_MS = 650;

export function waitForMacStillHandoff(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Batal', 'AbortError'));
      return;
    }
    const finish = () => {
      signal.removeEventListener('abort', cancel);
      resolve();
    };
    const cancel = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      reject(new DOMException('Batal', 'AbortError'));
    };
    const timer = setTimeout(finish, MAC_STILL_HANDOFF_MS);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export async function captureMacStill(port, credentials, signal) {
  if (!credentials?.sessionId || !credentials?.sessionToken) throw new Error('Sesi booth tidak aktif.');
  const response = await postMacPreview('/api/dslr/capture', port, credentials, signal);
  const payload = await response.json();
  const src = payload?.data?.url;
  if (typeof src !== 'string' || !src.startsWith('data:image/jpeg;base64,/9j/') || src.length > 22_369_650) {
    throw new Error('Shutter mungkin sudah berjalan, tetapi foto baru tidak bisa diverifikasi.');
  }
  return src;
}

// Four-byte big-endian length followed by one JPEG, with a zero-length
// clean window terminator. Bound per-frame memory even if a chunk is split.
export async function consumeMacPreview(reader, signal, onFrame) {
  const header = new Uint8Array(4);
  let offset = 0;
  let frame = null;
  let received = false;
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (signal.aborted) return;
      if (done) throw new Error('Live preview Canon terputus. Mulai lagi jika kamera siap.');
      let at = 0;
      while (at < value.length && !signal.aborted) {
        if (!frame) {
          const count = Math.min(4 - offset, value.length - at);
          header.set(value.subarray(at, at + count), offset);
          at += count;
          offset += count;
          if (offset < 4) break;
          const size = new DataView(header.buffer).getUint32(0, false);
          offset = 0;
          if (size === 0 && received && at === value.length) return;
          if (size < 4 || size > 2 * 1024 * 1024) throw new Error('Ukuran frame live preview Canon tidak valid.');
          frame = new Uint8Array(size);
        }
        const count = Math.min(frame.length - offset, value.length - at);
        frame.set(value.subarray(at, at + count), offset);
        at += count;
        offset += count;
        if (offset === frame.length) {
          if (frame[0] !== 0xff || frame[1] !== 0xd8) throw new Error('Frame live preview Canon bukan JPEG.');
          onFrame(new Blob([frame], { type: 'image/jpeg' }));
          received = true;
          frame = null;
          offset = 0;
        }
      }
    }
  } finally {
    try { await reader.cancel(); } catch { /* stream was already closed */ }
    reader.releaseLock();
  }
}
