// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AdminDashboard from '../src/components/AdminDashboard.jsx';

vi.mock('../src/utils/supabaseClient', () => ({ supabase: null }));

const browserCamera = { kind: 'videoinput', deviceId: 'mock-webcam-id', label: 'Mock webcam' };
const secondWebcam = { kind: 'videoinput', deviceId: 'other-webcam-id', label: 'Other webcam' };
const rawPort = ' fixture/Camera#1 ';
const webcamProfile = {
  id: 'camera-1', captureMode: 'webcam', deviceId: browserCamera.deviceId,
  deviceLabel: browserCamera.label, enabled: true,
};
const dslrProfile = { id: 'camera-2', captureMode: 'dslr', tetherPort: rawPort, enabled: true };

let root;
let host;
let getUserMedia;
let enumerateDevices;
let fetchMock;
let originalMediaDevices;
const makeStream = () => {
  const track = {
    label: browserCamera.label,
    readyState: 'live',
    getSettings: () => ({ deviceId: browserCamera.deviceId }),
    stop: vi.fn(),
  };
  return { track, stream: { getVideoTracks: () => [track], getTracks: () => [track] } };
};
const deferred = () => {
  let resolve;
  const promise = new Promise(resolvePromise => { resolve = resolvePromise; });
  return { promise, resolve };
};

beforeEach(() => {
  const storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  });
  localStorage.setItem('urbanmenphoto_admin_token', 'synthetic-test-session');
  localStorage.setItem('urbanmenphoto_admin_user', JSON.stringify({ role: 'owner', email: 'test@example.invalid' }));
  originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  getUserMedia = vi.fn().mockRejectedValue(new Error('Unexpected camera activation'));
  enumerateDevices = vi.fn().mockResolvedValue([browserCamera, secondWebcam]);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true, value: { getUserMedia, enumerateDevices },
  });
  fetchMock = vi.fn(async rawURL => {
    const path = new URL(rawURL, window.location.origin).pathname;
    let data;
    if (path === '/api/admin/auth/me') data = { role: 'owner', email: 'test@example.invalid' };
    else if (path === '/api/admin/sessions' || path === '/api/admin/payments') data = [];
    else if (path === '/api/settings') data = JSON.parse(localStorage.getItem('potobox_kiosk_settings'));
    else if (path === '/health') data = { ok: true };
    else if (path === '/api/dslr/cameras') data = [{ model: 'Mock Canon', port: rawPort }];
    else throw new Error(`Unexpected request: ${path}`);
    return { ok: true, status: 200, json: async () => ({ data }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});

afterEach(async () => {
  if (root) {
    await act(async () => root.unmount());
    host.remove();
    root = host = null;
  }
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else delete navigator.mediaDevices;
  window.history.replaceState({}, '', '/');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function showAdmin(path, profiles) {
  window.history.replaceState({}, '', path);
  localStorage.setItem('potobox_kiosk_settings', JSON.stringify({ boothId: 'fixture', cameraProfiles: profiles }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<AdminDashboard />));
}

function findByText(selector, text) {
  return [...host.querySelectorAll(selector)].find(element => element.textContent.trim() === text);
}

function bridgeChecked() {
  return fetchMock.mock.calls.some(([rawURL]) => new URL(rawURL, window.location.origin).pathname === '/api/dslr/cameras');
}

describe('Admin camera preview', () => {
  it.each(['device', 'mode', 'disabled'])('releases the active stream when the previewed position changes: %s', async change => {
    const camera = makeStream();
    getUserMedia.mockResolvedValueOnce(camera.stream);
    await showAdmin('/admin/kiosk', [webcamProfile, { ...dslrProfile, enabled: false }]);
    await act(async () => findByText('button', 'Test Kamera 1').click());
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(camera.track.stop).not.toHaveBeenCalled();

    await act(async () => {
      if (change === 'disabled') {
        findByText('label', 'Aktifkan pilihan posisi ini').querySelector('input').click();
      } else {
        const dropdown = [...host.querySelectorAll('select')].find(select =>
          select.value === (change === 'mode' ? 'webcam' : browserCamera.deviceId));
        dropdown.value = change === 'mode' ? 'dslr' : secondWebcam.deviceId;
        dropdown.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(camera.track.stop).toHaveBeenCalledOnce();
    expect(host.querySelector('video')).toBeNull();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it('issues only one DSLR test capture for a same-tick double click', async () => {
    const pending = deferred();
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, options) => url.includes('/api/dslr/capture') ? pending.promise : fallback(url, options));
    await showAdmin('/admin/kiosk', [{ ...dslrProfile, id: 'camera-1' }]);
    const test = findByText('button', 'Test Kamera 1');
    await act(async () => { test.click(); test.click(); });
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('/api/dslr/capture'))).toHaveLength(1);
    await act(async () => pending.resolve({ ok: true, json: async () => ({ data: { url: 'mock.jpg' } }) }));
    expect(host.textContent).toContain('berhasil diambil');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('discards a stream that resolves after its position was disabled', async () => {
    const camera = makeStream();
    const pending = deferred();
    getUserMedia.mockReturnValueOnce(pending.promise);
    await showAdmin('/admin/kiosk', [webcamProfile, { ...dslrProfile, enabled: false }]);
    await act(async () => findByText('button', 'Test Kamera 1').click());
    await act(async () => findByText('label', 'Aktifkan pilihan posisi ini').querySelector('input').click());
    await act(async () => pending.resolve(camera.stream));
    expect(camera.track.stop).toHaveBeenCalledOnce();
    expect(host.querySelector('video')).toBeNull();
  });
});

describe('Booth Health camera diagnostics', () => {
  it('checks a webcam in the browser without opening media or contacting an inactive DSLR bridge', async () => {
    await showAdmin('/admin/booth_health', [webcamProfile, { ...dslrProfile, enabled: false }]);
    expect(host.textContent).toContain('Webcam browser');
    expect(host.textContent).toContain('1 dari 1 posisi webcam terdeteksi di daftar browser');
    expect(host.textContent).not.toContain('Canon DSLR (EDSDK)');
    expect(bridgeChecked()).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('uses the exact port only for the active DSLR and reports a missing webcam independently', async () => {
    await showAdmin('/admin/booth_health', [{ ...webcamProfile, deviceId: 'missing' }, dslrProfile]);
    expect(bridgeChecked()).toBe(true);
    expect(host.textContent).toContain('1 dari 1 posisi DSLR terdeteksi');
    expect(host.textContent).toContain('1 posisi webcam belum terlihat');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('does not probe either device path when all positions are disabled', async () => {
    await showAdmin('/admin/booth_health', [{ ...webcamProfile, enabled: false }, { ...dslrProfile, enabled: false }]);
    expect(host.textContent).toContain('Tidak ada posisi kamera aktif');
    expect(bridgeChecked()).toBe(false);
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
