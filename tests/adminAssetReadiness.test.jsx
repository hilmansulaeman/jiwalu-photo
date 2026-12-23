// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import { rasterFromAdminFilterSource, readAdminFilterSample } from '../src/utils/adminFilterSample.js';
import { manualVoucherPayload, voucherSaveMatches } from '../src/utils/adminManualVoucher.js';

vi.mock('../src/utils/adminFilterSample.js',async()=>({
  ...await vi.importActual('../src/utils/adminFilterSample.js'),
  rasterFromAdminFilterSource:vi.fn(), readAdminFilterSample:vi.fn(),
}));
vi.mock('../src/utils/supabaseClient', () => ({ supabase:null }));
const reply = (data, status=200) => Promise.resolve({ok:status >= 200 && status < 300, status, json:async()=>({data})});
const btn = name => [...document.querySelectorAll('button')].find(el=>el.textContent.trim() === name);
const click = node => act(async()=>node.click());
let host, root, api, fixture, role;
const rawVoucher = {code:'PROOF_24', name:'Uji', type:'fixed', value:'12500', usageLimit:'2', active:true, startsAt:'', endsAt:''};
const valid = manualVoucherPayload(rawVoucher);
function reqs(path,method='GET') {
  return api.mock.calls.filter(([url,opts])=>new URL(url, location.href).pathname === path && (opts?.method || 'GET') === method);
}
async function open(path) {
  history.replaceState({},'',path);
  await act(async()=>root.render(<AdminDashboard/>));
}
async function type(selector,value) {
  const el = document.querySelector(selector);
  await act(async()=> {
    Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set.call(el,value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input',{bubbles:true}));
  });
}
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const bag = new Map();
  vi.stubGlobal('localStorage',{getItem:k=>bag.get(k)??null,setItem:(k,v)=>bag.set(k,String(v)),removeItem:k=>bag.delete(k)});
  localStorage.setItem('urbanmenphoto_admin_token','offline-fixture-only');
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null);
  rasterFromAdminFilterSource.mockReset().mockResolvedValue({width:768,height:576,pixels:[201,38,67,224]});
  readAdminFilterSample.mockReset();
  role='owner';
  fixture=()=>reply([]);
  api=vi.fn((url, opts={})=>{
    const path= new URL(url,location.href).pathname;
    if(path==='/api/admin/auth/me') return reply({role,email:'fixture@example.invalid'});
    return fixture(path,opts);
  });
  vi.stubGlobal('fetch',api);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  if (root) await act(async()=>root.unmount());
  host?.remove(); history.replaceState({},'','/');
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('OpenSpec 2.4: only effects supported by the photo renderer',()=>{
  function measure() {
    const output = new Map();
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function() {
      const canvas = this;
      return {
        clearRect:()=>output.delete(canvas),
        drawImage:raster=>output.set(canvas,new Uint8ClampedArray(raster.pixels)),
        getImageData:()=>({data:new Uint8ClampedArray(output.get(canvas))}),
        putImageData:({data})=>output.set(canvas,data),
      };
    });
    return () => [...host.querySelectorAll('.admin-filter-card canvas')].map(canvas=>[...output.get(canvas)]);
  }
  async function chooseFile(file) {
    const input=host.querySelector('main input[type="file"]');
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
  }
  const selectedRaster = {width:768,height:576,pixels:[42,173,103,255]};
  it('compares all five effects on the same local photo without a catalog read or unsupported actions',async()=>{
    const readPixels=measure();
    await open('/admin/filters');
    const grid=host.querySelector('[aria-label="Efek di booth"]');
    expect([...grid.querySelectorAll('figcaption')].map(el=>el.textContent)).toEqual(['Original','Hitam putih','Hangat','Vintage','Dingin']);
    expect(grid.querySelectorAll('button')).toHaveLength(0);
    expect([...grid.querySelectorAll('canvas')].every(canvas=>canvas.width===768 && canvas.height===576 && !canvas.hidden)).toBe(true);
    expect(rasterFromAdminFilterSource.mock.calls[0][0]).toMatch(/^(?:data:image\/svg\+xml|\/src\/assets\/booth-filter-sample\.svg\?inline)/);
    const [original,grayscale,...colors]=readPixels();
    expect(original).toEqual([201,38,67,224]);
    expect(grayscale).toEqual([75,75,75,224]);
    expect(new Set(colors.map(rgb=>rgb.join())).size).toBe(3);
    expect(colors.every(rgb=>rgb[3]===224)).toBe(true);
    expect(reqs('/api/admin/filters')).toHaveLength(0);
    expect(api.mock.calls.every(([,o])=>!o?.method || o.method === 'GET')).toBe(true);
  });
  it('uses the chosen photo on all presets, keeps it on invalid replacement, and resets to the original sample',async()=>{
    const readPixels=measure();
    await open('/admin/filters');
    const defaultPixels=readPixels();
    const input=host.querySelector('main input[type="file"]');
    const choose=vi.spyOn(input,'click').mockImplementation(()=>{});
    await click(btn('Pakai foto contoh'));
    expect(choose).toHaveBeenCalledTimes(1);
    const file=new File(['offline-test-only'],'private-name.png',{type:'image/png'});
    const initialRequests=api.mock.calls.length;
    readAdminFilterSample.mockResolvedValueOnce(selectedRaster);
    await chooseFile(file);
    expect(readAdminFilterSample.mock.calls[0][0]).toBe(file);
    const userPixels=readPixels();
    expect(userPixels.every((rgb,i)=>rgb.join()!==defaultPixels[i].join())).toBe(true);
    expect(userPixels[0]).toEqual([42,173,103,255]);
    expect(userPixels[1]).toEqual([140,140,140,255]);
    expect(host.textContent).not.toContain('private-name.png');
    readAdminFilterSample.mockRejectedValueOnce(new Error('Pilih foto JPG atau PNG.'));
    await chooseFile(new File(['<svg />'],'bad.svg',{type:'image/svg+xml'}));
    expect(host.querySelector('main [role="alert"]').textContent).toContain('Pilih foto JPG atau PNG.');
    expect(readPixels()).toEqual(userPixels);
    await click(btn('Kembalikan contoh bawaan'));
    expect(readPixels()).toEqual(defaultPixels);
    expect(host.querySelector('main [role="alert"]')).toBeNull();
    expect(document.activeElement).toBe(btn('Pakai foto contoh'));
    expect(api.mock.calls).toHaveLength(initialRequests);
  });
  it('cancels an obsolete selection and ignores a late result after restoring the default',async()=>{
    const readPixels=measure();
    const late=[];
    readAdminFilterSample.mockImplementation((_,signal)=>new Promise(resolve=>late.push({signal,resolve})));
    await open('/admin/filters');
    const defaults=readPixels();
    for (const name of ['first.png','second.png']) await chooseFile(new File(['x'],name,{type:'image/png'}));
    expect(late[0].signal.aborted).toBe(true);
    expect(host.querySelector('[aria-label="Efek di booth"]').getAttribute('aria-busy')).toBe('true');
    await act(async()=>late[0].resolve(selectedRaster));
    expect(readPixels()).toEqual(defaults);
    await click(btn('Kembalikan contoh bawaan'));
    expect(late[1].signal.aborted).toBe(true);
    await act(async()=>late[1].resolve(selectedRaster));
    expect(readPixels()).toEqual(defaults);
    expect(host.querySelector('[aria-label="Efek di booth"]').getAttribute('aria-busy')).toBe('false');
  });
  it('does not register legacy CSS or name collisions on a failed or successful optional read',async()=>{
    role='staff';let fail=true;
    fixture=(path)=> path==='/api/admin/filters' ? reply(fail ? null : [
      {name:'Original',active:true,css:'blur(50px)'},{name:'Lampau',active:true,css:'brightness(9)'},
    ],fail?503:200):reply([]);
    await open('/admin/filters');
    await click(btn('Filter kustom lama'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('Daftar lama tidak dapat dimuat');
    expect(host.querySelectorAll('[aria-label="Efek di booth"] li')).toHaveLength(5);
    fail=false;await click(btn('Muat ulang daftar lama'));
    expect(host.querySelector('.admin-filter-legacy ul').textContent).toContain('Lampau');
    expect(host.querySelector('[aria-label="Efek di booth"]').textContent).not.toContain('Lampau');
    expect(host.querySelector('.admin-filter-legacy').innerHTML).not.toContain('blur');
    expect(host.querySelector('main form')).toBeNull();
  });
});

describe('OpenSpec 2.4: stored GIF assets stay distinct from booth media',()=>{
  it('keeps a legacy bookmark safe and lists untouched assets when the operator opens the canonical preview',async()=>{
    const frame={id:'custom_abc123',name:'Koleksi uji',active:false,slotJson:'[]',imageUrl:'/files/frames/sample.png'};
    fixture=(path)=>path==='/api/admin/frames_gif' || path==='/api/admin/frame-gif-artwork' ? reply([frame])
      : path==='/api/settings' ? reply({kioskName:'Booth synth'}) : reply([]);
    await open('/admin/frame_gif/kelola?dialog=ubah');
    expect(location.pathname+location.search).toBe('/admin/frame_gif');
    expect(host.querySelector('main').textContent).not.toMatch(/terpisah dari GIF dan LIVE hasil sesi foto|Tanggal mengikuti pembaruan terakhir/);
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(reqs('/api/admin/frame-gif-artwork')).toHaveLength(0);
    await click(host.querySelector('a[href="/admin/frame_gif?dialog=lihat"]'));
    const dialog=host.querySelector('[role=dialog]');
    expect(dialog.querySelector('img').alt).toBe('Pratinjau frame Koleksi uji');
    expect(dialog.querySelector('input[type=file]')).toBeNull();
    expect(reqs('/api/admin/frame-gif-artwork')).toHaveLength(1);
    expect(api.mock.calls.every(([,o])=>!o?.method || o.method==='GET')).toBe(true);
    expect(api.mock.calls.some(([u])=>/finalize|dslr|\/api\/payments/.test(u))).toBe(false);
  });
});

describe('OpenSpec 2.4: a deliberate, validated manual voucher',()=>{
  it.each([
    [{type:'something'},'Pilih tipe'],[{value:'0'},'lebih dari 0'],[{value:'1.5'},'bilangan bulat'],
    [{value:'9007199254740992'},'bilangan bulat'],[{type:'percent',value:'101'},'1 dan 100'],
    [{usageLimit:'-1'},'Kuota'],[{usageLimit:'1.5'},'Kuota'],[{endsAt:'2027-02-31'},'Tanggal berlaku'],
    [{startsAt:'2027-04-03',endsAt:'2027-04-02'},'sebelum'],[{code:'A B'},'1–32'],
  ])('rejects invalid draft %j', (patch,msg)=>{
    expect(()=>manualVoucherPayload({...rawVoucher,...patch})).toThrow(msg);
  });
  it('accepts an unlimited quota, inclusive one-day WIB, and only the saved matching canonical record',()=>{
    const p=manualVoucherPayload({...rawVoucher,startsAt:'2027-03-05',endsAt:'2027-03-05',usageLimit:'',value:100,type:'percent',name:''});
    expect(p).toMatchObject({usageLimit:0,startsAt:'2027-03-04T17:00:00.000Z',endsAt:'2027-03-05T16:59:59.999Z'});
    const record={...p,id:'one',name:p.code};
    expect(voucherSaveMatches(record,p)).toBe(true);
    expect(voucherSaveMatches({...record,value:90},p)).toBe(false);
    expect(voucherSaveMatches(record,{...p,id:'another'})).toBe(false);
    expect(voucherSaveMatches({...record,endsAt:null},p)).toBe(false);
  });
  it('keeps invalid dates and quotas from becoming a write, rejects a duplicate code, then confirms one manual save',async()=>{
    const endpoint='/api/admin/vouchers';let wait;let fail=true;
    fixture=(path,o)=>path===endpoint && o.method==='POST' ? fail ? reply(null,409)
      : new Promise(resolve=>{wait=()=>resolve(reply({...JSON.parse(o.body),id:'fixture',name:JSON.parse(o.body).code}));}) : reply([]);
    await open('/admin/voucher');
    expect(host.querySelector('main input[type="file"]')).toBeNull();
    await click(btn('Buat Voucher Tunai'));
    const dlg=()=>document.querySelector('[role="dialog"]');
    await type('input[name="code"]','TEST');
    await type('input[name="value"]','3000');
    await type('input[name="usageLimit"]','-1');
    await click(btn('Simpan Voucher'));
    expect(dlg().querySelector('[role="alert"]').textContent).toContain('Kuota');
    await type('input[name="usageLimit"]','2');
    await type('input[aria-label="Mulai berlaku (WIB)"]','31/02/2027');
    await click(btn('Simpan Voucher'));expect(dlg().querySelector('[role="alert"]').textContent).toMatch(/tanggal yang valid/i);
    expect(reqs(endpoint,'POST')).toHaveLength(0);
    await type('input[aria-label="Mulai berlaku (WIB)"]','01/03/2027');
    await click(btn('Simpan Voucher'));
    expect(dlg().querySelector('[role="alert"]').textContent).toContain('sudah digunakan');
    expect(dlg().querySelector('input[name="code"]').value).toBe('TEST');
    await type('input[name="code"]','NEW');fail=false;
    const submit=dlg().querySelector('form');
    await act(async()=>{for(let i=0;i<2;i++)submit.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    expect(reqs(endpoint,'POST')).toHaveLength(2); // one rejected TEST and one pending NEW
    expect(dlg().querySelector('fieldset').disabled).toBe(true);
    expect(host.textContent).not.toContain('berhasil disimpan');
    await act(async()=>wait());
    expect(dlg()).toBeNull(); expect(host.textContent).toContain('Voucher NEW berhasil disimpan');
  });
  it('keeps an existing voucher on a malformed acknowledgement without silent import or a duplicate create',async()=>{
    const row={...valid,id:'v-24',name:'Uji'};
    fixture=(path,o)=> path==='/api/admin/vouchers' ? reply([row]) : path==='/api/admin/vouchers/v-24' && o.method==='PUT' ? reply({ok:true}):reply([]);
    await open('/admin/voucher');await click(btn('Edit'));
    await type('input[name="value"]','15000');await click(btn('Simpan Voucher'));
    expect(document.querySelector('[role="dialog"] [role="alert"]').textContent).toContain('belum terkonfirmasi');
    expect(document.querySelector('[role="dialog"] input[name="value"]').value).toBe('15000');
    expect(reqs('/api/admin/vouchers','POST')).toHaveLength(0);
    expect(reqs('/api/admin/vouchers/v-24','PUT')).toHaveLength(1);
  });
});
