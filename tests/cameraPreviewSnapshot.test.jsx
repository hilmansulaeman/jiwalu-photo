// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CameraView from '../src/components/CameraView.jsx';
import App from '../src/App.jsx';
import { encodeBoothGif } from '../src/utils/boothGifEncoding.js';
import { installShutterAudioMock } from './shutterAudioMock.js';
import { measureMacScene } from '../src/utils/macSceneFocus.js';
import { listDslrCameras, captureDslrPhoto, captureMacStill, focusMacPreview, readMacDslrPreview, MAC_DSLR_SELECTOR } from '../src/utils/dslr.js';

vi.mock('../src/utils/dslr.js', async () => ({
  ...await vi.importActual('../src/utils/dslr.js'),
  listDslrCameras: vi.fn(),
  captureDslrPhoto: vi.fn(),
  captureMacStill: vi.fn(),
  focusMacPreview: vi.fn(),
  readMacDslrPreview: vi.fn(),
}));

vi.mock('../src/utils/macSceneFocus.js', async () => ({
  ...await vi.importActual('../src/utils/macSceneFocus.js'),
  measureMacScene: vi.fn(),
}));

const editor = vi.hoisted(() => vi.fn());
vi.mock('../src/components/StudioEditorView.jsx', () => ({
  default: props => { editor(props); return <p>Studio fixture</p>; },
}));
vi.mock('../src/utils/supabaseClient', () => ({ supabase: null }));

const firstSession = { id: 'session-one', customerToken: 'fixture-one' };
const secondSession = { id: 'session-two', customerToken: 'fixture-two' };
const publishedFrame = (id, label, sources) => ({
  id, name: label, active: true, layoutCount: Math.max(...sources), imageUrl: '/fixture/' + id + '.png',
  slotJson: JSON.stringify({width:1200,height:1800, slots:sources.map((n,index)=>({
    source:'photo_'+n,x:100+index*100,y:100,width:80,height:80,
  }))}),
});
const standardFrame = publishedFrame('mirror','Mirror test',[1,2,3,3,2,1]);
const trueSixFrame = publishedFrame('true-six','Enam test',[1,2,3,4,5,6]);
const eightFrame = publishedFrame('eight','Delapan test',[1,2,3,4,5,6,7,8]);
const tenFrame = publishedFrame('ten','Sepuluh test',[1,2,3,4,5,6,7,8,9,10]);
const frameCard = name => [...host.querySelectorAll('[aria-label="Pilihan frame"] button')]
  .find(btn => btn.querySelector('strong')?.textContent === name);

const rawJPEG = bytes => new Blob([Uint8Array.from(bytes)], { type: 'image/jpeg' });
const touched = [];
const realSetTimeout = globalThis.setTimeout;
let root, host, frame, previewSignal, pause, visibility, onFinish;
let createURL, revokeURL, origCreate, origRevoke, audio;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  audio = installShutterAudioMock(vi);
  const settings = JSON.stringify({ cameraTimer: 0, cameraProfiles: [{ id: 'camera-1', captureMode: 'dslr', tetherPort: MAC_DSLR_SELECTOR }] });
  const storage = new Map([['potobox_kiosk_settings', settings]]);
  vi.stubGlobal('localStorage', { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) });
  vi.stubEnv('VITE_PAYMENT_MODE', 'dummy');
  vi.stubGlobal('fetch', vi.fn());
  visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  focusMacPreview.mockReset();
  captureMacStill.mockReset();
  measureMacScene.mockReset().mockReturnValue(null);
  listDslrCameras.mockResolvedValue([{ port: MAC_DSLR_SELECTOR, model: 'Canon EOS 1200D' }]);
  readMacDslrPreview.mockImplementation((_port, _auth, signal, onFrame) => {
    frame = onFrame;
    previewSignal = signal;
    return new Promise((_resolve, reject) => { pause = reject; });
  });
  origCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  origRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  let seq = 0;
  createURL = vi.fn(() => 'blob:fixture-' + ++seq);
  revokeURL = vi.fn();
  Object.defineProperties(URL, {
    createObjectURL: { value: createURL, configurable: true },
    revokeObjectURL: { value: revokeURL, configurable: true },
  });
  onFinish = vi.fn();
  touched.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  if (origCreate) Object.defineProperty(URL, 'createObjectURL', origCreate);
  else delete URL.createObjectURL;
  if (origRevoke) Object.defineProperty(URL, 'revokeObjectURL', origRevoke);
  else delete URL.revokeObjectURL;
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const button = text => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text);
const draft = ix => host.querySelector('img[alt="Shot ' + ix + '"]');
const reviewThumb = ix => host.querySelector('button[aria-label="Lihat pose ' + ix + '"]');
const progressPhoto = pose => host.querySelector('.camera-progress-art [data-frame-pose="' + pose + '"] > image');
const progressBox = ix => host.querySelector('.camera-progress-art [role="button"][aria-label="Kotak ' + ix + '"]');

