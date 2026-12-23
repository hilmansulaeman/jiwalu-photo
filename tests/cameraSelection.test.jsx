// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CameraView from '../src/components/CameraView.jsx';
import DeviceSetupModal from '../src/components/DeviceSetupModal.jsx';
import { getCameraStreamForProfile } from '../src/utils/camera.js';
import { captureDslrPhoto, listDslrCameras } from '../src/utils/dslr.js';
import { getKioskSettings, getSavedBoothCameraProfile, persistRecoveredWebcam, readLocalDevicePin, saveLocalDevicePin } from '../src/utils/kioskConfig.js';
import { installShutterAudioMock } from './shutterAudioMock.js';

const profile = { id: 'camera-1', captureMode: 'webcam', deviceId: 'old-id', deviceLabel: 'EOS Webcam Utility' };
const rawPort = ' device/Camera#1? slot=2 ';
const browserCamera = (deviceId, label) => ({ kind: 'videoinput', deviceId, label });
const makeStream = (deviceId, label) => {
  const track = { label, readyState: 'live', getSettings: () => ({ deviceId }), stop: vi.fn() };
  return { track, stream: { getVideoTracks: () => [track], getTracks: () => [track] } };
};
const notFound = () => new DOMException('Gone', 'NotFoundError');
const cameraRequests = spy => spy.mock.calls.map(([options]) => options.video.deviceId?.exact ?? '(default)');

let getUserMedia;
let enumerateDevices;
let fetchMock;
let host;
let root;
let originalDevices;

beforeEach(() => {
  getUserMedia = vi.fn().mockRejectedValue(notFound());
  enumerateDevices = vi.fn().mockResolvedValue([]);
  originalDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia, enumerateDevices } });
  const storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  });
  fetchMock = vi.fn(async (url) => {
    if (url.includes('/api/booth-project-status')) return { ok:false,status:404 };
    if (url.includes('/api/projects')) return { ok: true, json: async () => ({ data: [] }) };
    if (url.includes('/api/dslr/cameras')) return { ok: true, json: async () => ({ data: [{ model: 'Canon EOS', port: rawPort }] }) };
    if (url.includes('/api/dslr/capture')) return { ok: true, json: async () => ({ data: { url: 'mock.jpg' } }) };
    if (url.includes('/api/settings')) return { ok: true };
    throw new Error('Unexpected fetch in test');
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
  if (originalDevices) Object.defineProperty(navigator, 'mediaDevices', originalDevices);
  else delete navigator.mediaDevices;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setCameraSettings(...profiles) {
  localStorage.setItem('potobox_kiosk_settings', JSON.stringify({ boothId: 'mock-booth', cameraProfiles: profiles }));
}

async function render(element) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => root.render(element));
}

