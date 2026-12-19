// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App.jsx';
import StudioEditorView from '../src/components/StudioEditorView.jsx';
import BoothFramePicker from '../src/components/BoothFramePicker.jsx';
import { captureCountForFrame, getFrameChoices } from '../src/utils/boothPhotoPlan.js';
import { encodeBoothGif } from '../src/utils/boothGifEncoding.js';
import { composePhotoOutputs } from '../src/utils/photoConfig.js';
import { fetchPublishedPhotoFrames } from '../src/utils/customFrameConfig.js';

const source = n => 'data:image/jpeg;base64,' + btoa('synthetic JPEG ' + n);
const five = Array.from({ length: 5 }, (_, index) => ({ src: source(index), cameraId: 'test-canon' }));
const session = { id: 'demo-photo-fixture', customerToken: 'only-a-fixture' };
const dashboardFixtures = [
  { id:'custom_editorial', name:'Strip klasik Dashboard', count:3, paperSize:'strip-2x6' },
  { id:'custom_retro', name:'Retro Dashboard', count:4, paperSize:'4r' },
].map(f=>({...f,frameImage:'/fixture/'+f.id+'.png',width:1200,height:1800,
  slots:Array.from({length:f.count},(_,i)=>({source:'photo_'+(i+1),x:50,y:150*i,width:100,height:100}))}));


vi.mock('../src/utils/photoConfig.js', async () => ({
  ...await vi.importActual('../src/utils/photoConfig.js'),
  composePhotoOutputs: vi.fn(),
}));
vi.mock('../src/utils/customFrameConfig.js', async () => ({
  ...await vi.importActual('../src/utils/customFrameConfig.js'),
  fetchPublishedPhotoFrames: vi.fn().mockResolvedValue([]),
}));
// Only the already-tested capture boundary is isolated here. The actual
// App, checkout, editor and export route below run with synthetic results.
vi.mock('../src/components/CameraView.jsx', () => ({
  default: props => <button onClick={() => props.onFinishSession(five)}>Selanjutnya dari review fixture</button>,
}));