const thumbPhoto = ix => reviewThumb(ix)?.parentElement.querySelector('img');
const reviewPhoto = ix => host.querySelector('img[alt="Pratinjau pose ' + ix + '"]');
const retakeButton = ix => host.querySelector('button[aria-label="Foto ulang pose ' + ix + '"]');
async function render(session = firstSession) {
  await act(async () => root.render(<CameraView backendSession={session} poseLimit={2} onFinishSession={onFinish} />));
}
async function chooseCameraMode(mode) {
  const input = host.querySelector('[aria-label="Mode kamera"]');
  if (input && input.value !== mode) await act(async () => {
    input.value = mode;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function continueToPhoto(mode = 'preview') {
  expect(host.querySelector('[aria-label="Pilih Cam 1 (Normal Angle)"]')).toBeNull();
  if (button('Lanjut')) {
    await receive(rawJPEG([255,216,3,255,217]));
    await act(async () => button('Lanjut').click());
    expect(button('Lanjut')).toBeUndefined();
  }
  await chooseCameraMode(mode);
}
async function receive(blob, renderLoaded = true) {
  await act(async () => frame(blob));
  if (renderLoaded) await markDisplayed();
}
async function markDisplayed(alt = 'Live preview Canon USB', [width,height] = [960,640]) {
  const img = [...host.querySelectorAll('img')].find(el => el.alt === alt);
  Object.defineProperties(img, {
    currentSrc: { value: img.getAttribute('src'), configurable: true },
    naturalWidth: { value: width, configurable: true },
    naturalHeight: { value: height, configurable: true },
  });
  await act(async () => img.dispatchEvent(new Event('load')));
}
async function fileAsDataURL(blob) {
  return new Promise((resolve, reject) => {
    const read = new FileReader();
    read.onload = () => resolve(read.result);
    read.onerror = () => reject(read.error);
    read.readAsDataURL(blob);
  });
}
async function allowReader() {
  await act(async () => new Promise(resolve => realSetTimeout(resolve, 35)));
}

describe('Save Canon preview frames only on explicit clicks', () => {

  it('pins 3/4/5 shots from physical openings in one paid booth before recording any pose', async () => {
    fetch.mockImplementation(async (url) => {
      const route = new URL(String(url), 'http://localhost').pathname;
      const data = route === '/api/settings' ? {} : route === '/api/sessions' ? firstSession :
        route === '/api/payments' ? {id:'fake-order-six', status:'paid', provider:'qris-simulation'} :
        route === '/api/frames' ? [standardFrame,trueSixFrame,eightFrame,tenFrame] : null;
      if (!data) throw new Error('Unexpected route ' + route);
      return {ok:true, json:async()=>({data}), text:async()=>JSON.stringify({data})};
    });
    await act(async () => root.render(<App />));
    await act(async () => button('Mulai Foto').click());
    await act(async () => button('Simulasikan Bayar Berhasil').click());
    expect(host.querySelector('h1').textContent).toBe('Pilih frame');
    expect(listDslrCameras).not.toHaveBeenCalled();
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    expect(button('Lanjut ke kamera').disabled).toBe(true);
    const preview = host.querySelector('.booth-frame-preview');
    const catalog = host.querySelector('[aria-label="Daftar semua frame"]');
    expect(catalog.closest('.booth-frame-catalog').querySelector('h2').textContent).toBe('Semua frame');
    expect(catalog.contains(button('Lanjut ke kamera'))).toBe(false);
    expect(preview.querySelector('.booth-frame-pose-art')).toBeNull();
    const frameWithNumbers = colorOrder => {
      const artwork = preview.querySelector('.booth-frame-pose-art');
      expect([...artwork.querySelectorAll('[data-frame-pose]')].map(node => Number(node.dataset.framePose))).toEqual(colorOrder);
      return artwork;
    };
    await act(async () => frameCard('Mirror test').click());
    const artwork = frameWithNumbers([1,2,3,3,2,1]);
    expect(artwork.lastElementChild.getAttribute('href')).toMatch(/\/fixture\/mirror\.png$/);
    expect(host.textContent).toContain('Sesi ini mengambil 3 jepretan');
    await act(async () => frameCard('Enam test').click());
    expect(frameWithNumbers([1,2,3,1,2,3])).toBe(artwork);
    expect(frameCard('Enam test').textContent).toContain('6 kotak · 3 jepretan');
    await act(async () => frameCard('Delapan test').click());
    expect(frameWithNumbers([1,2,3,4,1,2,3,4])).toBe(artwork);
    expect(frameCard('Delapan test').textContent).toContain('8 kotak · 4 jepretan');
    await act(async () => frameCard('Sepuluh test').click());
    expect(frameWithNumbers([1,2,3,4,5,1,2,3,4,5])).toBe(artwork);
    expect(frameCard('Sepuluh test').textContent).toContain('10 kotak · 5 jepretan');
    expect(listDslrCameras).not.toHaveBeenCalled();
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    await act(async () => frameCard('Mirror test').click());
    await act(async () => button('Lanjut ke kamera').click());
    expect(host.textContent).toContain('Frame: Mirror test · 3 jepretan');
    expect(host.querySelector('[aria-label="Jumlah pose"]')).toBeNull();
    await act(async () => button('Ganti frame').click());
    expect(frameCard('Mirror test').getAttribute('aria-pressed')).toBe('true');
    await act(async () => frameCard('Enam test').click());
    await act(async () => button('Lanjut ke kamera').click());
    expect(host.textContent).toContain('Frame: Enam test · 3 jepretan');
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/api/payments'))).toHaveLength(1);
    expect(fetch.mock.calls.filter(([url]) => String(url).endsWith('/api/frames'))).toHaveLength(1);
    await continueToPhoto('preview');
    expect(button('6 pose')).toBeUndefined();
    const media=[];
    for (let i=1; i<=3; i++) {
      const jpeg = rawJPEG([255,216,i,10,255,217]);
      media.push(await fileAsDataURL(jpeg));
      if (i > 1) await act(async () => button('Foto berikutnya').click());
      await receive(jpeg);
      if (i === 1) await act(async () => button('Foto tanpa AF').click());
      await allowReader();
      expect(reviewPhoto(i).getAttribute('src')).toBe(media[i-1]);
      if (i<3) expect(button('Selanjutnya')).toBeUndefined();
    }
    expect([1,2,3].map(ix=>progressPhoto(ix).getAttribute('href'))).toEqual(media);
    expect(previewSignal.aborted).toBe(true);
    expect(editor).not.toHaveBeenCalled();
    await act(async () => button('Selanjutnya').click());
    expect(editor.mock.lastCall[0].photos.map(photo=>photo.src)).toEqual(media);
    expect(editor.mock.lastCall[0].frame.id).toBe('custom_true-six');
    expect(captureMacStill).not.toHaveBeenCalled();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });
  it('saves the displayed JPEG byte-for-byte, keeps one live request and sends drafts to the normal editor', async () => {
    const one = rawJPEG([255,216,1,0,255,217]);
    const two = rawJPEG([255,216,2,0,255,217]);
    const oneData = await fileAsDataURL(one);
    const twoData = await fileAsDataURL(two);
    await render();
    await continueToPhoto();
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(readMacDslrPreview.mock.calls[0][1]).toEqual({ sessionId: firstSession.id, sessionToken: firstSession.customerToken });
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="Ambil foto"]')).toBeNull();
    expect(button('Foto').disabled).toBe(true);
    await receive(one, false);
    expect(button('Foto').disabled).toBe(true);
    expect(draft(1)).toBeNull();
    await markDisplayed();
    const click = button('Foto tanpa AF');
    await act(async () => { click.click(); click.click(); frame(two); });
    await allowReader();
    expect(draft(1).getAttribute('src')).toBe(oneData);
    expect(draft(2)).toBeNull();
    expect(audio.resumeCall).toHaveBeenCalledOnce();
    expect(audio.starts).toHaveBeenCalledOnce();
    expect(button('Foto').disabled).toBe(true);
    expect(previewSignal.aborted).toBe(false);
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(revokeURL).toHaveBeenCalledWith('blob:fixture-1');
    await markDisplayed();
    await act(async () => button('Foto tanpa AF').click());
    await allowReader();
    expect(reviewPhoto(1).getAttribute('src')).toBe(oneData);
    expect(thumbPhoto(2).getAttribute('src')).toBe(twoData);
    expect(button('Stop live')).toBeUndefined();
    expect(previewSignal.aborted).toBe(true);
    expect(audio.starts).toHaveBeenCalledTimes(2);
    expect(onFinish).not.toHaveBeenCalled();
    await act(async () => button('Selanjutnya').click());
    expect(audio.starts).toHaveBeenCalledTimes(2);
    expect(onFinish).toHaveBeenCalledWith([
      expect.objectContaining({ src: oneData, frames: [oneData], mediaWidth: 960, mediaHeight: 640, cameraId: 'camera-1' }),
      expect.objectContaining({ src: twoData, frames: [twoData], mediaWidth: 960, mediaHeight: 640, cameraId: 'camera-1' }),
    ]);
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('clears old drafts between sessions and never accepts late frames after hidden, stop or error', async () => {
    const one = rawJPEG([255,216,3,0,255,217]);
    await render(); await continueToPhoto(); await receive(one);
    await act(async () => button('Foto tanpa AF').click());
    await allowReader();
    expect(draft(1)).not.toBeNull();
    const oldFrame = frame;
    const oldSignal = previewSignal;
    await render(secondSession);
    expect(oldSignal.aborted).toBe(true);
    expect(draft(1)).toBeNull();
    await act(async () => oldFrame(one));
    expect(button('Foto').disabled).toBe(true);
    expect(readMacDslrPreview).toHaveBeenCalledOnce();

    await act(async () => button('Cek ulang koneksi').click());
    await receive(one);
    const late = frame;
    visibility.mockReturnValue(true);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(previewSignal.aborted).toBe(true);
    expect(button('Foto').disabled).toBe(true);
    visibility.mockReturnValue(false);
    await act(async () => late(one));
    expect(draft(1)).toBeNull();

    await act(async () => button('Nyalakan lagi live').click());
    await receive(one);
    await act(async () => pause(new Error('Fixture stream failed')));
    expect(button('Foto').disabled).toBe(true);
    expect(draft(1)).toBeNull();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });

  it('aborts an in-progress draft conversion after explicit Stop; no stale frame is committed', async () => {
    const one = rawJPEG([255,216,4,0,255,217]);
    const old = FileReader;
    class DeferredReader {
      static LOADING = 1;
      readAsDataURL(blob) { this.readyState = 1; this.blob = blob; touched.push(this); }
      abort() { this.readyState = 2; this.aborted = true; this.onabort?.(); }
    }
    vi.stubGlobal('FileReader', DeferredReader);
    await render(); await continueToPhoto(); await receive(one);
    await act(async () => button('Foto tanpa AF').click());
    expect(touched).toHaveLength(1);
    expect(touched[0].blob).toBe(one);
    await act(async () => button('Stop live').click());
    expect(touched[0].aborted).toBe(true);
    await act(async () => { touched[0].result = 'data:image/jpeg;base64,/9j/2Q=='; touched[0].onload(); });
    expect(draft(1)).toBeNull();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    vi.stubGlobal('FileReader', old);
  });
});

describe('Complete customer Canon preview flow', () => {

  it('keeps Lanjut stable between painted JPEGs on the same lease, but not across stale feed, decode error or Stop', async () => {
    fetch.mockImplementation(async url => {
      const path = new URL(url, window.location.origin).pathname;
      const data = path === '/api/settings' ? {} : path === '/api/sessions' ? firstSession :
        path === '/api/payments' ? { id:'readiness-paid', status:'paid', provider:'qris-simulation' } :
        path === '/api/frames' ? [standardFrame] : null;
      if (!data) throw new Error('Unexpected request ' + path);
      return { ok:true, json:async()=>({data}), text:async()=>JSON.stringify({data}) };
    });
    await act(async () => root.render(<App />));
    await act(async () => button('Mulai Foto').click());
    await act(async () => button('Simulasikan Bayar Berhasil').click());
    await act(async () => frameCard('Mirror test').click());
    await act(async () => button('Lanjut ke kamera').click());
    const cta = button('Lanjut');
    const timerNode = host.querySelector('.topbar > div');
    expect(cta.disabled).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const advance = ms => act(async () => vi.advanceTimersByTimeAsync(ms));
    const jpeg = n => rawJPEG([255,216,n,255,217]);
    try {
      // An offered URL alone is never enough; wait for the actual load.
      await receive(jpeg(11), false);
      expect(cta.disabled).toBe(true);
      await markDisplayed();
      expect(cta.disabled).toBe(false);
      const signal = previewSignal;
      cta.focus();
      const mutations=[];
      const changes = new MutationObserver(entries => mutations.push(...entries));
      changes.observe(cta,{ attributes:true, attributeFilter:['disabled'] });
      for (const n of [12,13,14,15]) {
        await receive(jpeg(n), false);
        await advance(75);
        expect(cta.disabled).toBe(false);  // regression: old check disabled for every offered JPEG
        await markDisplayed();
      }
      changes.disconnect();
      expect(mutations).toHaveLength(0);
      expect(document.activeElement).toBe(cta);
      expect(previewSignal).toBe(signal);

      await advance(2500);
      expect(cta.disabled).toBe(true);
      await receive(jpeg(16), false);
      expect(cta.disabled).toBe(true);
      await markDisplayed();
      expect(cta.disabled).toBe(false);
      await receive(rawJPEG([255,216,255,217]), false);
      const broken = host.querySelector('img[alt="Live preview Canon USB"]');
      Object.defineProperties(broken,{
        currentSrc: { value: broken.getAttribute('src'), configurable:true },
        naturalWidth: { value: 0, configurable:true },
        naturalHeight: { value: 0, configurable:true },
      });
      await act(async()=>broken.dispatchEvent(new Event('error')));
      expect(cta.disabled).toBe(true);
      await receive(jpeg(17));
      expect(cta.disabled).toBe(false);
      await act(async () => button('Stop live').click());
      expect(signal.aborted).toBe(true);
      expect(cta.disabled).toBe(true);
      await act(async () => button('Nyalakan lagi live').click());
      expect(previewSignal).not.toBe(signal);
      await receive(jpeg(18), false);
      expect(cta.disabled).toBe(true);
      await markDisplayed();
      expect(cta.disabled).toBe(false);

      // Continue can use a recent prior paint; Foto still cannot touch one
      // that is no longer the latest decoded frame.
      await receive(jpeg(19), false);
      await act(async () => cta.click());
      expect(button('Lanjut')).toBeUndefined();
      expect(host.querySelector('.topbar > div')).toBe(timerNode);
      expect(button('Foto').disabled).toBe(true);
      expect(captureMacStill).not.toHaveBeenCalled();
      expect(captureDslrPhoto).not.toHaveBeenCalled();
      expect(focusMacPreview).not.toHaveBeenCalled();
      expect(draft(1)).toBeNull();
      expect(host.textContent).not.toContain('Cuplikan GIF lokal');
      await markDisplayed();
      expect(button('Foto').disabled).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it.each([[standardFrame,3],[eightFrame,4],[tenFrame,5]])(
    'retains only original accepted live samples for later framed rendering (%j, %i shots)', async (catalogFrame, count) => {
    fetch.mockImplementation(async url => {
      const path=new URL(url,window.location.origin).pathname;
      const data=path==='/api/settings'?{}:path==='/api/sessions'?firstSession:
        path==='/api/payments'?{id:'auto-gif-paid',status:'paid',provider:'qris-simulation'}:
        path==='/api/frames'?[catalogFrame]:null;
      if (!data) throw new Error('Unexpected request '+path);
      return {ok:true,json:async()=>({data}),text:async()=>JSON.stringify({data})};
    });
    let tone=0;
    const drawn=[];
    const jobs=[];
    const fakeWorker=class {
      terminate(){}
      postMessage(clip){ jobs.push(clip); this.onmessage({data:{result:encodeBoothGif(clip)}}); }
    };
    vi.stubGlobal('Worker',fakeWorker);
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(){
      return {setTransform:vi.fn(),drawImage:element=>drawn.push(element.alt),
        getImageData:()=>({data:new Uint8ClampedArray(this.width*this.height*4).fill(tone)})};
    });
    await act(async () => root.render(<App />));
    await act(async () => button('Mulai Foto').click());
    await act(async () => button('Simulasikan Bayar Berhasil').click());
    await act(async () => frameCard(catalogFrame.name).click());
    await act(async () => button('Lanjut ke kamera').click());
    await continueToPhoto('preview');
    tone=8; await receive(rawJPEG([255,216,8,255,217]));
    expect(drawn).toHaveLength(0); expect(jobs).toHaveLength(0);
    const poses=[];
    for(let index=1;index<=count;index++){
      tone=10+index*20;
      const jpeg=rawJPEG([255,216,10+index,255,217]);
      if (index > 1) await act(async () => button('Foto berikutnya').click());
      await receive(jpeg);
      await act(async () => { poses.push(await fileAsDataURL(jpeg)); });
      if (index === 1) await act(async()=>button('Foto tanpa AF').click());
      await allowReader();
      expect(reviewPhoto(index).getAttribute('src')).toBe(poses[index-1]);
      expect(jobs).toHaveLength(0);
    }
    expect(jobs).toHaveLength(0);
    expect(drawn).toEqual(Array(count).fill('Live preview Canon USB'));
    expect([...host.querySelectorAll('.camera-progress-art rect[role="button"]')]).toHaveLength(catalogFrame.id === 'mirror' ? 6 : count*2);
    expect(editor).not.toHaveBeenCalled();
    await act(async()=>button('Selanjutnya').click()); await allowReader();
    expect(jobs).toHaveLength(0);
    const clip=editor.mock.lastCall[0].liveClip;
    expect(clip.frames.map(item=>new Uint8Array(item.rgba)[0])).toEqual([30,50,70,90,110].slice(0,count));
    expect(clip.frames.map(item=>item.poseIndex)).toEqual(Array.from({length:count},(_,index)=>index));
    expect(editor.mock.lastCall[0].photos.map(photo=>photo.src)).toEqual(poses);
    expect(captureMacStill).not.toHaveBeenCalled();
    expect(fetch.mock.calls.map(([url])=>new URL(url,window.location.origin).pathname)).toEqual(['/api/settings','/api/settings','/api/sessions','/api/payments','/api/frames']);
  });

  it('cannot bypass an empty frame catalog or start the camera, and allows a fresh catalog retry', async () => {
    let catalog = [];
    fetch.mockImplementation(async url => {
      const path=new URL(url,window.location.origin).pathname;
      const data=path==='/api/settings'?{}:path==='/api/sessions'?firstSession:
        path==='/api/payments'?{id:'frame-paid',status:'paid',provider:'qris-simulation'}:path==='/api/frames'?catalog:null;
      if (!data) throw new Error('Unexpected request '+path);
      return {ok:true,json:async()=>({data}),text:async()=>JSON.stringify({data})};
    });
    await act(async () => root.render(<App />));
    await act(async () => button('Mulai Foto').click());
    await act(async () => button('Simulasikan Bayar Berhasil').click());
    expect(host.textContent).toContain('Belum ada frame aktif');
    expect(listDslrCameras).not.toHaveBeenCalled();
    expect(button('Rekam GIF tanpa frame')).toBeUndefined();
    expect(button('Lanjut ke kamera').disabled).toBe(true);
    await act(async () => button('Lanjut ke kamera').click());
    expect(host.querySelector('h1').textContent).toBe('Pilih frame');
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    expect(captureMacStill).not.toHaveBeenCalled();
    expect(captureDslrPhoto).not.toHaveBeenCalled();

    catalog = [standardFrame];
    await act(async () => button('Coba muat frame lagi').click());
    expect(button('Lanjut ke kamera').disabled).toBe(true);
    await act(async () => frameCard('Mirror test').click());
    await act(async () => button('Lanjut ke kamera').click());
    expect(host.querySelector('h1').textContent).toBe('Pilih preferensi Anda');
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(listDslrCameras).toHaveBeenCalledOnce();
    expect(button('Foto')).toBeUndefined();
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/api/frames'))).toHaveLength(2);
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/api/payments'))).toHaveLength(1);
  });

  it('starts live only after real demo checkout; one Foto reaches review; only the selected pose is replaced before the actual editor, without shutter', async () => {
    const calls = [];
    fetch.mockImplementation(async (url, options) => {
      const path = new URL(url, window.location.origin).pathname;
      calls.push({ path, options });
      if (path === '/api/settings') return { ok: true, text: async () => JSON.stringify({ data: {} }) };
      if (path === '/api/frames') return { ok: true, json: async () => ({data:[standardFrame]}) };
      const body = path === '/api/sessions' ? { data: firstSession } : path === '/api/payments' ? { data: { id: 'mock-payment', status: 'paid', provider: 'qris-simulation' } } : null;
      if (!body) throw new Error('Unexpected network route: ' + path);
      return { ok: true, json: async () => body };
    });
    await act(async () => root.render(<App />));
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    await act(async () => button('Mulai Foto').click());
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    await act(async () => button('Simulasikan Bayar Berhasil').click());
    expect(JSON.parse(calls.find(call => call.path === '/api/payments').options.body).provider).toBe('qris-simulation');
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    expect(button('Foto')).toBeUndefined();
    expect(listDslrCameras).not.toHaveBeenCalled();
    await act(async () => frameCard('Mirror test').click());
    await act(async () => button('Lanjut ke kamera').click());
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(listDslrCameras).toHaveBeenCalledOnce();
    expect(host.querySelector('h1').textContent).toBe('Pilih preferensi Anda');
    const timer = host.querySelector('.topbar > div');
    expect(timer.textContent).toContain('Sisa sesi');
    expect(host.textContent).toContain('Menyalakan live Canon');
    expect(button('Nyalakan lagi live')).toBeUndefined();
    expect(button('Foto')).toBeUndefined();
    expect(button('Lanjut').disabled).toBe(true);
    const media = [];
    const oldFrame = rawJPEG([255,216,99,255,217]);
    await receive(oldFrame, false);
    expect(button('Lanjut').disabled).toBe(true);
    await markDisplayed();
    const live = host.querySelector('img[alt="Live preview Canon USB"]');
    const sameSrc = live.getAttribute('src');
    const mirror = host.querySelector('[aria-label="Mirror pratinjau"]');
    const zoom = host.querySelector('[aria-label="Zoom pratinjau"]');
    const beforeMirror = mirror.getAttribute('aria-pressed') === 'true';
    const xAfter = beforeMirror ? '1.35' : '-1.35';
    expect(zoom.textContent).toContain('Normal');
    await act(async () => { mirror.click(); zoom.click(); });
    expect(mirror.getAttribute('aria-pressed')).toBe(String(!beforeMirror));
    expect(zoom.textContent).toContain('1,35×');
    expect(live.style.transform).toBe('scale(' + xAfter + ', 1.35)');
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(captureMacStill).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('Cuplikan GIF lokal');
    expect(draft(1)).toBeNull();
    expect(audio.createContext).not.toHaveBeenCalled();
    await act(async () => { const next = button('Lanjut'); next.click(); next.click(); });
    await chooseCameraMode('preview');
    expect(host.querySelector('img[alt="Live preview Canon USB"]')).toBe(live);
    expect(live.getAttribute('src')).toBe(sameSrc);
    expect(live.style.transform).toBe('scale(' + xAfter + ', 1.35)');
    expect(host.querySelector('.topbar > div')).toBe(timer);
    expect(previewSignal.aborted).toBe(false);
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(button('Foto').disabled).toBe(false);
    expect(host.textContent).not.toContain('Live aktif.');
    expect(host.textContent).not.toContain('Foto memakai resolusi live preview');
    const oldSignal = previewSignal;
    const originalLayout = host.querySelector('.camera-fullscreen-workspace');
    const originalPane = originalLayout.querySelector('.camera-booth-main');
    const originalRail = originalLayout.querySelector('.camera-progress-frame');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const first = rawJPEG([255,216,55,255,217]);
      media.push(await fileAsDataURL(first));
      focusMacPreview.mockImplementationOnce(async () => {
        expect(oldSignal.aborted).toBe(true);
        return first;
      });
      expect(audio.createContext).not.toHaveBeenCalled();
      const shutterless = button('Foto');
      await act(async () => { shutterless.click(); shutterless.click(); });
      expect(audio.resumeCall).toHaveBeenCalledOnce();
      expect(audio.starts).not.toHaveBeenCalled();
      expect(host.textContent).toContain('Pose 1/3');
      expect(focusMacPreview).toHaveBeenCalledOnce();
      expect(focusMacPreview.mock.calls[0][1]).toEqual({ sessionId:firstSession.id, sessionToken:firstSession.customerToken });
      expect(draft(1)).toBeNull();
      expect(readMacDslrPreview).toHaveBeenCalledOnce();
      await markDisplayed('Frame untuk cek fokus'); await allowReader();
      expect(reviewPhoto(1).getAttribute('src')).toBe(media[0]);
      expect(progressPhoto(1).getAttribute('href')).toBe(media[0]);
      expect(audio.starts).toHaveBeenCalledOnce();
      expect(focusMacPreview).toHaveBeenCalledOnce();
      expect(previewSignal.aborted).toBe(true);
      expect(button('Foto berikutnya')).toBeTruthy();
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(focusMacPreview).toHaveBeenCalledOnce();
      for (let i=1; i<3; i++) {
        await act(async () => { const next = button('Foto berikutnya'); next.click(); next.click(); });
        expect(readMacDslrPreview).toHaveBeenCalledTimes(i+1);
        const result=rawJPEG([255,216,50+i,255,217]);
        focusMacPreview.mockResolvedValueOnce(result);
        media.push(await fileAsDataURL(result));
        expect(focusMacPreview).toHaveBeenCalledTimes(i);
        await receive(rawJPEG([255,216,30+i,255,217]));
        expect(focusMacPreview).toHaveBeenCalledTimes(i+1);
        await markDisplayed('Frame untuk cek fokus'); await allowReader();
        expect(reviewPhoto(i+1).getAttribute('src')).toBe(media[i]);
        expect(audio.starts).toHaveBeenCalledTimes(i+1);
      }
      expect(editor).not.toHaveBeenCalled();
      expect(host.querySelector('h2').textContent).toBe('Tinjau foto');
      expect(readMacDslrPreview).toHaveBeenCalledTimes(3);
      expect([1,2,3].map(ix => progressPhoto(ix).getAttribute('href'))).toEqual(media);
      expect(host.querySelector('.camera-fullscreen-workspace')).toBe(originalLayout);
      expect(host.querySelector('.camera-booth-main')).toBe(originalPane);
      expect(host.querySelector('.camera-progress-frame')).toBe(originalRail);
      await act(async () => progressBox(1).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
      expect(reviewPhoto(1).getAttribute('src')).toBe(media[0]);
      await act(async () => progressBox(3).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
      expect(reviewPhoto(3).getAttribute('src')).toBe(media[2]);
      await act(async () => progressBox(1).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
      await act(async () => { const retake = retakeButton(1); retake.click(); retake.click(); });
      expect(readMacDslrPreview).toHaveBeenCalledTimes(4);
      expect(button('Selanjutnya')).toBeUndefined();
      expect(audio.starts).toHaveBeenCalledTimes(3);
      expect(focusMacPreview).toHaveBeenCalledTimes(3);
      const replacement = rawJPEG([255,216,122,255,217]);
      focusMacPreview.mockResolvedValueOnce(replacement);
      await receive(rawJPEG([255,216,121,255,217]));
      expect(focusMacPreview).toHaveBeenCalledTimes(4);
      expect(progressPhoto(1).getAttribute('href')).toBe(media[0]);
      await markDisplayed('Frame untuk cek fokus',[640,960]); await allowReader();
      expect(audio.starts).toHaveBeenCalledTimes(4);
      media[0] = await fileAsDataURL(replacement);
      expect(reviewPhoto(1).getAttribute('src')).toBe(media[0]);
      expect([1,2,3].map(ix => progressPhoto(ix).getAttribute('href'))).toEqual(media);
      expect(editor).not.toHaveBeenCalled();
      expect(readMacDslrPreview).toHaveBeenCalledTimes(4);
      await act(async () => { const go = button('Selanjutnya'); go.click(); go.click(); });
      expect(editor).toHaveBeenCalledOnce();
      expect(editor.mock.lastCall[0].photos.map(photo => photo.src)).toEqual(media);
      expect(editor.mock.lastCall[0].photos[0]).toMatchObject({mediaWidth:640,mediaHeight:960});
      expect(editor.mock.lastCall[0].cameraGifLayout).toEqual({width:960,height:640});
      expect(editor.mock.lastCall[0].frame.id).toBe('custom_mirror');
      expect(audio.starts).toHaveBeenCalledTimes(4);
      expect(audio.closeCall).toHaveBeenCalledOnce();
      expect(captureDslrPhoto).not.toHaveBeenCalled();
      expect(calls.map(call => call.path)).toEqual(['/api/settings','/api/settings','/api/sessions','/api/payments','/api/frames']);
      expect(previewSignal.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('does not arm a camera before an authorized session, or start later from a hidden selection', async () => {
    await render({});
    await continueToPhoto();
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    expect(button('Foto').disabled).toBe(true);

    // Entering the camera view from a hidden tab must not start any sensor.
    visibility.mockReturnValue(true);
    await act(async () => root.render(<CameraView key="new-booth" backendSession={firstSession} poseLimit={2} onFinishSession={onFinish} />));
    await continueToPhoto();
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    visibility.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    await act(async () => button('Cek ulang koneksi').click());
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    await act(async () => button('Stop live').click());
    expect(previewSignal.aborted).toBe(true);
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });
  it('does not save or auto-retry failed autofocus; cancels late AF on hide and keeps manual fallback explicit', async () => {
    await render(); await continueToPhoto();
    const live = rawJPEG([255,216,5,255,217]);
    await receive(live);
    focusMacPreview.mockRejectedValueOnce(new Error('Fixture AF unsupported'));
    await act(async () => button('Foto').click());
    expect(host.textContent).toContain('Fixture AF unsupported');
    expect(draft(1)).toBeNull();
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    await act(async () => button('Coba lagi live').click());
    await receive(live);
    let resolveFocus;
    focusMacPreview.mockImplementationOnce(() => new Promise(resolve => { resolveFocus = resolve; }));
    await act(async () => button('Foto').click());
    const signal = focusMacPreview.mock.calls[1][2];
    visibility.mockReturnValue(true);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(signal.aborted).toBe(true);
    await act(async () => resolveFocus(rawJPEG([255,216,77,255,217])));
    expect(host.querySelector('[alt="Frame untuk cek fokus"]')).toBeNull();
    expect(draft(1)).toBeNull();
    visibility.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    await act(async () => button('Nyalakan lagi live').click());
    await receive(live);
    await act(async () => button('Foto tanpa AF').click());
    await allowReader();
    expect(draft(1).getAttribute('src')).toBe(await fileAsDataURL(live));
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(focusMacPreview).toHaveBeenCalledTimes(2);
  });

});

describe('Automatic AF keeps the live preview separate from taking a photo', () => {
  const tiles = Array.from({ length: 12 }, (_, i) => i % 2 ? 25 : -25);
  const blurred = { mean: 126, contrast: 29, edge: 3, tiles };
  const sharp = { ...blurred, edge: 22 };
  function cameraClock() {
    let time = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => time);
    return async (num, sample, blob = rawJPEG([255,216,41,255,217])) => {
      measureMacScene.mockReturnValue(sample);
      for (let i=0; i<num; i++) {
        time += 450;
        await receive(blob);
      }
    };
  }

  it('pauses to focus on a steady subject with no automatic photo, then a single Foto saves the newly displayed ready frame', async () => {
    const feed = cameraClock();
    let acceptAF;
    focusMacPreview.mockImplementationOnce(() => new Promise(resolve => { acceptAF = resolve; }));
    await render();
    expect(measureMacScene).not.toHaveBeenCalled();
    expect(focusMacPreview).not.toHaveBeenCalled();
    await continueToPhoto();
    const initialSignal = previewSignal;
    await feed(4, blurred);
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(initialSignal.aborted).toBe(true);
    const center = host.querySelector('.mac-photo-control-row > .mac-photo-main');
    expect(center.getAttribute('aria-label')).toBe('Foto');
    expect(center.textContent).toContain('Memfokuskan');
    expect(center.disabled).toBe(true);
    await act(async () => center.click());
    expect(draft(1)).toBeNull();
    expect(focusMacPreview).toHaveBeenCalledOnce();
    await act(async () => acceptAF(rawJPEG([255,216,93,255,217])));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(draft(1)).toBeNull(); // successful automatic AF is not a Foto click
    const live = rawJPEG([255,216,57,255,217]);
    await feed(4, sharp, live);
    await act(async () => button('Foto').click());
    await allowReader();
    expect(draft(1).getAttribute('src')).toBe(await fileAsDataURL(live));
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(previewSignal.aborted).toBe(false);
    expect(draft(2)).toBeNull();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('resumes once on recoverable AF failure but never retries the same unchanged scene or saves a pose', async () => {
    const feed = cameraClock();
    focusMacPreview.mockRejectedValueOnce(new Error('synthetic focus unavailable'));
    await render();
    await continueToPhoto();
    await feed(4, blurred);
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('Live dilanjutkan; tidak ada foto tersimpan');
    await feed(62, blurred); // >24s: even cooldown alone must not cause a retry
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(draft(1)).toBeNull();
    expect(button('Foto tanpa AF')).toBeTruthy();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });

  it('aborts automatic focus when hidden, and a late proof cannot save or resume', async () => {
    const feed = cameraClock();
    let finish;
    focusMacPreview.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render();
    await continueToPhoto();
    await feed(4, blurred);
    const signal = focusMacPreview.mock.calls[0][2];
    visibility.mockReturnValue(true);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(signal.aborted).toBe(true);
    await act(async () => finish(rawJPEG([255,216,66,255,217])));
    visibility.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(draft(1)).toBeNull();
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });
});


describe('Adjustable Canon Foto timer', () => {
  const timerSelect = () => host.querySelector('select[aria-label="Timer foto"]');
  const countdown = seconds => host.querySelector(`[role="status"][aria-label="${seconds} detik"]`);
  const advance = async ms => act(async () => vi.advanceTimersByTimeAsync(ms));
  const useCountdownClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const chooseTimer = async seconds => {
    await act(async () => {
      timerSelect().value = String(seconds);
      timerSelect().dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  const chooseCamera = async () => {
    await render();
    await continueToPhoto();
    await receive(rawJPEG([255,216,72,255,217]));
  };

  afterEach(() => vi.useRealTimers());

  it('uses the configured booth time and offers compact per-session choices', async () => {
    const settings = JSON.parse(localStorage.getItem('potobox_kiosk_settings'));
    localStorage.setItem('potobox_kiosk_settings', JSON.stringify({ ...settings, cameraTimer: 7 }));
    await chooseCamera();
    expect(timerSelect().value).toBe('7');
    expect([...timerSelect().options].map(option => option.value)).toEqual(['0', '3', '5', '7', '10']);
    await chooseTimer(5);
    expect(timerSelect().value).toBe('5');
    await render(secondSession);
    expect(timerSelect().value).toBe('7');
    expect(focusMacPreview).not.toHaveBeenCalled();
  });

  it('counts once on the same live connection, waits for a newly painted frame and then takes one fresh AF pose', async () => {
    const autofocusBlob = rawJPEG([255,216,73,255,217]);
    const expected = await fileAsDataURL(autofocusBlob);
    focusMacPreview.mockResolvedValueOnce(autofocusBlob);
    useCountdownClock();
    await chooseCamera();
    const initialSignal = previewSignal;
    await chooseTimer(3);
    await act(async () => { const foto = button('Foto'); foto.click(); foto.click(); });
    expect(countdown(3)).toBeTruthy();
    expect(timerSelect().disabled).toBe(true);
    expect(button('Foto tanpa AF')).toBeUndefined();
    expect(draft(1)).toBeNull();
    await advance(1000);
    expect(countdown(2)).toBeTruthy();
    await advance(1930);
    expect(countdown(1)).toBeTruthy();
    await receive(rawJPEG([255,216,74,255,217]), false);
    await advance(70);
    expect(host.textContent).toContain('Menunggu gambar…');
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(initialSignal.aborted).toBe(false);
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    await markDisplayed();
    await advance(80);
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(initialSignal.aborted).toBe(true);
    expect(draft(1)).toBeNull();
    expect(button('Batal rangkaian')).toBeTruthy();
    vi.useRealTimers();
    await markDisplayed('Frame untuk cek fokus');
    await allowReader();
    expect(draft(1).getAttribute('src')).toBe(expected);
    expect(draft(2)).toBeNull();
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not save when live is frozen; timer can be explicitly canceled without stopping the feed', async () => {
    useCountdownClock();
    await chooseCamera();
    await chooseTimer(3);
    await act(async () => button('Foto').click());
    await advance(4200);
    expect(host.textContent).toContain('Belum ada gambar live baru');
    expect(draft(1)).toBeNull();
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(previewSignal.aborted).toBe(false);
    await act(async () => button('Foto').click());
    expect(countdown(3)).toBeTruthy();
    await act(async () => button('Batal rangkaian').click());
    expect(countdown(3)).toBeNull();
    await receive(rawJPEG([255,216,75,255,217]));
    await advance(5500);
    expect(draft(1)).toBeNull();
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
  });

  it('discards even a newly decoded frame if the tab wakes beyond the capture deadline', async () => {
    useCountdownClock();
    await chooseCamera();
    await chooseTimer(3);
    await act(async () => button('Foto').click());
    expect(countdown(3)).toBeTruthy();
    vi.spyOn(performance, 'now').mockReturnValue(5300);
    await receive(rawJPEG([255,216,77,255,217]));
    await advance(1000);
    expect(button('Batal rangkaian')).toBeUndefined();
    expect(draft(1)).toBeNull();
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });

  it.each(['Cancel', 'AF fails', 'AF stalls'])('keeps a prior pose without opening the editor when %s', async failure => {
    const first = rawJPEG([255,216,79,255,217]);
    const expected = await fileAsDataURL(first);
    useCountdownClock();
    await chooseCamera();
    await receive(first);
    await act(async () => button('Foto tanpa AF').click());
    await allowReader();
    expect(draft(1).getAttribute('src')).toBe(expected);
    let resolveFocus, rejectFocus;
    focusMacPreview.mockImplementationOnce(() => new Promise((resolve, reject) => {
      resolveFocus = resolve; rejectFocus = reject;
    }));
    await receive(rawJPEG([255,216,80,255,217]));
    await chooseTimer(3);
    await act(async () => button('Foto').click());
    expect(host.textContent).toContain('Pose 2/2');
    await advance(2930);
    await receive(rawJPEG([255,216,81,255,217]));
    await advance(70);
    expect(focusMacPreview).toHaveBeenCalledOnce();
    const focusSignal = focusMacPreview.mock.calls[0][2];
    if (failure === 'Cancel') await act(async () => button('Batal rangkaian').click());
    else if (failure === 'AF fails') await act(async () => rejectFocus(new Error('Fokus fixture gagal')));
    else await advance(16000);
    expect(button('Batal rangkaian')).toBeUndefined();
    expect(focusSignal.aborted).toBe(true);
    await act(async () => resolveFocus(rawJPEG([255,216,82,255,217])));
    await advance(10000);
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
    expect(focusMacPreview).toHaveBeenCalledOnce();
    expect(onFinish).not.toHaveBeenCalled();
    expect(draft(1).getAttribute('src')).toBe(expected);
    expect(draft(2)).toBeNull();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
  });

  it.each(['Stop live', 'hidden', 'session', 'stream error'])('invalidates countdown on %s', async exit => {
    useCountdownClock();
    await chooseCamera();
    await chooseTimer(5);
    await act(async () => button('Foto').click());
    await advance(3800);
    await receive(rawJPEG([255,216,76,255,217]));
    const activeSignal = previewSignal;
    switch (exit) {
      case 'Stop live': await act(async () => button('Stop live').click()); break;
      case 'hidden':
        visibility.mockReturnValue(true);
        await act(async () => document.dispatchEvent(new Event('visibilitychange')));
        break;
      case 'session': await render(secondSession); break;
      default: await act(async () => pause(new Error('koneksi fixture terputus')));
    }
    expect(activeSignal.aborted).toBe(true);
    expect(button('Batal rangkaian')).toBeUndefined();
    await advance(7000);
    expect(draft(1)).toBeNull();
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(readMacDslrPreview).toHaveBeenCalledOnce();
  });
});


describe('Canon review interruption keeps the original slot', () => {
  async function reachReview() {
    await render(); await continueToPhoto();
    const original = [];
    for (let i=0; i<2; i++) {
      const photo = rawJPEG([255,216,134+i,255,217]);
      original.push(await fileAsDataURL(photo));
      await receive(photo);
      await act(async () => button('Foto tanpa AF').click());
      await allowReader();
    }
    expect(previewSignal.aborted).toBe(true);
    expect(onFinish).not.toHaveBeenCalled();
    await act(async () => reviewThumb(2).click());
    expect(reviewPhoto(2).getAttribute('src')).toBe(original[1]);
    return original;
  }

  it.each(['Cancel', 'Stream fails', 'Hide', 'New session'])('drops pending Retake and preserves session data on %s', async exit => {
    const before = await reachReview();
    await act(async () => retakeButton(2).click());
    const requested = previewSignal;
    let finishFocus;
    focusMacPreview.mockImplementationOnce(() => new Promise(resolve => { finishFocus = resolve; }));
    if (exit === 'Stream fails') {
      await act(async () => pause(new Error('fixture wire disconnected')));
      expect(host.querySelector('[role="alert"]').textContent).toContain('Foto lama tidak berubah');
    } else {
      await receive(rawJPEG([255,216,166,255,217]));
      await act(async () => button('Foto ulang').click());
      expect(draft(2).getAttribute('src')).toBe(before[1]);
      expect(focusMacPreview).toHaveBeenCalledOnce();
      const focusSignal = focusMacPreview.mock.calls[0][2];
      if (exit === 'Cancel') await act(async () => button('Batal retake').click());
      if (exit === 'Hide') {
        visibility.mockReturnValue(true);
        await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      }
      if (exit === 'New session') await render(secondSession);
      expect(focusSignal.aborted).toBe(true);
      await act(async () => finishFocus(rawJPEG([255,216,167,255,217])));
    }
    expect(requested.aborted).toBe(true);
    expect(audio.starts).toHaveBeenCalledTimes(2);
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(captureDslrPhoto).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    if (exit === 'New session') {
      expect(reviewPhoto(2)).toBeNull();
      expect(draft(2)).toBeNull();
    } else {
      expect(reviewPhoto(2).getAttribute('src')).toBe(before[1]);
      expect(thumbPhoto(1).getAttribute('src')).toBe(before[0]);
    }
  });
});


describe('Canon physical shutter and explicit live fallback', () => {
  const fastClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const step = async ms => act(async () => vi.advanceTimersByTimeAsync(ms));
  const stillOne = 'data:image/jpeg;base64,/9j/AAE=';
  const stillTwo = 'data:image/jpeg;base64,/9j/AAM=';
  const sample = n => rawJPEG([255,216,255,n,255,217]);

  afterEach(() => vi.useRealTimers());

  it('defaults to serialized physical shots: release, one request, painted JPEG, silent draft, then review', async () => {
    fastClock();
    await render(); await continueToPhoto('shutter');
    const mode = host.querySelector('[aria-label="Mode kamera"]');
    expect(mode.value).toBe('shutter');
    expect([...mode.options].map(option => [option.value, option.textContent])).toEqual([
      ['shutter', 'Foto shutter Canon'], ['preview', 'Foto live (tanpa shutter)'],
    ]);
    expect(button('Mulai rekam')).toBeUndefined();
    expect(button('Foto tanpa AF')).toBeUndefined();
    await receive(sample(1));
    const oldSignal = previewSignal;
    captureMacStill.mockResolvedValueOnce(stillOne).mockResolvedValueOnce(stillTwo);
    await act(async () => { const foto = button('Foto'); foto.click(); foto.click(); });
    expect(oldSignal.aborted).toBe(true);
    expect(captureMacStill).not.toHaveBeenCalled();
    await step(649);
    expect(captureMacStill).not.toHaveBeenCalled();
    await step(1);
    expect(captureMacStill).toHaveBeenCalledOnce();
    expect(captureMacStill.mock.calls[0][1]).toEqual({ sessionId:firstSession.id, sessionToken:firstSession.customerToken });
    expect(draft(1)).toBeNull();
    await markDisplayed('Foto baru Canon');
    expect(draft(1).getAttribute('src')).toBe(stillOne);
    expect(audio.createContext).not.toHaveBeenCalled();
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    await receive(sample(2));
    await step(950); await receive(sample(3)); await step(50);
    expect(captureMacStill).toHaveBeenCalledOnce();
    await step(650);
    expect(captureMacStill).toHaveBeenCalledTimes(2);
    await markDisplayed('Foto baru Canon');
    expect(reviewPhoto(1).getAttribute('src')).toBe(stillOne);
    expect(thumbPhoto(2).getAttribute('src')).toBe(stillTwo);
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    expect(onFinish).not.toHaveBeenCalled();
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(audio.starts).not.toHaveBeenCalled();
  });

  it('does not send after cancellation during handoff, and never retries or substitutes on native Busy', async () => {
    fastClock();
    await render(); await continueToPhoto('shutter'); await receive(sample(4));
    await act(async () => button('Foto').click());
    await step(300);
    await act(async () => button('Batal rangkaian').click());
    await step(1000);
    expect(captureMacStill).not.toHaveBeenCalled();
    await act(async () => button('Nyalakan lagi live').click());
    await receive(sample(5));
    captureMacStill.mockRejectedValueOnce(new Error('Bodi Canon melaporkan sedang sibuk.'));
    await act(async () => button('Foto').click());
    await step(650); await step(12000);
    expect(captureMacStill).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('Bodi Canon melaporkan sedang sibuk.');
    expect(draft(1)).toBeNull();
    expect(audio.starts).not.toHaveBeenCalled();
    expect(focusMacPreview).not.toHaveBeenCalled();
    expect(button('Batal rangkaian')).toBeUndefined();
  });


});