describe('saved primary in a paid booth', () => {
  const paid = { id: 'ordinary-paid-fixture', customerToken: 'paid-fixture' };
  const canonProfile = { id: 'camera-1', captureMode: 'dslr', tetherPort: rawPort };
  const second = { id: 'camera-2', captureMode: 'webcam', deviceId: 'mac', deviceLabel: 'FaceTime HD Camera' };

  it('never invents a default webcam for empty, placeholder, or invalid primary settings', async () => {
    expect(getSavedBoothCameraProfile()).toBeNull();
    setCameraSettings({ id: 'camera-1', captureMode: 'webcam', deviceId: '', deviceLabel: 'Default Kamera (Depan)' }, second);
    expect(getSavedBoothCameraProfile()).toBeNull();
    await render(<CameraView backendSession={paid} />);
    expect(host.textContent).toContain('Kamera utama belum dikonfigurasi');
    expect(host.textContent).toContain('Device Setup');
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    setCameraSettings({ ...canonProfile, tetherPort: '' }, second);
    expect(getSavedBoothCameraProfile()).toBeNull();
    setCameraSettings({ ...canonProfile, enabled: false }, second);
    expect(getSavedBoothCameraProfile()).toMatchObject(second);
  });

  it('uses the exact DSLR primary and does not attempt a healthy secondary on failure or Retry', async () => {
    setCameraSettings(second, canonProfile);
    expect(getSavedBoothCameraProfile().tetherPort).toBe(rawPort);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: [{ model: 'Other DSLR', port: 'wrong USB' }] }) });
    await render(<CameraView backendSession={paid} />);
    expect(host.textContent).toContain('Kamera utama tidak terdeteksi');
    expect(host.querySelector('[aria-label="Ambil foto"]')).toBeNull();
    const retry = [...host.querySelectorAll('button')].find(control => control.textContent === 'Cek ulang koneksi');
    await act(async () => retry.click());
    expect(fetchMock.mock.calls.map(([url]) => new URL(url, window.location.origin).pathname)).toEqual(['/api/dslr/cameras', '/api/dslr/cameras']);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(enumerateDevices).not.toHaveBeenCalled();
  });

  it('retains legacy physical ID and requires an explicit Device Setup choice for browser default', async () => {
    localStorage.setItem('potobox_kiosk_settings', JSON.stringify({ cameraDeviceId: 'legacy-exact' }));
    expect(getSavedBoothCameraProfile()?.deviceId).toBe('legacy-exact');
    localStorage.removeItem('potobox_kiosk_settings');
    await render(<DeviceSetupModal onClose={() => {}} />);
    const select = host.querySelector('[aria-label="Kamera utama"]');
    expect(select.value).toBe('');
    await act(async () => {
      select.value = 'default-webcam';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === 'Save').click());
    expect(getSavedBoothCameraProfile()).toMatchObject({ captureMode: 'webcam', deviceId: '', useBrowserDefault: true });
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe('webcam device identity', () => {
  it('opens the exact saved ID and never enumerates if it is verified', async () => {
    const selected = makeStream('old-id', 'EOS Webcam Utility');
    getUserMedia.mockResolvedValueOnce(selected.stream);
    await expect(getCameraStreamForProfile(profile)).resolves.toMatchObject({ deviceId: 'old-id', recovered: false });
    expect(cameraRequests(getUserMedia)).toEqual(['old-id']);
    expect(enumerateDevices).not.toHaveBeenCalled();
  });

  it('keeps the exact physical ID when its display label changes', async () => {
    getUserMedia.mockResolvedValueOnce(makeStream('old-id', 'Renamed EOS camera').stream);
    await expect(getCameraStreamForProfile(profile)).resolves.toMatchObject({ deviceId: 'old-id', recovered: false });
    expect(cameraRequests(getUserMedia)).toEqual(['old-id']);
  });

  it('does not open a saved browser alias as though it were a physical camera', async () => {
    enumerateDevices.mockResolvedValueOnce([browserCamera('default', 'Camera alias'), browserCamera('mac', 'FaceTime HD Camera')]);
    await expect(getCameraStreamForProfile({ ...profile, deviceId: 'default' })).rejects.toThrow(/tidak tersedia/);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('recovers one exact normalized label with a verified new ID, then persists only that profile', async () => {
    const selected = makeStream('rotated', 'EOS Webcam Utility');
    const other = { id: 'camera-2', captureMode: 'dslr', tetherPort: rawPort };
    setCameraSettings(profile, other);
    enumerateDevices.mockResolvedValueOnce([browserCamera('mac', 'FaceTime HD Camera'), browserCamera('rotated', ' EOS  Webcam Utility ')]);
    getUserMedia.mockRejectedValueOnce(notFound()).mockResolvedValueOnce(selected.stream);
    const resolved = await getCameraStreamForProfile(profile);
    expect(resolved).toMatchObject({ recovered: true, deviceId: 'rotated' });
    persistRecoveredWebcam(profile, resolved, null);
    expect(getKioskSettings().cameraProfiles).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'camera-1', deviceId: 'rotated', deviceLabel: 'EOS Webcam Utility' }),
      expect.objectContaining(other),
    ]));
    expect(cameraRequests(getUserMedia)).toEqual(['old-id', 'rotated']);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    [browserCamera('mac', 'FaceTime HD Camera')],
    [browserCamera('one', 'EOS Webcam Utility'), browserCamera('two', ' EOS Webcam Utility ')],
    [browserCamera('default', 'EOS Webcam Utility')],
    [browserCamera('anonymous', '')],
  ])('never requests a replacement for an unavailable or ambiguous configuration %#', async (...devices) => {
    enumerateDevices.mockResolvedValueOnce(devices);
    await expect(getCameraStreamForProfile(profile)).rejects.toThrow(/tidak tersedia/);
    expect(cameraRequests(getUserMedia)).toEqual(['old-id']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['NotAllowedError', 'NotReadableError'])('does not switch devices on %s', async name => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Blocked', name));
    await expect(getCameraStreamForProfile(profile)).rejects.toThrow(/Izin kamera|tidak dapat dibuka/);
    expect(cameraRequests(getUserMedia)).toEqual(['old-id']);
    expect(enumerateDevices).not.toHaveBeenCalled();
  });

  it('stops streams that resolve to a different device or cannot verify a recovered ID', async () => {
    const wrong = makeStream('mac', 'FaceTime HD Camera');
    const unverified = makeStream(undefined, 'EOS Webcam Utility');
    getUserMedia.mockResolvedValueOnce(wrong.stream).mockResolvedValueOnce(unverified.stream);
    enumerateDevices.mockResolvedValueOnce([browserCamera('rotated', 'EOS Webcam Utility')]);
    await expect(getCameraStreamForProfile(profile)).rejects.toThrow(/tidak tersedia/);
    expect(wrong.track.stop).toHaveBeenCalledOnce();
    expect(unverified.track.stop).toHaveBeenCalledOnce();
    expect(cameraRequests(getUserMedia)).toEqual(['old-id', 'rotated']);
  });

  it('does not open the default with a saved label but no ID', async () => {
    enumerateDevices.mockResolvedValueOnce([browserCamera('mac', 'FaceTime HD Camera')]);
    await expect(getCameraStreamForProfile({ ...profile, deviceId: '' })).rejects.toThrow(/tidak tersedia/);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('allows the default when no camera is configured, without recording a recovery', async () => {
    const webcam = makeStream('mac', 'FaceTime HD Camera');
    getUserMedia.mockResolvedValueOnce(webcam.stream);
    const resolved = await getCameraStreamForProfile({ id: 'camera-1', facingMode: 'environment' });
    expect(resolved).toMatchObject({ recovered: false, deviceId: 'mac' });
    expect(getUserMedia.mock.calls[0][0].video.facingMode).toEqual({ ideal: 'environment' });
    expect(cameraRequests(getUserMedia)).toEqual(['(default)']);
  });

  it('does not overwrite an operator selection made before recovery completes', () => {
    setCameraSettings({ ...profile, deviceId: 'new-operator-choice', deviceLabel: 'New camera' });
    persistRecoveredWebcam(profile, { recovered: true, deviceId: 'rotated', deviceLabel: 'EOS Webcam Utility' }, null);
    expect(getKioskSettings().cameraProfiles[0].deviceId).toBe('new-operator-choice');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Device Setup and booth', () => {
  it('keeps a missing configured camera visible, explains the failure and retries only that device', async () => {
    setCameraSettings(profile);
    enumerateDevices.mockResolvedValue([browserCamera('mac', 'FaceTime HD Camera')]);
    await render(<DeviceSetupModal onClose={() => {}} />);
    expect(host.querySelector('[role="alert"]').textContent).toMatch(/Kamera yang dipilih tidak tersedia/);
    expect(host.querySelector('[aria-label="Kamera utama"]').value).toBe('webcam:old-id');
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent.includes('Coba lagi'));
    await act(async () => retry.click());
    expect(cameraRequests(getUserMedia)).toEqual(['old-id', 'old-id']);
    expect(getKioskSettings().cameraProfiles[0].deviceId).toBe('old-id');
    expect(fetchMock.mock.calls.some(([, request]) => request?.method === 'POST')).toBe(false);
  });

  it('distinguishes a DSLR port from an identical webcam ID and carries the exact port through save and booth', async () => {
    setCameraSettings(profile, { id: 'camera-2', captureMode: 'dslr', tetherPort: 'other', enabled: false });
    enumerateDevices.mockResolvedValue([browserCamera(rawPort, 'Other browser camera')]);
    await render(<DeviceSetupModal onClose={() => {}} />);
    const select = host.querySelector('[aria-label="Kamera utama"]');
    expect([...select.options].map(option => option.value)).toContain(`webcam:${rawPort}`);
    await act(async () => {
      select.value = `dslr:${rawPort}`;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === 'Save').click());
    expect(getKioskSettings().cameraProfiles).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'camera-1', captureMode: 'dslr', deviceId: '', tetherPort: rawPort }),
      expect.objectContaining({ id: 'camera-2', captureMode: 'dslr', tetherPort: 'other', enabled: false }),
    ]));
    const settingsPost = fetchMock.mock.calls.find(([url, request]) => url.includes('/api/settings') && request?.method === 'POST');
    expect(JSON.parse(settingsPost[1].body).cameraProfiles[0].tetherPort).toBe(rawPort);
    await render(<CameraView backendSession={{ id: 'mock', customerToken: 'fixture' }} onFinishSession={() => {}} />);
    expect(host.textContent).not.toContain('PILIH KAMERA');
    expect(host.textContent).toContain('DSLR terdeteksi');
    expect(host.textContent).not.toContain('Port DSLR belum dipilih');
    expect(host.textContent).not.toContain('DSLR tidak terdeteksi.');
    expect(cameraRequests(getUserMedia)).toEqual(['old-id']);
    await captureDslrPhoto(getKioskSettings().cameraProfiles[0].tetherPort);
    const capture = fetchMock.mock.calls.find(([url]) => url.includes('/api/dslr/capture'));
    expect(JSON.parse(capture[1].body)).toEqual({ port: rawPort });
  });
});

