// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import FrameManager from '../src/components/FrameManager.jsx';
import { backendRequest } from '../src/utils/backendApi.js';
import { checkFrameName } from '../src/utils/adminFrameName.js';
import { detectSmartFrameFile, findSmartFrameHoles, smartFrameDigitAnchor } from '../src/utils/smartFrameDetection.js';
import { aperturePreviewKey, makeSmartFramePayload, smartFrameLayout, readSmartFrameSlots } from '../src/utils/smartFramePreset.js';
import { captureCountForFrame, getFrameChoices, fillPhotoSlots, makePrintPlan } from '../src/utils/boothPhotoPlan.js';
import { normalizeFrameConfig, validateFrameConfig } from '../src/utils/customFrameConfig.js';

vi.mock('../src/utils/backendApi.js', async () => ({
  ...await vi.importActual('../src/utils/backendApi.js'),
  getBackendApiUrl: () => '',
  getFramePhotoApiUrl: () => '',
  backendRequest: vi.fn(),
}));
vi.mock('../src/utils/smartFrameDetection.js', async () => ({
  ...await vi.importActual('../src/utils/smartFrameDetection.js'), detectSmartFrameFile: vi.fn(),
}));

const left = [[97,71],[80,463],[95,828]];
const right = [[540,218],[530,590],[546,943]];
const slots = [...left, ...right].map(([x,y], index) => ({ x,y,width:220,height:144, borderRadius: 17, rotate: index === 1 ? 15 : 0 }));
const input = { width: 1200, height: 1800, slots: [slots[3],slots[0],slots[4],slots[1],slots[2],slots[5]],
  blob: new Blob(['fake overlay'], { type: 'image/png' }), originalName:'my-frame.png',
  previewMasks: Object.fromEntries(slots.map(slot => [aperturePreviewKey(slot), {
    src: 'data:image/png;base64,ZmFrZQ==', normal:{x:110,y:72,fontSize:90}, turned:{x:110,y:72,fontSize:84},
  }])) };
const source = values => values.map(number => 'photo_' + number);

