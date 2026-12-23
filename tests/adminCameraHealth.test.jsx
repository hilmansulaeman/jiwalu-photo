// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import { saveAdminKioskSettings } from '../src/utils/kioskConfig.js';
import { MAC_DSLR_SELECTOR } from '../src/utils/dslr.js';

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
    else if (path === '/api/booth-project-status') return {ok:false,status:404};
    else if (path === '/api/settings') data = JSON.parse(localStorage.getItem('potobox_kiosk_settings'));
    else if (path === '/health') data = { ok: true };
    else if (path === '/api/frames') data = [];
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

const hasRequest = (path) => fetchMock.mock.calls.some(([url]) => new URL(url, window.location.origin).pathname === path);

function respond(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({ data }) };
}

describe('Admin operations, role, and device checks', () => {
  it.each(['/admin/booth_health','/admin/devices/','/admin/operations?tab=perangkat'])('opens only Perangkat from %s with one menu and no camera action',async route=>{
    const before=history.length;
    await showAdmin(route,[webcamProfile]);
    expect(location.pathname+location.search).toBe('/admin/operations?tab=perangkat');
    expect(history.length).toBe(before);
    const nav=[...host.querySelectorAll('#admin-navigation [data-slot="sidebar-menu-button"]')];
    expect(nav.filter(n=>n.textContent.trim()==='Operasional')).toHaveLength(1);
    expect(nav.find(n=>n.textContent.trim()==='Operasional').getAttribute('aria-current')).toBe('page');
    expect(nav.some(n=>n.textContent.trim()==='Perangkat')).toBe(false);
    expect(host.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe('Perangkat');
    expect(host.querySelector('main h1').textContent).toBe('Operasional booth');
    expect(host.textContent).not.toContain('Kembali ke Operasional');
    expect(host.textContent).not.toContain('Kesiapan booth');
    expect(hasRequest('/api/frames')).toBe(false);expect(hasRequest('/api/admin/payments')).toBe(false);
    expect(enumerateDevices).not.toHaveBeenCalled();expect(getUserMedia).not.toHaveBeenCalled();expect(bridgeChecked()).toBe(false);
  });
  it('restores the active operational pane on history traversal without mounting the other checks',async()=>{
    await showAdmin('/admin/operations',[webcamProfile]);
    const summary=host.querySelector('[data-operations-tab="ringkasan"]'), devices=host.querySelector('[data-operations-tab="perangkat"]');
    expect(summary.getAttribute('aria-selected')).toBe('true');
    const clickTab=async(node)=>act(async()=>node.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0})));
    await clickTab(devices);
    expect(location.pathname+location.search).toBe('/admin/operations?tab=perangkat');
    expect(devices.getAttribute('aria-selected')).toBe('true');
    const frames=fetchMock.mock.calls.filter(([p])=>new URL(p,location.origin).pathname==='/api/frames').length;
    await act(async()=>{history.replaceState({},'','/admin/operations');window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(summary.getAttribute('aria-selected')).toBe('true');expect(host.textContent).not.toContain('Cek daftar kamera');
    expect(fetchMock.mock.calls.filter(([p])=>new URL(p,location.origin).pathname==='/api/frames').length).toBe(frames+1);
    await act(async()=>{history.replaceState({},'','/admin/devices');window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(devices.getAttribute('aria-selected')).toBe('true');
    expect(location.pathname+location.search).toBe('/admin/operations?tab=perangkat');
    expect(enumerateDevices).not.toHaveBeenCalled();expect(getUserMedia).not.toHaveBeenCalled();expect(bridgeChecked()).toBe(false);
  });
  it('gates old device bookmarks on verified Staff and exposes no owner settings, camera or finance action',async()=>{
    const auth=deferred(),usual=fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url,opts)=>url.includes('/api/admin/auth/me')?auth.promise:usual(url,opts));
    await showAdmin('/admin/devices',[webcamProfile]);expect(host.querySelector('[role="tab"]')).toBeNull();
    expect(location.pathname).toBe('/admin/devices');expect(hasRequest('/health')).toBe(false);
    await act(async()=>auth.resolve(respond({role:'staff',email:'staff@example.invalid'})));
    expect(location.pathname+location.search).toBe('/admin/operations?tab=perangkat');
    expect(findByText('button','Setelan booth')).toBeUndefined();
    expect(host.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe('Perangkat');
    expect(getUserMedia).not.toHaveBeenCalled();expect(hasRequest('/api/admin/payments')).toBe(false);expect(hasRequest('/api/settings')).toBe(false);
  });
  it('opens Operasional without listing sessions or opening any device or printer', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await showAdmin('/admin/operations', [webcamProfile, { ...dslrProfile, enabled: false }]);
    expect(host.textContent).toContain('Operasional booth');
    expect(host.textContent).not.toContain('Uji manual operator');
    expect(findByText('button', 'Cek daftar kamera')).toBeUndefined();
    expect(host.textContent).toContain('Tersimpan');
    expect(host.textContent).not.toContain('Masih memakai localhost');
    expect(hasRequest('/api/frames')).toBe(true);
    expect(hasRequest('/api/admin/sessions')).toBe(false);
    expect(bridgeChecked()).toBe(false);
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(print).not.toHaveBeenCalled();
    await act(async () => findByText('button', 'Buka Perangkat').click());
    expect(window.location.pathname + window.location.search).toBe('/admin/operations?tab=perangkat');
    expect(host.textContent).toContain('Pemeriksaan perangkat');
    expect(host.textContent).toContain('PrinterBelum diuji');
    expect(host.textContent).toContain('Uji manual operator');
    expect(enumerateDevices).not.toHaveBeenCalled();
    await act(async () => findByText('button', 'Cek daftar kamera').click());
    expect(host.textContent).toContain('Webcam browserTerdeteksi');
    expect(host.textContent).toContain('hasil foto belum diuji');
    expect(bridgeChecked()).toBe(false);
    expect(enumerateDevices).toHaveBeenCalledOnce();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('organizes passive booth checks once and prioritizes a known blocker without changing booth access', async () => {
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, opts) => (new URL(url).pathname === '/health'
      ? respond(null, 503) : fallback(url, opts)));
    await showAdmin('/admin/operations', [webcamProfile]);
    expect(host.querySelectorAll('.admin-dashboard-readiness [data-check]').length).toBe(4);
    expect(host.querySelector('.admin-dashboard-readiness [data-check="camera"]').textContent).toContain('belum diuji');
    const primary = findByText('button','Buka Perangkat');
    expect(primary.classList.contains('admin-dashboard-primary')).toBe(true);
    expect(findByText('a','Buka booth').getAttribute('href')).toBe('/');
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(host.querySelector('[data-slot="site-header"] p').textContent.trim()).toBe('Admin');
    expect(bridgeChecked()).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(hasRequest('/api/admin/sessions')).toBe(false);
    expect(hasRequest('/api/admin/payments')).toBe(false);
  });

  it('uses only the configured primary Canon, reports gPhoto on Mac, and ignores fallback devices', async () => {
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, opts) => url.includes('/api/dslr/cameras')
      ? respond([{ port: MAC_DSLR_SELECTOR }]) : fallback(url, opts));
    await showAdmin('/admin/booth_health', [{ ...dslrProfile, id: 'camera-1', tetherPort: MAC_DSLR_SELECTOR },
      { ...webcamProfile, id: 'camera-2' }]);
    expect(bridgeChecked()).toBe(false);
    expect(hasRequest('/api/frames')).toBe(false);
    await act(async () => findByText('button', 'Cek daftar kamera').click());
    expect(host.textContent).toContain('Canon DSLR (gPhoto2 · Mac)Terdeteksi');
    expect(host.textContent).not.toContain('EDSDK');
    expect(bridgeChecked()).toBe(true);
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('does not probe either device path when all positions are disabled', async () => {
    await showAdmin('/admin/booth_health', [{ ...webcamProfile, enabled: false }, { ...dslrProfile, enabled: false }]);
    expect(findByText('button', 'Cek daftar kamera')).toBeUndefined();
    expect(host.textContent).toContain('Kamera utama belum disetel');
    expect(bridgeChecked()).toBe(false);
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('represents lost backend on Perangkat as unknown QR and deliberately retries connection, not camera', async () => {
    const fallback = fetchMock.getMockImplementation();
    let healthy = false;
    fetchMock.mockImplementation((url, opts) => new URL(url).pathname === '/health'
      ? respond(healthy ? { ok:true } : null, healthy ? 200 : 503) : fallback(url, opts));
    await showAdmin('/admin/booth_health', [webcamProfile]);
    expect(host.textContent).toContain('Status galeri Wi-Fi tidak dapat dibaca');
    healthy = true;
    await act(async () => findByText('button', 'Cek koneksi booth').click());
    expect(host.textContent).toContain('Galeri QR Wi-Fi belum tersedia');
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(bridgeChecked()).toBe(false);
    expect(hasRequest('/api/frames')).toBe(false);
  });

  it('never displays or fetches the owner settings under an unverified cached owner or a verified staff role', async () => {
    const auth = deferred();
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, opts) => url.includes('/api/admin/auth/me') ? auth.promise : fallback(url, opts));
    await showAdmin('/admin/kiosk', [webcamProfile]);
    expect(host.textContent).toContain('Memverifikasi sesi admin');
    expect(hasRequest('/api/settings')).toBe(false);
    await act(async () => auth.resolve(respond({ role: 'staff', email: 'test@example.invalid' })));
    expect(host.textContent).toContain('Operasional booth');
    expect(host.textContent).not.toContain('Setelan booth');
    expect(window.location.pathname).toBe('/admin');
    expect(hasRequest('/api/settings')).toBe(false);
  });
  it('loads corrected Analytics for the old statistics bookmark', async () => {
    await showAdmin('/admin/statistic', [webcamProfile]);
    expect(host.textContent).toContain('Analitik booth');
    expect(host.textContent).not.toContain('Total Foto Diambil');
    expect(hasRequest('/api/admin/payments')).toBe(true);
    expect(enumerateDevices).not.toHaveBeenCalled();
  });

  it('shows session data while finance is pending and discards late completion after leaving Analytics', async () => {
    const pay = deferred();
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, opts) => {
      const path = new URL(url).pathname;
      if (path === '/api/admin/payments') return pay.promise;
      if (path === '/api/admin/sessions') return respond([{
        id: 'no-wait', shortCode: 'FAST-SESSION', status: 'finalized', createdAt: new Date(Date.now() - 1000).toISOString(),
      }]);
      return fallback(url, opts);
    });
    await showAdmin('/admin/overview', [webcamProfile]);
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody')?.textContent).toContain('FAST-SESSION');
    expect(host.querySelector('main details[open]')).toBeNull();
    const finance = findByText('summary', 'Rincian pembayaran');
    await act(async () => finance.click());
    expect(finance.parentElement.querySelector('[role="status"]')?.textContent).toContain('Memuat pembayaran');
    await act(async () => findByText('button', 'Buka Sesi & Galeri').click());
    await act(async () => pay.resolve(respond(null, 503)));
    expect(window.location.pathname).toBe('/admin/gallery');
    expect(host.textContent).toContain('FAST-SESSION');
    expect(host.querySelector('[role="alert"]')?.textContent ?? '').not.toMatch(/pembayaran/);
  });

  it('takes verified Analytics users to the existing session queue without camera probes or writes', async () => {
    await showAdmin('/admin/overview', [webcamProfile]);
    const action = findByText('button', 'Buka Sesi & Galeri');
    expect(action).toBeTruthy();
    await act(async () => {
      action.click();
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    expect(window.location.pathname).toBe('/admin/gallery');
    expect(findByText('h1', 'Sesi & Galeri')).toBeTruthy();
    expect(document.activeElement).toBe(host.querySelector('main'));
    expect(bridgeChecked()).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.every(([, opts]) => !opts?.method || opts.method === 'GET')).toBe(true);
  });

  it('shows a verified staff member the session but not its owner-only Delete control', async () => {
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url, opts) => {
      const path = new URL(url, window.location.origin).pathname;
      if (path === '/api/admin/auth/me') return respond({ role: 'staff' });
      if (path === '/api/admin/sessions') return respond([{ id:'fixture-session', shortCode:'TEST-01', status:'finalized' }]);
      return fallback(url, opts);
    });
    await showAdmin('/admin/gallery', [webcamProfile]);
    expect(host.textContent).toContain('TEST-01');
    expect(host.textContent).toContain('Lihat lokal');
    expect(findByText('button', 'Hapus')).toBeUndefined();
    expect(hasRequest('/api/admin/payments')).toBe(false);
  });
});