describe('DSLR capture coordination', () => {
  it('shares concurrent read-only lists, without caching lists after they finish', async () => {
    const a = listDslrCameras();
    const b = listDslrCameras();
    expect(a).toBe(b);
    expect(await a).toEqual([{ model: 'Canon EOS', port: rawPort }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await listDslrCameras();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not replay a legacy DSLR busy shutter on a double click or connection check', async () => {
    const audio = installShutterAudioMock(vi);
    const selected = rawPort;
    localStorage.setItem('potobox_kiosk_settings', JSON.stringify({
      boothId: 'mock-booth', cameraTimer: 0, cameraProfiles: [{ id: 'camera-1', captureMode: 'dslr', tetherPort: selected }],
    }));
    let finishCapture;
    const captureResult = new Promise(resolve => { finishCapture = resolve; });
    fetchMock.mockImplementation((url) => {
      if (url.includes('/api/dslr/cameras')) {
        return Promise.resolve({ ok: true, json: async () => ({ data: [{ model: 'Canon EOS 1200D', port: selected }] }) });
      }
      if (url.includes('/api/dslr/capture')) return captureResult;
      throw new Error('Unexpected fetch in test');
    });
    await render(<CameraView onFinishSession={() => {}} backendSession={{ id: 'mock', customerToken: 'fixture' }} />);
    expect(host.textContent).not.toContain('PILIH KAMERA');
    const shutter = host.querySelector('[aria-label="Ambil foto"]');
    const shutterCount = () => fetchMock.mock.calls.filter(([url]) => url.includes('/api/dslr/capture')).length;
    await act(async () => { shutter.click(); shutter.click(); });
    expect(shutterCount()).toBe(1);
    await act(async () => finishCapture({
      ok: false, status: 503, json: async () => ({ error: { message: 'Bodi Canon melaporkan sedang sibuk.' } }),
    }));
    expect(host.textContent).toContain('Bodi Canon melaporkan sedang sibuk.');
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Cek ulang koneksi');
    await act(async () => retry.click());
    expect(shutterCount()).toBe(1);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(audio.starts).not.toHaveBeenCalled();
  });
});


describe('Shutter sound for supported legacy photo poses', () => {
  it('sounds exactly once when the established DSLR route accepts a photo, never at click or request', async () => {
    const audio = installShutterAudioMock(vi);
    localStorage.setItem('potobox_kiosk_settings', JSON.stringify({
      cameraTimer: 0, cameraProfiles: [{ id: 'camera-1', captureMode: 'dslr', tetherPort: rawPort }],
    }));
    let finish;
    fetchMock.mockImplementation(url => {
      if (url.includes('/api/dslr/cameras')) return Promise.resolve({
        ok: true, json: async () => ({ data: [{ model: 'Canon EOS', port: rawPort }] }),
      });
      if (url.includes('/api/dslr/capture')) return new Promise(resolve => { finish = resolve; });
      throw new Error('Unexpected mocked request');
    });
    await render(<CameraView backendSession={{ id: 'mock', customerToken: 'fixture' }} poseLimit={1} onFinishSession={() => {}} />);
    expect(host.textContent).not.toContain('PILIH KAMERA');
    const shutter = host.querySelector('[aria-label="Ambil foto"]');
    await act(async () => { shutter.click(); shutter.click(); });
    expect(audio.resumeCall).toHaveBeenCalledOnce();
    expect(audio.starts).not.toHaveBeenCalled();
    await act(async () => finish({ ok: true, json: async () => ({ data: { url: 'fixture.jpg' } }) }));
    expect(host.querySelector('img[alt="Shot 1"]').getAttribute('src')).toBe('fixture.jpg');
    expect(audio.starts).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('/api/dslr/capture'))).toHaveLength(1);
  });

  it('sounds once after the webcam burst becomes one accepted pose, never during its eight frames', async () => {
    const audio = installShutterAudioMock(vi);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    });
    const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/2Q==');
    getUserMedia.mockImplementation(async () => makeStream(profile.deviceId, profile.deviceLabel).stream);
    localStorage.setItem('potobox_kiosk_settings', JSON.stringify({ cameraTimer: 0, cameraProfiles: [profile] }));
    vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout','setInterval','clearInterval'] });
    try {
      await render(<CameraView backendSession={{ id: 'mock', customerToken: 'fixture' }} poseLimit={1} onFinishSession={() => {}} />);
      expect(host.textContent).not.toContain('PILIH KAMERA');
      const shutter = host.querySelector('[aria-label="Ambil foto"]');
      await act(async () => shutter.click());
      expect(audio.resumeCall).toHaveBeenCalledOnce();
      expect(audio.starts).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTimeAsync(1050));
      expect(encode).toHaveBeenCalledTimes(7);
      expect(audio.starts).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTimeAsync(150));
      expect(encode).toHaveBeenCalledTimes(8);
      expect(host.querySelector('img[alt="Shot 1"]')).not.toBeNull();
      expect(audio.starts).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
});