describe('Smart Frame geometry and saved contract', () => {
  it('shares rename bounds by Unicode code point and requires a meaningful manual name', () => {
    const exactly100 = '🎨'.repeat(100);
    expect(checkFrameName('\u0085  ' + exactly100 + '\u00a0')).toEqual({name:exactly100,error:''});
    expect(checkFrameName('Tim 👩‍🎨').error).toBe('');
    expect(checkFrameName('Frame\tbar').error).toMatch(/karakter kontrol/);
    expect(checkFrameName(exactly100 + 'a').error).toMatch(/maksimal 100/);
    for (const empty of [undefined, '', ' \u00a0', '\u200b\u200d\ufeff']) {
      expect(() => makeSmartFramePayload('/files/frames/art.png', smartFrameLayout(input), empty)).toThrow('Isi nama bingkai.');
    }
  });
  it.each([
    ['single',[1,1,1,1,1,1]], ['alternate',[1,2,1,2,1,2]], ['repeat',[1,2,3,1,2,3]],
    ['reverse',[1,2,3,3,2,1]], ['rotate-right',[1,2,3,2,3,1]], ['six',[1,2,3,4,5,6]],
  ])('orders staggered geometry and retains shape for %s', (preset, numbers) => {
    const mapped = smartFrameLayout(input, preset, 'left');
    expect(mapped.slots.map(slot => [slot.x, slot.y])).toEqual([...left,...right]);
    expect(mapped.slots.map(slot => slot.source)).toEqual(source(numbers));
    expect(mapped.slots.map(slot => slot.sourceRotate)).toEqual(Array(6).fill(90));
    expect(mapped.slots[1].rotate).toBe(15);
    expect(mapped.photoCount).toBe(Math.max(...numbers));
    const payload = makeSmartFramePayload('/files/frame.png', mapped, '  Nama pilihan  ');
    expect(payload.name).toBe('Nama pilihan');
    expect(payload.layoutCount).toBe(mapped.photoCount);
    const normalized = normalizeFrameConfig(JSON.parse(payload.slotJson));
    expect(normalized.slots).toEqual(mapped.slots);
    expect(validateFrameConfig({...normalized,frameImage:payload.imageUrl}).isUsable).toBe(true);
    expect(readSmartFrameSlots(payload.slotJson)).toEqual(mapped.slots);
    expect(readSmartFrameSlots(JSON.stringify(slots))).toEqual(slots);
  });

  it('falls back top to bottom for one vertical column and ignores exterior transparent regions', () => {
    const yOrder = smartFrameLayout({...input, slots: input.slots.map(slot => ({...slot, x: 96}))}, 'six','right');
    expect(yOrder.slots.map(slot => slot.y)).toEqual([71,218,463,590,828,943]);
    expect(yOrder.slots[0].sourceRotate).toBe(-90);
    const w=240,h=190,data=new Uint8ClampedArray(w*h*4).fill(255);
    for(let y=0;y<100;y++) for(let x=0;x<50;x++) data[(y*w+x)*4+3]=0;
    for(let y=40;y<96;y++) for(let x=85;x<135;x++) data[(y*w+x)*4+3]=0;
    expect(findSmartFrameHoles(data,w,h)).toEqual([{x:85,y:40,width:50,height:56,borderRadius:0}]);
  });

  it('keeps a white digit centered or moves around an opaque sticker using its own aperture', () => {
    const w=110,h=160, mask=new Uint8Array(w*h).fill(1);
    const centered=smartFrameDigitAnchor(mask,w,h);
    expect(centered).toEqual({x:w/2,y:h/2,fontSize:w*.53});
    for (let y=66;y<94;y++) for (let x=30;x<80;x++) mask[y*w+x]=0;
    const clear=smartFrameDigitAnchor(mask,w,h);
    const turned=smartFrameDigitAnchor(mask,w,h,true);
    for (const anchor of [clear, turned]) {
      expect(anchor.fontSize).toBeGreaterThan(w*.3);
      expect(mask[Math.floor(anchor.y)*w+Math.floor(anchor.x)]).toBe(1);
      expect(anchor.y).not.toBe(centered.y);
    }
  });

  it('keeps drawings and print assignment aligned without changing the saved six-distinct record', () => {
    const reverse={...smartFrameLayout(input,'reverse'), id:'reverse', paperSize:'4r'};
    const six={...smartFrameLayout(input,'six'), id:'six', paperSize:'4r'};
    const [a,b]=getFrameChoices([reverse,six]);
    expect(a.required).toBe(3);
    expect(b.required).toBe(3);
    const faces=Array.from({length:3},(_,i)=>({src:'pose'+(i+1)}));
    const plan=makePrintPlan(a,fillPhotoSlots(a.count,3,[],a.defaults),faces,'ORIGINAL');
    expect(plan.slotState.map(slot=>plan.photos[slot.photoIdx].src)).toEqual(['pose1','pose2','pose3','pose3','pose2','pose1']);
    expect(fillPhotoSlots(b.count,3,[],b.defaults)).toEqual([0,1,2,0,1,2]);
    expect(b.custom.slots.map(slot=>slot.source)).toEqual(source([1,2,3,1,2,3]));
    expect(six.slots.map(slot=>slot.source)).toEqual(source([1,2,3,4,5,6]));
    expect(six.slots[1].rotate).toBe(b.custom.slots[1].rotate);
  });

  it.each([4,5])('detects and saves a paired %i-pose frame without truncating either column', half => {
    const w=470,h=620,data=new Uint8ClampedArray(w*h*4).fill(255);
    const expected = [80,275].flatMap((x,i)=>Array.from({length:half},(_,j)=>[x,65+i*18+j*95]));
    for (const [x,y] of expected) for(let py=y;py<y+54;py++) for(let px=x;px<x+65;px++) data[(py*w+px)*4+3]=0;
    const openings = findSmartFrameHoles(data,w,h).reverse();
    expect(openings).toHaveLength(half*2);
    const paired=smartFrameLayout({width:w,height:h,slots:openings},'repeat','right');
    expect(paired.slots.map(slot=>[slot.x,slot.y])).toEqual(expected);
    expect(paired.slots.map(slot=>slot.source)).toEqual(source(Array.from({length:half*2},(_,i)=>i%half+1)));
    expect(paired.slots.map(slot=>slot.sourceRotate)).toEqual(Array(half*2).fill(-90));
    const payload=makeSmartFramePayload('/files/frames/synthetic.png',paired,'Kolase');
    expect(payload.layoutCount).toBe(half);
    expect(readSmartFrameSlots(payload.slotJson)).toHaveLength(half*2);
    expect(captureCountForFrame(getFrameChoices([{...paired,id:'paired'}])[0])).toBe(half);
  });
});