describe('Admin kiosk save', () => {
  it('shows routine sections before optional network and preserves the unprobed saved Canon selection on one save', async () => {
    const fallback = fetchMock.getMockImplementation();
    const regular = { ...dslrProfile, id:'camera-1', tetherPort:MAC_DSLR_SELECTOR };
    fetchMock.mockImplementation((url, opts) => url.includes('/api/settings') && opts?.method === 'POST'
      ? respond(JSON.parse(opts.body)) : fallback(url, opts));
    await showAdmin('/admin/kiosk', [regular, { ...webcamProfile, id:'camera-2', enabled:false }]);
    const headings = [...host.querySelectorAll('main h3,main summary')].map(node => node.textContent);
    expect(headings).toEqual(['Timer sesi','Identitas booth','Kamera booth','Jaringan lanjutan']);
    expect(host.querySelector('main [aria-label="Bagian setelan booth"]')).toBeNull();
    expect(host.textContent).not.toContain('Simpan mengubah setelan global');
    const saveScope = host.querySelector('#kiosk-save-scope');
    const save = findByText('button','Simpan Pengaturan');
    expect(saveScope.textContent).toBe('Setelan global saja.');
    expect(save.parentElement.contains(saveScope)).toBe(true);
    expect(save.getAttribute('aria-describedby')).toBe(saveScope.id);
    const detail = host.querySelector('main details');
    expect(detail.open).toBe(false);
    const select = host.querySelector('[aria-label="Sumber Canon DSLR 1"]');
    expect(select.value).toBe(MAC_DSLR_SELECTOR);
    expect(select.selectedOptions[0].textContent).toContain('pilihan tersimpan');
    expect(host.textContent).toContain('Daftar perangkat belum diperiksa');
    expect(bridgeChecked()).toBe(false);
    expect(enumerateDevices).not.toHaveBeenCalled();
    await act(async () => findByText('button', 'Simpan Pengaturan').click());
    const posts = fetchMock.mock.calls.filter(([,opts]) => opts?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body).cameraProfiles[0].tetherPort).toBe(MAC_DSLR_SELECTOR);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('explicit refresh reads only the camera mode of that position, without changing another profile', async () => {
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, opts) => url.includes('/api/dslr/cameras')
      ? respond([{ port:rawPort, model:'Fixture Canon' }]) : fallback(url, opts));
    await showAdmin('/admin/kiosk', [webcamProfile,dslrProfile]);
    expect(bridgeChecked()).toBe(false);
    expect(enumerateDevices).not.toHaveBeenCalled();
    await act(async () => findByText('button','Refresh Kamera 1').click());
    expect(enumerateDevices).toHaveBeenCalledOnce();
    expect(bridgeChecked()).toBe(false);
    await act(async () => findByText('button','Refresh Kamera 2').click());
    expect(bridgeChecked()).toBe(true);
    expect(enumerateDevices).toHaveBeenCalledOnce();
    expect(host.querySelector('[aria-label="Sumber Canon DSLR 2"]').value).toBe(rawPort);
    expect(host.querySelector('[aria-label="Sumber Webcam 1"]').value).toBe(browserCamera.deviceId);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('keeps another active project and its cache when an edit sends exactly one project PATCH', async () => {
    const fallback = fetchMock.getMockImplementation();
    const change = { id:'project-b', name:'Acara B', settings:{boothId:'local-proj-b', cameraProfiles:[webcamProfile], sessionTimer:7} };
    const pending = deferred();
    fetchMock.mockImplementation((url, opts) => {
      const path = new URL(url).pathname;
      if (path === '/api/admin/projects') return respond([change]);
      if (path === '/api/admin/projects/project-b') return opts?.method === 'PATCH' ? pending.promise : respond(change);
      return fallback(url, opts);
    });
    localStorage.setItem('jiwaluphoto_kiosk_project_id','project-a');
    await showAdmin('/admin/projects', [webcamProfile]);
    const cacheBefore = localStorage.getItem('potobox_kiosk_settings');
    await act(async () => host.querySelector('[title="Edit Pengaturan Kiosk"]').click());
    expect(host.textContent).toContain('Proyek Acara B');
    expect(host.querySelector('#kiosk-save-scope').textContent).toBe('Proyek ini saja; tidak mengaktifkannya.');
    const save = findByText('button','Simpan Pengaturan');
    await act(async () => { save.click(); save.click(); });
    const writes = fetchMock.mock.calls.filter(([,opts]) => ['POST','PATCH'].includes(opts?.method));
    expect(writes).toHaveLength(1);
    expect(new URL(writes[0][0]).pathname).toBe('/api/admin/projects/project-b');
    await act(async () => pending.resolve(respond({...change, ...JSON.parse(writes[0][1].body)})));
    expect(host.textContent).toContain('Pengaturan berhasil disimpan');
    expect(localStorage.getItem('jiwaluphoto_kiosk_project_id')).toBe('project-a');
    expect(localStorage.getItem('potobox_kiosk_settings')).toBe(cacheBefore);
  });

  it('waits on a single global save, leaves local settings unchanged on 503, then commits after retry', async () => {
    const pending = deferred();
    const fallback = fetchMock.getMockImplementation();
    let rejectSave = true;
    fetchMock.mockImplementation((url, opts) => url.includes('/api/settings') && opts?.method === 'POST'
      ? (rejectSave ? pending.promise : respond(JSON.parse(opts.body))) : fallback(url, opts));
    await showAdmin('/admin/kiosk', [webcamProfile, { ...dslrProfile, enabled: false }]);
    const before = localStorage.getItem('potobox_kiosk_settings');
    const writes = () => fetchMock.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    const save = findByText('button', 'Simpan Pengaturan');
    await act(async () => { save.click(); save.click(); });
    expect(writes()).toHaveLength(1);
    expect(localStorage.getItem('potobox_kiosk_settings')).toBe(before);
    expect(host.textContent).not.toContain('Pengaturan berhasil disimpan');
    await act(async () => pending.resolve(respond(null, 503)));
    expect(host.textContent).toContain('menolak penyimpanan (503)');
    expect(localStorage.getItem('potobox_kiosk_settings')).toBe(before);
    rejectSave = false;
    await act(async () => findByText('button', 'Simpan Pengaturan').click());
    expect(writes()).toHaveLength(2);
    expect(host.textContent).toContain('Pengaturan berhasil disimpan');
    expect(JSON.parse(localStorage.getItem('potobox_kiosk_settings')).cameraProfiles[0].deviceId).toBe(browserCamera.deviceId);
  });

  it('does not overwrite the active project when saving a different project, with exactly one PATCH', async () => {
    localStorage.setItem('jiwaluphoto_kiosk_project_id', 'project-a');
    localStorage.setItem('potobox_kiosk_settings', JSON.stringify({ kioskName: 'Active Booth' }));
    fetchMock.mockImplementation(async (url, options) => {
      expect(new URL(url).pathname).toBe('/api/admin/projects/project-b');
      expect(options.method).toBe('PATCH');
      expect(options.headers.Authorization).toBe('Bearer fixture-admin');
      return respond({id:'project-b',...JSON.parse(options.body)});
    });
    await saveAdminKioskSettings({ settings: { kioskName: 'New Project' },
      projectId: 'project-b', projectName: 'Name', adminToken: 'fixture-admin' });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('potobox_kiosk_settings')).kioskName).toBe('Active Booth');
  });

  it('validates HTTP acknowledgements instead of accepting an unrelated successful response', async () => {
    fetchMock.mockResolvedValue(respond({ banner: 'not settings' }));
    await expect(saveAdminKioskSettings({ settings: { kioskName:'Fixture' } })).rejects.toThrow('Konfirmasi');
    expect(localStorage.getItem('potobox_kiosk_settings')).toBeNull();
  });
});