let host, root, upload, print, failGallery, stillGifState, liveGifState, lanFixtureOrigin;
const encodeStillFixture = vi.fn();
vi.mock('../src/utils/useSessionGifEncoder.js', async () => {
  const actual = await vi.importActual('../src/utils/useSessionGifEncoder.js');
  return { ...actual, useSessionGifEncoder: kind => kind === 'poses' ?
    { gif:stillGifState, encode:encodeStillFixture } : { gif:liveGifState, encode:()=>{} } };
});
const exact = text => [...host.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || button.textContent.trim()) === text);
const click = async target => {
  const button = typeof target === 'string' ? exact(target) : target;
  expect(button, String(target)).toBeTruthy();
  await act(async () => button.click());
};
const waitRender = () => act(async () => new Promise(resolve => setTimeout(resolve, 115)));
const markPainted = () => act(async () => host.querySelector('img[alt="Pratinjau hasil cetak"]').dispatchEvent(new Event('load')));
const galleryCalls = () => upload.mock.calls.filter(([url]) => url.includes('/finalize'));
const toResults = async () => {
  await waitRender(); await markPainted();
  await click('Cetak');
};
const makeGif = tones => {
  const frames = tones.map(tone => ({rgba:new Uint8ClampedArray(8*8*4).fill(tone).buffer,delay:92}));
  const buffer = encodeBoothGif({width:8,height:8,frames});
  return 'data:image/gif;base64,' + btoa(String.fromCharCode(...new Uint8Array(buffer)));
};
const selectOpening = index => act(async () => host.querySelector('.booth-editor-frame-stage svg [aria-label="Kotak ' + index + '"]')
  .dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
const openingSrc = index => host.querySelector('.booth-editor-frame-stage svg [aria-label="Kotak ' + index + '"]')
  .parentElement.querySelector('image').getAttribute('href');
const openPoseChoices = async (opening) => {
  if (opening) await selectOpening(opening);
  await click('Zoom');
  await act(async () => { host.querySelector('.booth-crop-pose-picker').open = true; });
};
const frameCard = label => [...host.querySelectorAll('[aria-label="Pilihan frame"] button')].find(b => b.querySelector('strong').textContent === label);
const poseButton = number => [...host.querySelectorAll('[aria-label="Pilih foto untuk grup"] button')].find(b => b.getAttribute('aria-label').split(',')[0] === 'Gunakan pose ' + number);
const choosePose = async (number, opening) => {
  await openPoseChoices(opening);
  await click(poseButton(number));
  await click('Selesai');
};
const range = label => host.querySelector('input[aria-label="' + label + '"]');
const adjustRange = async (label, value) => act(async () => {
  const input=range(label);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(value));
  input.dispatchEvent(new Event('input',{bubbles:true}));
});
const render = async (element = <StudioEditorView photos={five} frame={getFrameChoices(dashboardFixtures)[0]} backendSession={session} onFinish={() => {}} />) =>
  act(async () => root.render(element));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('VITE_PAYMENT_MODE', 'dummy');
  const values = new Map();
  vi.stubGlobal('localStorage', { getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) });
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  print = vi.spyOn(window, 'print').mockImplementation(() => {});
  failGallery = false;
  stillGifState = {phase:'unavailable'};
  liveGifState = {phase:'unavailable'};
  lanFixtureOrigin = '';
  encodeStillFixture.mockReset();
  upload = vi.fn(async (url, options) => {
    const path = new URL(url, window.location.origin).pathname;
    const ok = data => ({ ok: true, status: 200, json: async () => ({data}), text: async () => JSON.stringify({data}) });
    if (path === '/api/settings') return ok({});
    if (path === '/health') return ok({galleryVersion:2,lanGalleryOrigin:lanFixtureOrigin});
    if (path === '/api/sessions') return ok(session);
    if (path === '/api/payments') return ok({ id: 'mock-order', status: 'paid', provider: 'qris-simulation' });
    if (path === '/api/sessions/' + session.id + '/finalize') {
      if (failGallery) return { ok: false, status: 503 };
      const payload = JSON.parse(options.body);
      return ok({ galleryVersion:2,sessionId:session.id,status:'finalized',guestUrl:lanFixtureOrigin+'/g/'+session.id+'/'+'M'.repeat(43),
        finalImage:{url:'/fixture/final.jpg'},
        ...(payload.animatedImage?{animatedImage:{url:'/fixture/pose-slideshow.gif'}}:{}),
        ...(payload.liveImage?{liveImage:{url:'/fixture/live-framed.gif'}}:{}),
        images:['/fixture/final.jpg',...(payload.animatedImage?['/fixture/pose-slideshow.gif']:[]),
          ...(payload.liveImage?['/fixture/live-framed.gif']:[]),...payload.images.map((_,i)=>'/fixture/pose-'+i+'.jpg')],
      });
    }
    throw Error('Unmocked request ' + path);
  });
  vi.stubGlobal('fetch', upload);
  fetchPublishedPhotoFrames.mockReset().mockResolvedValue(dashboardFixtures);
  composePhotoOutputs.mockReset().mockImplementation(async plan => ({
    digitalImage: source('digital-' + plan.frameId),
    printImage: source(JSON.stringify([plan.frameId, plan.paperSizeId, plan.slotState, plan.photos.map(p => p.src)])),
    printMeta: { paperSizeId: plan.paperSizeId, paperName: 'Kertas fixture', inchWidth: 2, inchHeight: 6, copies: 1 },
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Customer frame, effect and export', () => {

  it('publishes once from a disclosed paid Cetak with separate framed LIVE, three-still GIF, and exact original poses', async () => {
    const gif=makeGif([35,91,205]), live=makeGif([241,121]);
    stillGifState={phase:'ready',src:gif};
    liveGifState={phase:'ready',src:live};
    lanFixtureOrigin='http://192.168.7.4:8799';
    await render(<StudioEditorView photos={five} frame={getFrameChoices(dashboardFixtures)[0]}
      backendSession={session} paidForGallery onFinish={()=>{}} />);
    expect(encodeStillFixture).toHaveBeenCalledOnce();
    await click('Lanjut ke filter'); await waitRender(); await markPainted();
    const button=exact('Cetak');
    expect(host.querySelector('#'+button.getAttribute('aria-describedby')).textContent).toContain('Siapa pun');
    expect(galleryCalls()).toHaveLength(0);
    await act(async()=>{button.click();button.click();});
    expect(galleryCalls()).toHaveLength(1);
    const [path,options]=galleryCalls()[0];
    const body=JSON.parse(options.body);
    expect(path).toBe('/api/sessions/'+session.id+'/finalize');
    expect(options.headers['X-Session-Token']).toBe(session.customerToken);
    expect(options.mode).toBe('same-origin');
    expect(body.qrDeliveryId).toMatch(/^[a-f0-9]{32}$/);
    expect(body.liveImage).toBe(live);
    expect(body.animatedImage).toBe(gif);
    expect(body.images).toEqual(five.map(photo=>photo.src));
    expect(body).not.toHaveProperty('customerToken');
    expect(host.querySelector('.booth-result-code svg')).not.toBeNull();
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    expect(host.querySelector('.booth-result-digital [download]')).toBeNull();
    expect(host.querySelector('.booth-photo-qr a')).toBeNull();
    expect(host.querySelector('img[alt="Pratinjau GIF tiga jepretan"]').getAttribute('src')).toBe(gif);
    await click('LIVE');
    expect(host.querySelector('img[alt="Cuplikan live sesi foto"]').getAttribute('src')).toBe(live);
    await click('GIF'); await click('Jeda GIF');
    expect(host.querySelector('#booth-result-gif .booth-result-poster').getAttribute('src')).toBe(body.finalImage);
    await click('Putar lagi');
    expect(host.querySelector('img[alt="Pratinjau GIF tiga jepretan"]').getAttribute('src')).toBe(gif);
    expect(print).not.toHaveBeenCalled();
    expect(galleryCalls()).toHaveLength(1);
  });

  const mapping = (id, value) => ({name:id,id,paperSize:'4r',width:1000,height:1500,frameImage:'/fixture/frame.png',
    slots:value.map((n,i)=>({source:'photo_'+n,x:i*100,y:50,width:80,height:80}))});


  it('announces late GIF readiness once without moving focus, and keeps failure honest', async () => {
    const small = new Uint8ClampedArray(8*8*4).fill(193).buffer;
    const encoded = encodeBoothGif({width:8,height:8,frames:[{rgba:small,delay:14},{rgba:small,delay:20}]});
    const gif = 'data:image/gif;base64,' + btoa(String.fromCharCode(...new Uint8Array(encoded)));
    const frame = getFrameChoices(dashboardFixtures)[0];
    const show = state => {
      stillGifState=state;
      return render(<StudioEditorView photos={five} frame={frame} backendSession={session} onFinish={()=>{}} />);
    };
    await show({phase:'encoding'});
    await click('Lanjut ke filter'); await toResults();
    const status = host.querySelector('.booth-result-downloads [role="status"]');
    expect(status.textContent).toBe('Menyiapkan GIF…');
    expect(exact('GIF').getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('#booth-result-gif .booth-result-poster')).not.toBeNull();
    await click('FOTO');
    const downloadGif = () => [...host.querySelectorAll('a[download="jiwalu-3-jepretan.gif"]')];
    expect(downloadGif()).toHaveLength(0);
    await act(async () => exact('Cetak lembar').focus());
    await show({phase:'ready',src:gif});
    expect(host.querySelector('.booth-result-downloads [role="status"]')).toBe(status);
    expect(status.textContent).toBe('File GIF sesi foto siap diunduh.');
    expect(downloadGif()).toHaveLength(1);
    expect(downloadGif()[0].getAttribute('href')).toBe(gif);
    expect(document.activeElement).toBe(exact('Cetak lembar'));
    expect(exact('FOTO').getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('img[src^="data:image/gif"]')).toBeNull();
    await click('GIF');
    expect(downloadGif()).toHaveLength(1);
    await show({phase:'unavailable',message:'GIF belum berhasil dibuat. Semua foto tetap tersedia.'});
    expect(status.textContent).toContain('GIF belum berhasil dibuat');
    expect(downloadGif()).toHaveLength(0);
    expect(galleryCalls()).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
  });

  it('automatically animates in place on late GIF-ready while visible, but does not resume after hiding', async () => {
    const rgba = new Uint8ClampedArray(8*8*4).fill(193).buffer;
    const encoded = encodeBoothGif({ width:8, height:8, frames:[{rgba,delay:14}, {rgba,delay:20}] });
    const gif = 'data:image/gif;base64,' + btoa(String.fromCharCode(...new Uint8Array(encoded)));
    const frame = getFrameChoices(dashboardFixtures)[0];
    const show = state => {
      stillGifState=state;
      return render(<StudioEditorView photos={five} frame={frame} backendSession={session} onFinish={()=>{}} />);
    };
    let hidden = false;
    vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
    await show({phase:'encoding'});
    await click('Lanjut ke filter'); await toResults();
    const tab = exact('GIF');
    await act(async () => tab.focus());
    expect(host.querySelector('#booth-result-gif .booth-result-poster')).not.toBeNull();
    expect(host.querySelector('#booth-result-gif img[src^="data:image/gif"]')).toBeNull();
    await show({phase:'ready',src:gif});
    expect(document.activeElement).toBe(tab);
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('#booth-result-gif img[src^="data:image/gif"]').getAttribute('src')).toBe(gif);
    await act(async () => { hidden=true; document.dispatchEvent(new Event('visibilitychange')); });
    expect(host.querySelector('#booth-result-gif img[src^="data:image/gif"]')).toBeNull();
    await act(async () => { hidden=false; document.dispatchEvent(new Event('visibilitychange')); });
    expect(host.querySelector('#booth-result-gif img[src^="data:image/gif"]')).toBeNull();
    await click('Putar lagi');
    expect(host.querySelector('#booth-result-gif img[src^="data:image/gif"]').getAttribute('src')).toBe(gif);
    expect(galleryCalls()).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
  });

  it('shows the still by default for users preferring reduced motion and permits explicit playback', async () => {
    vi.stubGlobal('matchMedia', () => ({matches:true, addEventListener(){}, removeEventListener(){}}));
    const rgba = new Uint8ClampedArray(8*8*4).fill(202).buffer;
    const encoded = encodeBoothGif({ width:8, height:8, frames:[{rgba,delay:14}, {rgba,delay:20}] });
    const gif = 'data:image/gif;base64,' + btoa(String.fromCharCode(...new Uint8Array(encoded)));
    stillGifState={phase:'ready',src:gif};
    liveGifState={phase:'ready',src:makeGif([50,85])};
    await render(<StudioEditorView photos={five} frame={getFrameChoices(dashboardFixtures)[0]}
      backendSession={session} onFinish={()=>{}} />);
    await click('Lanjut ke filter'); await toResults();
    expect(exact('GIF').getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('#booth-result-gif .booth-result-poster')).not.toBeNull();
    expect(host.querySelector('img[src^="data:image/gif"]')).toBeNull();
    await click('LIVE');
    expect(host.querySelector('img[src^="data:image/gif"]')).toBeNull();
    await click('GIF');
    await click('Putar GIF');
    expect(host.querySelector('#booth-result-gif img[src^="data:image/gif"]').getAttribute('src')).toBe(gif);
    await click('Jeda GIF');
    expect(host.querySelector('img[src^="data:image/gif"]')).toBeNull();
    expect(galleryCalls()).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
  });

  it('retries Dashboard while paid without mounting camera, then pins the selected frame through the editor', async () => {
    fetchPublishedPhotoFrames.mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]).mockResolvedValueOnce(dashboardFixtures);
    await render(<App />);
    await click('Mulai Foto');
    await click('Simulasikan Bayar Berhasil');
    expect(host.querySelector('[role="alert"]').textContent).toContain('Daftar frame belum bisa dimuat');
    expect(exact('Lanjut ke kamera').disabled).toBe(true);
    expect(exact('Selanjutnya dari review fixture')).toBeUndefined();
    await click('Coba muat frame lagi');
    expect(host.textContent).toContain('Belum ada frame aktif');
    await click('Coba muat frame lagi');
    const cards=[...host.querySelectorAll('[aria-label="Pilihan frame"] button')];
    expect(cards.map(card=>card.querySelector('strong').textContent)).toEqual(dashboardFixtures.map(frame=>frame.name));
    expect(cards[0].querySelector('img').getAttribute('src')).toBe(dashboardFixtures[0].frameImage);
    await click(cards[1]); await click('Lanjut ke kamera');
    await click('Selanjutnya dari review fixture');
    expect(host.querySelector('h1').textContent).toBe('Pilih foto');
    expect(host.textContent).toContain(dashboardFixtures[1].name);
    expect(frameCard(dashboardFixtures[0].name)).toBeUndefined();
    await choosePose(5,2);
    expect(openingSrc(2)).toBe(five[4].src);
    await click('Lanjut ke filter');
    await waitRender();
    const plan = composePhotoOutputs.mock.lastCall[0];
    expect(plan.photos[plan.slotState[1].photoIdx].src).toBe(five[4].src);
    expect(exact('Kembali ke pilih foto')).toBeUndefined();
    expect(fetchPublishedPhotoFrames).toHaveBeenCalledTimes(3);
    expect(upload.mock.calls.filter(([url])=>String(url).endsWith('/api/payments'))).toHaveLength(1);
    expect(galleryCalls()).toHaveLength(0);
  });

  it('loads a fresh catalog for a new picker and ignores an obsolete response; unsupported groups stay disabled', async () => {
    let oldResolve;
    fetchPublishedPhotoFrames.mockReset().mockImplementationOnce(() => new Promise(resolve => { oldResolve=resolve }))
      .mockResolvedValueOnce([mapping('too-many',[1,2,3,4,5,6,7]),dashboardFixtures[1]]);
    function Fixture() {
      const [frames,setFrames]=useState(null);
      return <BoothFramePicker authorized frames={frames} onFramesLoaded={setFrames} onPick={()=>{}} onRecordGif={()=>{}} />;
    }
    await render(<Fixture key="first" />);
    expect(host.textContent).toContain('Memuat frame');
    const oldSignal=fetchPublishedPhotoFrames.mock.calls[0][0].signal;
    await render(<Fixture key="second" />);
    expect(oldSignal.aborted).toBe(true);
    await act(async()=>oldResolve(dashboardFixtures));
    const cards=[...host.querySelectorAll('[aria-label="Pilihan frame"] button')];
    expect(cards.map(node=>node.querySelector('strong').textContent)).toEqual(['too-many', dashboardFixtures[1].name]);
    expect(frameCard('too-many').disabled).toBe(true);
    expect(frameCard(dashboardFixtures[1].name).disabled).toBe(false);
  });

  it('uses three captures for both six-aperture patterns and renders the same mapped groups as the chooser', async () => {
    const [mirror, sixChoice] = getFrameChoices([
      mapping('123|321', [1,2,3,3,2,1]), mapping('123456', [1,2,3,4,5,6]),
    ]);
    expect(captureCountForFrame(mirror)).toBe(3);
    expect(captureCountForFrame(sixChoice)).toBe(3);
    const three = five.slice(0,3);
    await render(<StudioEditorView key="mirror" photos={three} frame={mirror} backendSession={session} onFinish={()=>{}} />);
    expect(host.querySelector('h1').textContent).toBe('Pilih foto');
    expect([1,2,3].map(openingSrc)).toEqual(three.map(photo=>photo.src));
    expect(host.querySelector('[aria-label="Pilih grup foto"]')).toBeNull();
    expect(host.querySelector('[aria-label="Pilih foto untuk grup"]')).toBeNull();
    await openPoseChoices(1);
    expect(poseButton(3).getAttribute('aria-label')).toContain('tukar dengan Grup 3');
    await click(poseButton(3)); await click('Batal');
    expect([1,2,3].map(openingSrc)).toEqual(three.map(photo=>photo.src));
    await choosePose(3,1);
    await choosePose(2,3);
    expect([1,2,3].map(openingSrc)).toEqual([3,1,2].map(n=>three[n-1].src));
    await waitRender();
    let plan=composePhotoOutputs.mock.lastCall[0];
    expect(plan.slotState.map(s=>plan.photos[s.photoIdx].src)).toEqual([3,1,2,2,1,3].map(i=>three[i-1].src));
    await render(<StudioEditorView key="six" photos={three} frame={sixChoice} backendSession={session} onFinish={()=>{}} />);
    expect([1,2,3].map(openingSrc)).toEqual(three.map(photo=>photo.src));
    await waitRender(); plan=composePhotoOutputs.mock.lastCall[0];
    expect(plan.slotState.map(s=>plan.photos[s.photoIdx].src)).toEqual([...three,...three].map(p=>p.src));
    expect(fetchPublishedPhotoFrames).not.toHaveBeenCalled();
  });

  it('lets customers use any of five captures in a ten-opening preset with fewer authored groups', async () => {
    const [fewer] = getFrameChoices([mapping('less', [2,2,1,1,2,1,2,2,1,1])]);
    expect(captureCountForFrame(fewer)).toBe(5);
    expect(fewer.required).toBe(2);
    expect(fewer.groups.map(group => group.id)).toEqual([0,1]);
    await render(<StudioEditorView photos={five} frame={fewer} backendSession={session} onFinish={()=>{}} />);
    expect(poseButton(5)).toBeUndefined();
    await choosePose(5,3);
    await waitRender();
    const plan=composePhotoOutputs.mock.lastCall[0];
    expect(plan.slotState.map(s=>plan.photos[s.photoIdx].src)).toEqual([2,2,5,5,2,5,2,2,5,5].map(i=>five[i-1].src));
  });

  it('stages opening crops, cancels cleanly and commits only the focused opening', async () => {
    const [frame]=getFrameChoices([mapping('123|321',[1,2,3,3,2,1])]);
    const three = five.slice(0,3).map(photo=>({...photo,mediaWidth:960,mediaHeight:640}));
    await render(<StudioEditorView photos={three} frame={frame} backendSession={session} onFinish={()=>{}} />);
    expect(exact('Zoom').disabled).toBe(true);
    await selectOpening(1);
    expect(exact('Zoom').disabled).toBe(false);
    await click('Zoom');
    await adjustRange('Zoom foto',200);
    await click('Batal');
    await click('Zoom');
    expect(range('Zoom foto').value).toBe('100');
    await adjustRange('Zoom foto',180);
    await adjustRange('Geser horizontal',65);
    await adjustRange('Geser vertikal',-50);
    await click('Selesai');
    await selectOpening(6);
    await click('Zoom');
    expect(range('Zoom foto').value).toBe('100');
    await adjustRange('Zoom foto',120);
    await click('Selesai');
    await choosePose(3);
    await click('Zoom'); expect(range('Zoom foto').value).toBe('100'); await click('Batal');
    await choosePose(1);
    await click('Zoom'); expect(range('Zoom foto').value).toBe('120');
    await click('Ulangi'); await click('Selesai');
    await selectOpening(1);
    await click('Zoom');
    expect(range('Zoom foto').value).toBe('180');
    expect(range('Geser horizontal').value).toBe('65');
    await click('Batal');
    await click('Lanjut ke filter'); await click('Hangat'); await toResults();
    const plan=composePhotoOutputs.mock.lastCall[0];
    expect(plan.slotState[0].crop).toEqual({zoom:1.8,panX:.65,panY:-.5});
    expect(plan.slotState[5].crop).toBeUndefined();
    expect(plan.slotState[0].filter).toBe('WARM');
    expect(plan.slotState[5].filter).toBe('WARM');
    expect(plan.slotState[0].photoIdx).toBe(plan.slotState[5].photoIdx);
    const preview=host.querySelector('img[alt="Pratinjau hasil cetak"]').src;
    expect(host.querySelector('a[download="jiwalu-hasil-cetak.jpg"]').href).toBe(preview);
    expect(print).not.toHaveBeenCalled();
    expect(galleryCalls()).toHaveLength(0);
    expect(host.querySelector('.booth-result-code')).toBeNull();
  });

  it('only advances on a fresh Filter preview without printing, preserving mirror/crop and output consistency', async () => {
    await render();
    const target=host.querySelector('svg [aria-label="Kotak 1"]');
    await act(async () => target.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    await click('Zoom');
    await adjustRange('Zoom foto',160);
    await adjustRange('Geser horizontal',40);
    await click('Selesai');
    await click('Lanjut ke filter');
    const rail=host.querySelector('[aria-label="Daftar filter"]');
    const cards=[...rail.querySelectorAll('button')];
    expect(cards.map(card=>card.textContent)).toEqual(['Original','Hitam putih','Hangat','Vintage','Dingin']);
    expect(cards.map(card=>card.querySelector('img').getAttribute('src'))).toEqual(Array(5).fill(five[0].src));
    expect(cards[1].querySelector('img').style.filter).toContain('grayscale');
    expect(rail.contains(exact('Cetak'))).toBe(false);
    expect(rail.contains(exact('Reset'))).toBe(false);
    await waitRender(); await markPainted();
    const preview=()=>host.querySelector('img[alt="Pratinjau hasil cetak"]');
    const original=preview().src;
    expect(preview().classList.contains('booth-photo-print-target')).toBe(true);
    expect(exact('Cetak').disabled).toBe(false);
    expect(print).not.toHaveBeenCalled();
    expect(galleryCalls()).toHaveLength(0);

    await click('Hitam putih');
    await click('Mirror foto');
    expect(exact('Mirror foto').getAttribute('aria-pressed')).toBe('true');
    expect(cards[0].querySelector('img').style.transform).toBe('scaleX(-1)');
    expect(exact('Cetak').disabled).toBe(true);
    expect(preview().src).toBe(original);
    expect(preview().classList.contains('booth-photo-print-target')).toBe(false);
    await act(async()=>exact('Cetak').click());
    expect(print).not.toHaveBeenCalled();
    await waitRender();
    expect(exact('Cetak').disabled).toBe(true);
    await markPainted();
    const selected=preview().src;
    expect(selected).not.toBe(original);
    const plan=composePhotoOutputs.mock.lastCall[0];
    expect(plan.slotState[0]).toMatchObject({mirrorPhoto:true,filter:'B&W',crop:{zoom:1.6,panX:.4,panY:0}});
    expect(plan.slotState.slice(1).every(slot=>slot.filter==='B&W'&&slot.mirrorPhoto)).toBe(true);
    expect(preview().classList.contains('booth-photo-print-target')).toBe(true);
    await click('Reset'); await waitRender(); await markPainted();
    expect(exact('Original').getAttribute('aria-pressed')).toBe('true');
    expect(exact('Mirror foto').getAttribute('aria-pressed')).toBe('false');
    expect(preview().src).toBe(original);
    expect(composePhotoOutputs.mock.lastCall[0].slotState[0]).toMatchObject({filter:'ORIGINAL',crop:{zoom:1.6,panX:.4,panY:0}});
    expect(composePhotoOutputs.mock.lastCall[0].slotState[0]).not.toHaveProperty('mirrorPhoto');
    await click('Hitam putih'); await click('Mirror foto');
    await toResults();
    expect(preview().src).toBe(selected);
    expect(print).not.toHaveBeenCalled();
    expect(host.querySelector('a[download="jiwalu-hasil-cetak.jpg"]').href).toBe(selected);
    expect(galleryCalls()).toHaveLength(0);
    expect(exact('Kembali ke filter')).toBeUndefined();
    expect(print).not.toHaveBeenCalled(); expect(galleryCalls()).toHaveLength(0);
  });

  it('keeps existing filters and pinned pose choices while navigating the editor', async () => {
    await render();
    await choosePose(5,2);
    await click('Lanjut ke filter');
    expect(exact('Original').getAttribute('aria-pressed')).toBe('true');
    expect([...host.querySelectorAll('[aria-label="Pilihan efek"] button')].map(btn=>btn.textContent)).toEqual(['Original','Hitam putih','Hangat','Vintage','Dingin']);
    await click('Hangat'); await toResults();
    const plan=composePhotoOutputs.mock.lastCall[0];
    expect(plan.slotState[1]).toEqual({photoIdx:1,filter:'WARM'});
    expect(plan.photos.map(photo=>photo.src)).toEqual([five[0].src,five[4].src,five[2].src]);
    expect(exact('Kembali ke filter')).toBeUndefined();
    expect(exact('Kembali ke pilih foto')).toBeUndefined();
    expect(galleryCalls()).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
  });

  it('runs the actual post-payment App route; preview/print/download/Gallery share the same artifact only on explicit actions', async () => {
    await render(<App />);
    await click('Mulai Foto');
    await click('Simulasikan Bayar Berhasil');
    await click(frameCard(dashboardFixtures[0].name)); await click('Lanjut ke kamera');
    await click('Selanjutnya dari review fixture');
    expect(host.querySelector('h1').textContent).toBe('Pilih foto');
    await click('Lanjut ke filter');
    await click('Hangat');
    for (const label of ['Lewati filter','Kembali ke pilih foto','Lihat hasil cetak']) expect(exact(label)).toBeUndefined();
    await toResults();
    expect(host.querySelector('h1').textContent).toBe('Preview & Cetak');
    expect(host.textContent).not.toContain('Publication Consent');
    expect(host.textContent).not.toContain('VIDEO FILTERS');
    expect(composePhotoOutputs.mock.lastCall[0].slotState[0].filter).toBe('WARM');
    expect(print).not.toHaveBeenCalled();
    expect(galleryCalls()).toHaveLength(0);
    const image = host.querySelector('img[alt="Pratinjau hasil cetak"]');
    const shown = image.getAttribute('src');
    expect(image.classList.contains('booth-photo-print-target')).toBe(true);
    expect(host.querySelector('a[download="jiwalu-hasil-cetak.jpg"]').getAttribute('href')).toBe(shown);
    expect(host.querySelector('#booth-qr-disclosure')).toBeNull();
    expect(host.textContent).toContain('QR Wi‑Fi belum tersedia');
    expect(print).not.toHaveBeenCalled();
    expect(galleryCalls()).toHaveLength(0);
    // This separate legacy convenience only opens after the intentional
    // Cetak lembar action on the FOTO result, never the Filter navigation.
    await click('Cetak lembar');
    expect(print).toHaveBeenCalledOnce();
    expect(galleryCalls()).toHaveLength(0);

    expect(host.querySelector('.booth-result-code')).toBeNull();
    expect(exact('Buat galeri lokal')).toBeUndefined();
    expect(exact('Kembali ke filter')).toBeUndefined();
    expect(galleryCalls()).toHaveLength(0);
  });

  it('reuses the same paid QR intent on deliberate retry and retains safe local download while unavailable', async () => {
    lanFixtureOrigin='http://192.168.7.4:8799';
    failGallery=true;
    await render(<StudioEditorView photos={five} frame={getFrameChoices(dashboardFixtures)[0]}
      paidForGallery backendSession={session} onFinish={()=>{}} />);
    await click('Lanjut ke filter'); await toResults();
    expect(galleryCalls()).toHaveLength(1);
    expect(host.querySelector('[role="alert"]').textContent).toContain('belum berhasil');
    expect(host.querySelector('.booth-photo-qr svg')).toBeNull();
    expect(host.querySelector('a[download="jiwalu-hasil-cetak.jpg"]')).not.toBeNull();
    expect(print).not.toHaveBeenCalled();
    failGallery=false;
    await click('Coba lagi');
    expect(galleryCalls()).toHaveLength(2);
    expect(JSON.parse(galleryCalls()[0][1].body)).toEqual(JSON.parse(galleryCalls()[1][1].body));
    expect(host.querySelector('.booth-photo-qr svg')).not.toBeNull();
  });

  it('does not trust stale/public or loopback browser settings or an unpaid session for an automatic QR', async () => {
    localStorage.setItem('potobox_kiosk_settings',JSON.stringify({publicGalleryBaseUrl:'https://booth.example.test'}));
    lanFixtureOrigin='http://127.0.0.1:8799';
    await render(<StudioEditorView photos={five} frame={getFrameChoices(dashboardFixtures)[0]}
      paidForGallery backendSession={session} onFinish={()=>{}} />);
    await click('Lanjut ke filter'); await toResults();
    expect(galleryCalls()).toHaveLength(0);
    expect(host.querySelector('.booth-photo-qr svg')).toBeNull();
    expect(host.querySelector('#booth-qr-disclosure')).toBeNull();
    lanFixtureOrigin='http://192.168.7.4:8799';
    await render(<StudioEditorView key="unpaid" photos={five} frame={getFrameChoices(dashboardFixtures)[0]}
      backendSession={session} onFinish={()=>{}} />);
    await click('Lanjut ke filter'); await toResults();
    expect(galleryCalls()).toHaveLength(0);
    expect(host.querySelector('.booth-photo-qr svg')).toBeNull();
  });

  it('keeps manual keyboard tab activation and direct reset from a confirmed, unsaved result', async () => {
    await render(<App />);
    await click('Mulai Foto'); await click('Simulasikan Bayar Berhasil');
    await click(frameCard(dashboardFixtures[0].name)); await click('Lanjut ke kamera');
    await click('Selanjutnya dari review fixture');
    await click('Lanjut ke filter'); await toResults();
    const foto = exact('FOTO'), live = exact('LIVE');
    await act(async () => {
      foto.focus();
      foto.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(document.activeElement).toBe(live);
    expect(live.getAttribute('aria-selected')).toBe('false');
    expect(foto.getAttribute('aria-selected')).toBe('true');
    await click(live);
    expect(live.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('#booth-result-live .booth-result-poster')).not.toBeNull();
    expect(host.querySelector('.booth-result-downloads').textContent).toContain('GIF tiga jepretan belum tersedia');
    expect(host.querySelector('.booth-result-motion-message').textContent).toContain('Cuplikan LIVE tidak tersedia');
    await click(host.querySelector('.booth-result-restart'));
    expect(host.querySelector('.booth-result-restart-confirm').textContent).toContain('Galeri yang sudah dibuat tidak dihapus');
    await click('Batal');
    expect(host.querySelector('.booth-result-restart-confirm')).toBeNull();
    expect(exact('LIVE').getAttribute('aria-selected')).toBe('true');
    await click(host.querySelector('.booth-result-restart'));
    await click('Mulai sesi baru');
    expect(exact('Mulai Foto')).toBeTruthy();
    expect(exact('LIVE')).toBeUndefined();
    expect(host.querySelector('[download]')).toBeNull();
    expect(galleryCalls()).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
    await click('Mulai Foto'); await click('Simulasikan Bayar Berhasil');
    expect(exact('Lanjut ke kamera').disabled).toBe(true);
    expect(exact('LIVE')).toBeUndefined();
  });

  it('does not let a failed render print, download or save the previous image', async () => {
    composePhotoOutputs.mockRejectedValueOnce(new Error('missing synthetic canvas'));
    await render();
    await click('Lanjut ke filter');
    await waitRender();
    expect(host.querySelector('[role="alert"]').textContent).toContain('belum bisa disiapkan');
    expect(exact('Cetak').disabled).toBe(true);
    expect(exact('Buat galeri lokal')).toBeUndefined();
    expect(host.querySelector('a[download="jiwalu-hasil-cetak.jpg"]')).toBeNull();
    expect(galleryCalls()).toHaveLength(0);
    await click('Coba lagi');
    await waitRender(); await markPainted();
    expect(exact('Cetak').disabled).toBe(false);
    expect(print).not.toHaveBeenCalled();
  });
});