it('retains the browser-only PIN across a later device settings cache sync', () => {
  localStorage.setItem('potobox_kiosk_settings',JSON.stringify({lockFullscreenPin:'123456',cameraDeviceId:'legacy'}));
  expect(readLocalDevicePin()).toBe('123456');
  expect(saveLocalDevicePin('345678')).toBe(true);
  localStorage.setItem('potobox_kiosk_settings',JSON.stringify({lockFullscreenPin:'123456',cameraDeviceId:'different'}));
  expect(readLocalDevicePin()).toBe('345678');
  expect(getKioskSettings().cameraDeviceId).toBe('different');
  expect(fetchMock).not.toHaveBeenCalled();
});


it('does not open an old cached camera in a managed project, and uses only true global camera after explicit global scope', async () => {
  setCameraSettings(profile);
  const fallback=fetchMock.getMockImplementation();
  let project={id:'beta',name:'Proyek Beta'};
  fetchMock.mockImplementation((url,options) => {
    const destination=new URL(url,window.location.origin);
    if(destination.pathname==='/api/booth-project-status') return Promise.resolve({
      ok:true,status:200,json:async()=>({data:{boothProjectVersion:1,configured:true,revision:2,project}}),
    });
    if(destination.pathname==='/api/settings' && options?.method !== 'POST') return Promise.resolve({
      ok:true,status:200,json:async()=>({data:{cameraDeviceId:'current-global',cameraDeviceLabel:'Global Device'}}),
    });
    return fallback(url,options);
  });
  await render(<DeviceSetupModal key="beta" onClose={() => {}} />);
  expect(host.textContent).toContain('Proyek Beta');
  expect(host.querySelector('[aria-label="Kamera utama"]')).toBeNull();
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.every(([url])=>!url.includes('/api/dslr/'))).toBe(true);
  project=null;
  localStorage.setItem('jiwaluphoto_kiosk_project_id','stale-legacy');
  await render(<DeviceSetupModal key="global" onClose={() => {}} />);
  expect(cameraRequests(getUserMedia)).toEqual(['current-global']);
  const save=[...host.querySelectorAll('button')].find(button=>button.textContent==='Save');
  await act(async()=>save.click());
  const post=fetchMock.mock.calls.find(([,opts])=>opts?.method==='POST');
  expect(new URL(post[0]).search).toBe('');
  expect(JSON.parse(post[1].body).cameraDeviceId).toBe('current-global');
});