describe('Admin P0: honest profile and supported actions', () => {
  it('shows only verified self details and does not fabricate save, identity or 2FA status', async () => {
    await showAdmin('/admin/profile', [webcamProfile]);
    expect(host.textContent).toContain('Profil akun');
    expect(host.textContent).toContain('test@example.invalid');
    expect(host.textContent).toContain('Status tidak tersedia dari server ini.');
    expect(host.querySelector('main input,main form')).toBeNull();
    expect(findByText('button','Simpan perubahan')).toBeUndefined();
    expect(fetchMock.mock.calls.some(([,opts]) => !!opts?.method && opts.method !== 'GET')).toBe(false);
  });

  it.each(['staff','owner'])('honors Photo Frame permissions and keeps the booth filter proof read-only for %s', async role => {
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, opts) => {
      const path = new URL(url).pathname;
      if (path === '/api/admin/auth/me') return respond({ role, email:'role@example.invalid' });
      if (path === '/api/admin/frames') return respond([{id:'fixture',name:'Fixture Frame',active:true,imageUrl:'/files/frames/fixture.png',slotJson:'[]'}, {id:'fixture-other',name:'Other Frame',active:false,imageUrl:'/files/frames/other.png',slotJson:'[]'}]);
      if (path === '/api/admin/filters') return respond([]);
      return fallback(url, opts);
    });
    await showAdmin('/admin/frame_photo', [webcamProfile]);
    expect(Boolean(findByText('button','Buat Baru'))).toBe(role === 'owner');
    expect(findByText('button','Newest')).toBeUndefined();
    expect(Boolean(findByText('button','Urutkan'))).toBe(role === 'owner');
    await act(async () => host.querySelector('[aria-label="Fixture Frame"]').click());
    const inspector = document.querySelector('[role="dialog"][data-slot="dialog-content"]');
    const action = [...inspector.querySelectorAll('button')].find(node => node.textContent === 'Tindakan');
    expect(Boolean(action)).toBe(role === 'owner');
    if (action) {
      await act(async () => action.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
      expect(document.querySelector('[role="menu"]').textContent).toMatch(/Nonaktifkan Frame.*Hapus Bingkai/);
      await act(async () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
    }
    const close = [...inspector.querySelectorAll('button')].find(node => node.textContent.trim() === 'Tutup');
    await act(async () => close.click());
    await act(async () => host.querySelector('#admin-navigation button[aria-label="Filter"]').click());
    expect(findByText('button','Tambah Filter')).toBeUndefined();
    expect(host.querySelectorAll('[aria-label="Efek di booth"] figcaption')).toHaveLength(5);
    expect(findByText('button','Pakai foto contoh')).toBeDefined();
    expect(fetchMock.mock.calls.some(([,opts]) => !!opts?.method && opts.method !== 'GET')).toBe(false);
  });

  it('distinguishes unavailable frame data from successful empty and supports an explicit retry', async () => {
    const fallback = fetchMock.getMockImplementation();
    let fail = true;
    fetchMock.mockImplementation((url, opts) => url.includes('/api/admin/frames')
      ? respond(fail ? null : [], fail ? 503 : 200) : fallback(url, opts));
    await showAdmin('/admin/frame_photo', [webcamProfile]);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('tidak dapat dimuat');
    expect(host.textContent).not.toContain('Tidak ada bingkai yang ditemukan.');
    fail = false;
    await act(async () => findByText('button','Muat ulang').click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(findByText('button','Buat Baru')).toBeTruthy();
  });

  it('preserves mobile Menu, Keluar and focus return in the dashboard-01 shell', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})));
    await showAdmin('/admin', [webcamProfile]);
    const toggle = host.querySelector('[data-slot="sidebar-trigger"]');
    expect(toggle.getAttribute('aria-label')).toBe('Menu');
    expect(host.querySelector('[data-slot="site-header"] button[aria-label="Keluar"]')).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      host.querySelector('#admin-navigation button').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    expect(host.querySelectorAll('main')).toHaveLength(1);
  });

  it('retains the role-scoped desktop navigation and account actions inside the sidebar-07 layout', async () => {
    await showAdmin('/admin', [webcamProfile]);
    const side = host.querySelector('aside[data-slot="sidebar"]');
    const trigger = host.querySelector('[data-slot="sidebar-trigger"]');
    expect(side.dataset.variant).toBe('sidebar');
    expect(side.querySelector('[data-slot="sidebar-rail"]')).not.toBeNull();
    expect(host.querySelectorAll('#admin-navigation [data-slot="sidebar-menu-button"]')).toHaveLength(16);
    expect(host.querySelector('[data-slot="sidebar-inset"] main.admin-main')).toBeTruthy();
    expect(side.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(host.textContent).not.toMatch(/Acme Inc|m@example\.com/);
    const business = [...side.querySelectorAll('.jiwalu-admin-group-toggle')].find(button => button.textContent === 'Bisnis');
    const businessMenu = document.getElementById(business.getAttribute('aria-controls'));
    expect([...businessMenu.querySelectorAll('[data-slot=sidebar-menu-button]')].map(el=>el.textContent.trim())).toEqual(['Pembayaran','Laporan','Dompet','API Payment']);
    await act(async () => business.click());
    expect(business.getAttribute('aria-expanded')).toBe('false');
    expect(businessMenu.hidden).toBe(true);
    await act(async () => side.querySelector('[data-slot="sidebar-rail"]').click());
    expect(side.dataset.state).toBe('collapsed');
    expect(businessMenu.hidden).toBe(false);
    await act(async () => side.querySelector('[aria-label="Beranda"]').focus());
    expect(side.querySelector('[data-slot="sidebar-tooltip"]').textContent).toBe('Beranda');
    await act(async () => trigger.click());
    expect(side.dataset.state).toBe('expanded');
    expect(businessMenu.hidden).toBe(true);
    const account = side.querySelector('[data-slot="nav-user"] [data-slot="dropdown-menu-trigger"]');
    expect(account.textContent).toContain('test@example.invalid');
    await act(async () => account.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
    const menu=document.querySelector('[role="menu"]');
    expect(menu.textContent).toContain('Keluar');
    expect(menu.textContent).toContain('Profil akun');
  });
});