describe('Admin file workflow', () => {
  let host, root, upload, frames, save;
  const button = label => [...document.body.querySelectorAll('button')].find(btn => btn.textContent.trim() === label);
  const dialog = () => document.body.querySelector('[role=dialog]');
  const field = () => dialog().querySelector('input[type=text]');
  const alertText = () => [...dialog().querySelectorAll('[role=alert]')].map(el=>el.textContent).join(' ');
  const posts = () => backendRequest.mock.calls.filter(call=>call[2]?.method==='POST');
  const choosePattern = async label => act(async()=>[...dialog().querySelectorAll('.smart-frame-cards button')].find(b=>b.textContent.includes(label)).click());
  const click = async label => act(async () => button(label).click());
  const typeName = async value => {
    const el=field();
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    });
  };
  const selectFile = async (name='frame.png') => {
    const input=document.body.querySelector('input[type=file]');
    Object.defineProperty(input,'files',{configurable:true,value:[new File(['fake'],name,{type:'image/png'})]});
    await act(async () => input.dispatchEvent(new Event('change',{bubbles:true})));
  };
  const record = data => {
    // Match Go's receipt, whose JSON object key order can differ.
    const geometry = JSON.parse(data.slotJson);
    const slotJson = JSON.stringify({height:geometry.height,orientation:geometry.orientation,
      photoCount:geometry.photoCount,slots:geometry.slots,width:geometry.width});
    const saved = {...data,slotJson};
    frames = [...frames.filter(f=>f.id !== saved.id),saved];
    return saved;
  };
  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    frames = [{ id:'legacy-frame', name:'Bingkai Upload', active:true, imageUrl:'/files/frames/legacy.png',
      slotJson:JSON.stringify({width:1200,height:1800,slots:[]}) }];
    save = vi.fn(record);
    backendRequest.mockReset().mockImplementation(async (_path,_token,options) => {
      if (options.method === 'POST') return save(JSON.parse(options.body));
      return frames;
    });
    detectSmartFrameFile.mockReset().mockResolvedValue(input);
    upload=vi.fn().mockResolvedValue({ok:true,json:async()=>({data:{url:'/files/frames/uploaded.png'}})});
    vi.stubGlobal('fetch',upload);
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async ()=>root.render(<FrameManager adminToken="owner-fixture" canManage />));
    await click('Buat Baru');await click('Unggah file');
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();
  });
  it('requires a manual name before any upload and persists the exact name, active preset, and rotation', async () => {
    await selectFile();
    expect(dialog().textContent).toContain('6 kotak ditemukan');
    expect(field().labels[0].textContent).toBe('Nama bingkai');
    expect(field().required).toBe(true);
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
    expect([...dialog().querySelectorAll('.smart-frame-cards button strong')].map(b=>b.textContent)).toEqual(['111|111','121|212','123|123','123|321','123|231','123456']);
    const cards=[...dialog().querySelectorAll('.smart-frame-cards button')];
    const maskIds=[...dialog().querySelectorAll('svg mask')].map(mask=>mask.id);
    expect(new Set(maskIds).size).toBe(36);
    expect([...cards[4].querySelectorAll('svg g rect')].map(rect=>rect.getAttribute('fill'))).toEqual(['#e93241','#1c3150','#ff8000','#1c3150','#ff8000','#e93241']);
    expect([...cards[4].querySelectorAll('svg g text')].map(text=>[text.textContent,text.getAttribute('fill')])).toEqual([1,2,3,2,3,1].map(n=>[String(n),'#fff']));
    expect(button('□ Normal').getAttribute('aria-pressed')).toBe('true');
    await click('Simpan frame');
    expect(alertText()).toContain('Isi nama bingkai.');
    expect(field().getAttribute('aria-invalid')).toBe('true');
    await typeName('  \u200B  ');
    await click('Simpan frame');
    expect(alertText()).toContain('Isi nama bingkai.');
    await typeName('a'.repeat(101));
    await click('Simpan frame');
    expect(alertText()).toContain('maksimal 100 karakter');
    expect(upload).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
    await typeName('Bidikan belum disimpan');
    await click('Batal');
    expect(document.activeElement?.textContent).toContain('Pilih file');
    expect(upload).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
    await selectFile();
    expect(field().value).toBe('');
    await typeName('  Denim Biru 🎞️  ');
    await click('↶ Kiri');
    await choosePattern('123|231');
    await click('Simpan frame');
    expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0][0]).toBe('/api/admin/frames/upload?purpose=photo-frame');
    expect(posts()).toHaveLength(1);
    const payload=JSON.parse(posts()[0][2].body);
    expect(payload.id).toMatch(/^frame-upload-[0-9a-f]{32}$/);
    expect(payload.name).toBe('Denim Biru 🎞️');
    expect(payload.layoutCount).toBe(3);
    expect(JSON.parse(payload.slotJson).slots.map(s=>[s.source,s.sourceRotate])).toEqual(source([1,2,3,2,3,1]).map(p=>[p,90]));
    expect(payload.slotJson).not.toContain('previewMasks');
    expect(payload.slotJson).not.toContain('data:image');
    expect(dialog()).toBeNull();
    expect(host.querySelector('[aria-label="Denim Biru 🎞️"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Bingkai Upload"]')).not.toBeNull();
  });

  it('keeps the manual draft through rejected file replacement and uses successful replacement without extra writes', async () => {
    await selectFile();
    await typeName('Draft tidak hilang');
    await click('↶ Kiri');
    await choosePattern('123|321');
    detectSmartFrameFile.mockRejectedValueOnce(new Error('Ukuran file harus tepat 1200 × 1800 px.'));
    await click('Ganti file');
    await selectFile('salah.png');
    expect(alertText()).toContain('File sebelumnya tetap dipakai');
    expect(field().value).toBe('Draft tidak hilang');
    expect(button('↶ Kiri').getAttribute('aria-pressed')).toBe('true');
    expect(dialog().querySelector('[aria-pressed=true] strong').textContent).toBe('123|321');
    expect(dialog().querySelector('.jw-asset-smart-filename').textContent).toBe('my-frame.png');
    const swappedBlob = new Blob(['replacement'],{ type: 'image/png' });
    detectSmartFrameFile.mockResolvedValueOnce({...input,blob:swappedBlob,originalName:'baru.png',convertedColorKey:true});
    await click('Ganti file');
    await selectFile('baru.png');
    expect(alertText()).toBe('');
    expect(dialog().querySelector('.jw-asset-smart-filename').textContent).toBe('baru.png');
    expect(field().value).toBe('Draft tidak hilang');
    expect(upload).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
    await click('Simpan frame');
    const staged=upload.mock.calls[0][1].body.get('file');
    expect(staged.name).toBe('baru_transparent.png');
    expect(staged.size).toBe(swappedBlob.size);
    expect(JSON.parse(posts()[0][2].body).name).toBe('Draft tidak hilang');
    expect(JSON.parse(JSON.parse(posts()[0][2].body).slotJson).slots.map(slot=>slot.source)).toEqual(source([1,2,3,3,2,1]));
  });

  it('retains the draft after upload or record errors and retries without re-uploading accepted bytes', async () => {
    await selectFile();
    await typeName('Nama retry');
    await click('↷ Kanan');
    upload.mockRejectedValueOnce(new Error('RAW_UPSTREAM_KEY_DO_NOT_SHOW'));
    await click('Simpan frame');
    expect(alertText()).toContain('File bingkai belum terunggah.');
    expect(alertText()).not.toContain('RAW_UPSTREAM_KEY_DO_NOT_SHOW');
    expect(field().value).toBe('Nama retry');
    expect(posts()).toHaveLength(0);
    save.mockRejectedValueOnce(Object.assign(new Error('Server belum siap.'),{status:503}));
    await click('Simpan frame');
    expect(alertText()).toContain('Simpanan belum terkonfirmasi.');
    expect(field().value).toBe('Nama retry');
    expect(button('↷ Kanan').getAttribute('aria-pressed')).toBe('true');
    expect(upload).toHaveBeenCalledTimes(2);
    await click('Simpan frame');
    expect(upload).toHaveBeenCalledTimes(2);
    expect(posts()).toHaveLength(2);
    expect(JSON.parse(posts()[0][2].body).id).toBe(JSON.parse(posts()[1][2].body).id);
    expect(dialog()).toBeNull();
  });

  it('recovers a lost or malformed receipt by confirming the exact record instead of sending a duplicate write', async () => {
    await selectFile();
    await typeName('Hasil terputus');
    save.mockImplementationOnce(data => {
      record(data);
      return {received:true};
    });
    await click('Simpan frame');
    expect(alertText()).toContain('Simpanan belum terkonfirmasi.');
    expect(field().value).toBe('Hasil terputus');
    await click('Simpan frame');
    expect(posts()).toHaveLength(1);
    expect(upload).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('Bingkai “Hasil terputus” tersimpan.');
  });

  it('never overwrites an already stored frame that has changed after an unconfirmed reply', async () => {
    await selectFile();
    await typeName('Rancangan');
    save.mockImplementationOnce(data => {
      record({...data,name:'Nama dari Owner lain'});
      throw new Error('koneksi terputus');
    });
    await click('Simpan frame');
    await click('Simpan frame');
    expect(alertText()).toContain('Bingkai sudah tersimpan dengan data lain.');
    expect(field().value).toBe('Rancangan');
    expect(upload).toHaveBeenCalledOnce();
    expect(posts()).toHaveLength(1);
    await click('Batal');
    expect(host.textContent).toContain('Nama dari Owner lain');
    expect(host.textContent).not.toContain('Rancangan');
    expect(frames).toHaveLength(2);
  });
});
