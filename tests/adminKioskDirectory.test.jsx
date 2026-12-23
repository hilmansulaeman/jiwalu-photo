// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, describe, test, expect, vi } from 'vitest';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import { projectCatalog, projectKioskName } from '../src/components/AdminKioskDirectory.jsx';

vi.mock('../src/utils/supabaseClient', () => ({supabase:null}));
let host, root, token, role, kiosk, photos, gifs, failPhoto, fetcher, finishAuth;
const wrap = (value, status=200) => Promise.resolve({ok:status>=200 && status<300, status, json:async()=>({data:value})});
const row = (id, active=true, extra={}) => ({id,active,name:id,imageUrl:'',slotJson:'[]',...extra});
const pathOf = url => new URL(url, location.href).pathname;
const reads = () => fetcher.mock.calls.map(([u])=>pathOf(u));
const button = text => [...host.querySelectorAll('main button')].find(el => el.textContent.trim() === text);
const click = el => act(async()=>el.click());
const retired = ['/admin/frame_gif/lihat','/admin/frame_gif/kelola','/admin/frame_gif_view','/admin/frame_gif_manage'];
const select = (el,value) => act(async()=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));});
const open = async path => {history.replaceState({},'',path);await act(async()=>root.render(<AdminDashboard/>));};
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('requestAnimationFrame', fn=>setTimeout(fn,0));
  const bag=new Map();vi.stubGlobal('localStorage',{getItem:k=>bag.get(k)??null,setItem:(k,v)=>bag.set(k,String(v)),removeItem:k=>bag.delete(k)});
  token='fixture-token-only';localStorage.setItem('urbanmenphoto_admin_token',token);role='owner';finishAuth=null;
  kiosk={kioskName:'Booth Anggrek',licenseKey:'NOT-FOR-DISPLAY',adminPin:'NOT-FOR-DISPLAY',printPrice:9999999};
  photos=[row('A'),row('B',false)];gifs=[row('Satu',false,{updatedAt:'2026-12-22T01:40:00Z'}),row('Dua',true,{updatedAt:'2025-01-01T05:00:00Z',createdAt:'2030-01-01T05:00:00Z'})];
  failPhoto=false;
  fetcher=vi.fn((url, options={})=>{
    const path=pathOf(url);
    if((options.method||'GET') !== 'GET') throw new Error('directory made a write');
    if(path==='/api/admin/auth/me') return finishAuth ? new Promise(resolve=>{finishAuth=resolve;}) : wrap({role,email:'fixture@example.invalid'});
    if(path==='/api/settings') return wrap(kiosk);
    if(path==='/api/admin/frames') return failPhoto?wrap(null,503):wrap(photos);
    if(path==='/api/admin/frames_gif' || path==='/api/admin/frame-gif-artwork') return wrap(gifs);
    return wrap({});
  });
  vi.stubGlobal('fetch',fetcher);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();history.replaceState({},'','/');vi.unstubAllGlobals();vi.restoreAllMocks();
});
describe('real single-installation kiosk directories',()=>{
  test('numbers the one returned installation, counts inactive photos too, never invents commercial data, searches the name locally',async()=>{
    await open('/admin/kiosks');
    const table=host.querySelector('table[aria-label="Daftar Kiosk"]');
    expect([...table.querySelectorAll('thead th')].map(n=>n.textContent)).toEqual(['No.','Nama Kiosk','Jumlah Frame','Lisensi','Harga per Cetak','Tanggal Kedaluwarsa','Aksi']);
    expect(table.querySelector('[scope="row"]').textContent).toContain('Booth Anggrek');
    expect(table.textContent).toContain('2 frame');expect(table.querySelectorAll('.sr-only')).toHaveLength(3);
    expect(host.textContent).not.toContain('NOT-FOR-DISPLAY');expect(host.textContent).not.toContain('9999999');
    expect(reads().sort()).toEqual(['/api/admin/auth/me','/api/admin/frames','/api/settings'].sort());
    expect(fetcher.mock.calls.find(([u])=>pathOf(u)==='/api/settings')[1].headers.Authorization).toBeUndefined();
    const input=host.querySelector('input[type="search"]');
    const type=value=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
    await type('  aNgGReK '); expect(table.querySelector('[scope="row"]')).not.toBeNull();
    await type('Ketapang');expect(table.textContent).toContain('Tidak ada kiosk yang cocok.');
    await click(button('Hapus pencarian'));expect(input.value).toBe('');expect(document.activeElement).toBe(input);
    expect(reads()).toHaveLength(3);
    await click(host.querySelector('a[href="/admin/kiosk"]'));expect(location.pathname).toBe('/admin/kiosk');expect(host.querySelector('#kiosk-kioskName')?.value).toBe('Booth Anggrek');
    await click(button('Kembali ke Daftar Kiosk'));expect(location.pathname).toBe('/admin/kiosks');
  });
  test('distinguishes unread counts, a valid empty catalog, a failed identity and zero search matches',async()=>{
    failPhoto=true;kiosk={kioskName:' '};await open('/admin/kiosks');
    expect(host.querySelector('main [role=alert]').textContent).toContain('Jumlah frame foto');
    expect(host.textContent).toContain('Kios lokal');expect(host.textContent).not.toContain('0 frame');
    failPhoto=false;photos=[];await click(button('Coba lagi'));expect(host.textContent).toContain('0 frame');
    photos=null;kiosk={kioskName:42};history.pushState({},'','/admin/frame_gif');await act(async()=>window.dispatchEvent(new PopStateEvent('popstate')));
    expect(host.querySelector('main [role=alert]').textContent).toContain('Nama kiosk');expect(host.textContent).not.toContain('Tidak ada kiosk yang cocok');expect(host.querySelector('main a[href="/admin/frame_gif?dialog=ubah"]')).toBeNull();
  });
  test('uses actual updatedAt and the two canonical dialogs without any legacy workspace surface',async()=>{
    gifs[0].imageUrl='/files/frames/first.png';gifs[1].imageUrl='/files/frames/second.gif';
    await open('/admin/frame_gif');
    expect(host.querySelector('time').dateTime).toBe('2026-12-22T01:40:00.000Z');
    expect(host.querySelector('time').textContent).toMatch(/08[.:]40 WIB/);
    const footer=host.querySelector('.jw-kiosk-footer');
    expect(footer.textContent).toBe('1–1 dari 1 kiosk');
    expect(footer.querySelector('p')).toBeNull();
    expect(reads().sort()).toEqual(['/api/admin/auth/me','/api/admin/frames_gif','/api/settings'].sort());
    expect(host.textContent).not.toContain('Kelola koleksi lama');
    expect(host.querySelector('a[href="/admin/frame_gif/kelola"]')).toBeNull();
    await click(host.querySelector('a[href="/admin/frame_gif?dialog=lihat"]'));
    expect(location.pathname+location.search).toBe('/admin/frame_gif?dialog=lihat');
    const view=host.querySelector('[role=dialog]');
    expect(view.textContent).toContain('Booth Anggrek');
    expect(view.querySelector('input[type=file]')).toBeNull();
    expect(view.textContent).not.toContain('Perbarui Frame GIF');
    const choice=view.querySelector('select');
    expect([...choice.options].map(v=>v.textContent)).toEqual(['Pilih frame…','1. Satu (nonaktif)','2. Dua']);
    expect(choice.value).toBe('');
    await select(choice,'Dua');expect(view.querySelector('img').alt).toBe('Pratinjau frame Dua');
    await select(choice,'Satu');expect(view.querySelector('img').alt).toBe('Pratinjau frame Satu');
    await click([...view.querySelectorAll('button')].find(b=>b.textContent==='Tutup pratinjau'));
    await act(async()=>new Promise(r=>setTimeout(r,30)));
    expect(location.pathname+location.search).toBe('/admin/frame_gif');
    await click(host.querySelector('a[href="/admin/frame_gif?dialog=ubah"]'));
    const edit=host.querySelector('[role=dialog]');
    expect(edit.textContent).toContain('Ubah Frame GIF');
    expect(edit.querySelector('input[type=file]')).not.toBeNull();
    expect([...edit.querySelector('select').options].map(v=>v.value)).toEqual(['','Satu','Dua']);
    await select(edit.querySelector('select'),'Satu');expect(edit.querySelector('img').alt).toBe('Pratinjau frame Satu');
    await click([...edit.querySelectorAll('button')].find(b=>b.textContent==='Batal'));
    await act(async()=>new Promise(r=>setTimeout(r,30)));
    expect(location.pathname+location.search).toBe('/admin/frame_gif');
    expect(reads().some(p=>/sessions|customer|gallery|payment/.test(p))).toBe(false);
    expect(fetcher.mock.calls.every(([,opts])=>!opts.method||opts.method==='GET')).toBe(true);
  });
  test.each(retired)('replaces retired bookmark %s without carrying a dialog or adding history',async route=>{
    const before=history.length;
    await open(route+'/?dialog=ubah#old');
    expect(location.pathname+location.search+location.hash).toBe('/admin/frame_gif');
    expect(history.length).toBe(before);
    expect(host.querySelector('table[aria-label="Daftar Frame GIF"]')).not.toBeNull();
    expect(host.querySelector('[role=dialog], [data-admin-assets="gif"]')).toBeNull();
    expect(reads()).not.toContain('/api/admin/frame-gif-artwork');
  });
  test('replaces a retired entry revisited through history while already on the canonical list',async()=>{
    await open('/admin/frame_gif');
    await act(async()=>{history.pushState({jiwaluGifDialog:'ubah'},'','/admin/frame_gif/kelola?dialog=ubah');window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(location.pathname+location.search).toBe('/admin/frame_gif');
    expect(host.querySelector('[role=dialog], [data-admin-assets="gif"]')).toBeNull();
    expect(reads().sort()).toEqual(['/api/admin/auth/me','/api/admin/frames_gif','/api/settings'].sort());
  });
  test.each(['/admin/kiosks','/admin/frame_gif',...retired,'/admin/frame_gif?dialog=ubah','/admin/frame_gif?dialog=lihat'])('waits for verified owner and excludes staff from %s',async path=>{
    finishAuth=true;await open(path);expect(reads()).toEqual(['/api/admin/auth/me']);expect(host.querySelector('.jw-kiosk-index')).toBeNull();
    await act(async()=>finishAuth({ok:true,status:200,json:async()=>({data:{role:'staff',email:'staff@example.invalid'}})}));
    expect(host.querySelector('.jw-kiosk-index')).toBeNull();expect(host.querySelector('[data-admin-assets="gif"], [role=dialog]')).toBeNull();
    expect(reads()).not.toContain('/api/admin/frames');expect(reads()).not.toContain('/api/admin/frames_gif');
    expect(reads()).not.toContain('/api/admin/frame-gif-artwork');expect(location.pathname).toBe('/admin');
  });
  test('ignores zero, createdAt, timezone-free, invalid and conflicting dates instead of guessing last changed',()=>{
    const invalid=['0001-01-01T00:00:00Z','2025-02-31T12:00:00Z','2026-01-01T24:00:00Z','2026-01-01T12:00:00','bogus',null,undefined];
    expect(projectCatalog(invalid.map((d,i)=>row('x'+i,true,{updatedAt:d,createdAt:'2099-01-01T00:00:00Z'})),true)).toEqual({count:invalid.length,last:null});
    expect(projectCatalog([],true)).toEqual({count:0,last:null});expect(()=>projectCatalog([row('A'),row('A')],false)).toThrow();expect(()=>projectKioskName([])).toThrow();expect(()=>projectKioskName({data:null})).toThrow();
  });
});