describe('Admin workflow dialogs', () => {
  it.each([
    ['voucher','Buat Voucher Tunai','Buat Voucher Baru','INPUT'],
    ['voucher','Edit','Edit Voucher','INPUT'],
    ['admin_users','Tambah User','Tambah Admin User','INPUT'],
    ['admin_users','Edit','Edit User','INPUT'],
    ['admin_users','Delete','Delete User','BUTTON'],
  ])('focuses and names %s %s and returns focus on Escape without a write', async (route, triggerLabel, title, tag) => {
    const baseline = fetchMock.getMockImplementation();
    const api = new Map([
      ['/api/admin/vouchers',[{id:'demo-voucher',code:'TEST-JW',name:'Test',type:'fixed',value:5000,active:true}]],
      ['/api/admin/users',[{id:'demo-user',email:'team@example.invalid',role:'staff'}]],
    ]);
    fetchMock.mockImplementation(async (rawURL, options) => {
      const data=api.get(new URL(rawURL, window.location.origin).pathname);
      return data ? {ok:true,status:200,json:async()=>({data})} : baseline(rawURL, options);
    });
    await showAdmin(`/admin/${route}`, [webcamProfile]);
    const trigger=findByText('button',triggerLabel);
    await act(async () => { trigger.focus(); trigger.click(); });
    const dialog=document.querySelector('[role="dialog"].admin-ui-managed-dialog');
    expect(dialog.dataset.state).toBe('open');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent).toBe(title);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement.tagName).toBe(tag);
    await act(async () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
    await act(async () => { await new Promise(resolve => setTimeout(resolve,45)); });
    expect(document.querySelector('[role="dialog"].admin-ui-managed-dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(fetchMock.mock.calls.every(([,options]) => !options?.method || options.method === 'GET')).toBe(true);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});


describe('Owner booth project activation', () => {
  it('cancels without a write, waits for one acknowledged switch, and keeps legacy cache untouched', async () => {
    const fallback=fetchMock.getMockImplementation();
    const pending=deferred();
    const first={boothProjectVersion:1,configured:true,revision:1,project:{id:'a',name:'Alfa'}};
    const next={...first,revision:2,project:{id:'b',name:'Beta'}};
    fetchMock.mockImplementation((raw,options)=>{
      const path=new URL(raw,window.location.origin).pathname;
      if (path==='/api/admin/booth-project') return options?.method==='PUT' ? pending.promise : Promise.resolve(respond(first));
      if (path==='/api/admin/projects') return Promise.resolve(respond([first.project,next.project]));
      return fallback(raw,options);
    });
    localStorage.setItem('jiwaluphoto_kiosk_project_id','legacy');
    await showAdmin('/admin/projects',[webcamProfile]);
    const cache=localStorage.getItem('potobox_kiosk_settings');
    const switchButton=findByText('button','Aktifkan untuk sesi baru');
    await act(async () => switchButton.click());
    expect(document.querySelector('[role="dialog"]').textContent).toMatch(/Alfa.*Beta/);
    await act(async () => findByText('button','Batal').click());
    expect(fetchMock.mock.calls.filter(([,opts])=>opts?.method==='PUT')).toHaveLength(0);
    await act(async () => switchButton.click());
    const confirm=findByText('button','Konfirmasi aktivasi');
    await act(async () => { confirm.click(); confirm.click(); });
    let writes=fetchMock.mock.calls.filter(([,opts])=>opts?.method==='PUT');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1].body)).toEqual({projectId:'b',expectedRevision:1});
    expect(host.querySelector('.admin-ui-project-activation [role="status"]').textContent).toBe('Alfa');
    await act(async () => pending.resolve(respond(next)));
    expect(host.querySelector('.admin-ui-project-activation [role="status"]').textContent).toBe('Beta');
    expect(localStorage.getItem('potobox_kiosk_settings')).toBe(cache);
    expect(localStorage.getItem('jiwaluphoto_kiosk_project_id')).toBe('legacy');
  });
});
