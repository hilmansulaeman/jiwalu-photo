// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import FrameManager from '../src/components/FrameManager.jsx';
import { backendRequest } from '../src/utils/backendApi.js';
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
    const payload = makeSmartFramePayload('/files/frame.png', mapped);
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
    const payload=makeSmartFramePayload('/files/frames/synthetic.png',paired);
    expect(payload.layoutCount).toBe(half);
    expect(readSmartFrameSlots(payload.slotJson)).toHaveLength(half*2);
    expect(captureCountForFrame(getFrameChoices([{...paired,id:'paired'}])[0])).toBe(half);
  });
});

describe('Admin file workflow', () => {
  let host, root, upload;
  const button = label => [...host.querySelectorAll('button')].find(btn => btn.textContent.trim() === label);
  const click = async label => act(async () => button(label).click());
  const selectFile = async () => {
    const input=host.querySelector('input[type=file]');
    Object.defineProperty(input,'files',{configurable:true,value:[new File(['fake'],'frame.png',{type:'image/png'})]});
    await act(async () => input.dispatchEvent(new Event('change',{bubbles:true})));
  };
  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    backendRequest.mockReset().mockResolvedValue([]);
    detectSmartFrameFile.mockReset().mockResolvedValue(input);
    upload=vi.fn().mockResolvedValue({ok:true,json:async()=>({data:{url:'/local/frame.png'}})});
    vi.stubGlobal('fetch',upload);
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async ()=>root.render(<FrameManager adminToken="owner-fixture"/>));
    await click('Buat Baru');await click('Add from files');
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();
  });
  it('does not upload or save until confirmation, and persists exact active preset and rotation', async () => {
    await selectFile();
    expect(host.querySelector('[role=dialog]').textContent).toContain('6 kotak ditemukan');
    expect([...host.querySelectorAll('.smart-frame-cards button strong')].map(b=>b.textContent)).toEqual(['111|111','121|212','123|123','123|321','123|231','123456']);
    const cards=[...host.querySelectorAll('.smart-frame-cards button')];
    const maskIds=[...host.querySelectorAll('svg mask')].map(mask=>mask.id);
    expect(new Set(maskIds).size).toBe(36);
    expect([...cards[4].querySelectorAll('svg g rect')].map(rect=>rect.getAttribute('fill'))).toEqual(['#e93241','#1c3150','#ff8000','#1c3150','#ff8000','#e93241']);
    expect([...cards[4].querySelectorAll('svg g text')].map(text=>[text.textContent,text.getAttribute('fill')])).toEqual([1,2,3,2,3,1].map(n=>[String(n),'#fff']));
    expect(button('□ Normal').getAttribute('aria-pressed')).toBe('true');
    await click('Batal');
    expect(upload).not.toHaveBeenCalled();
    expect(backendRequest.mock.calls.filter(call=>call[2]?.method==='POST')).toHaveLength(0);
    await selectFile();
    await click('↶ Kiri');
    await act(async()=>[...host.querySelectorAll('.smart-frame-cards button')].find(b=>b.textContent.includes('123|231')).click());
    await click('Simpan frame');
    expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0][0]).toBe('/api/admin/frames/upload?purpose=photo-frame');
    const saves=backendRequest.mock.calls.filter(call=>call[2]?.method==='POST');
    expect(saves).toHaveLength(1);
    const payload=JSON.parse(saves[0][2].body);
    expect(payload.layoutCount).toBe(3);
    expect(JSON.parse(payload.slotJson).slots.map(s=>[s.source,s.sourceRotate])).toEqual(source([1,2,3,2,3,1]).map(p=>[p,90]));
    expect(payload.slotJson).not.toContain('previewMasks');
    expect(payload.slotJson).not.toContain('data:image');
  });
});
