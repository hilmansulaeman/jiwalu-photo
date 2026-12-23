// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import AdminGifArtworkDialog from '../src/components/AdminGifArtworkDialog.jsx';
import {gifArtworkDraft,blankGifArtwork,inspectGifPng,previewGifArt,GIF_ART_PRESETS,GIF_ART_MAX_BYTES,readGifResizeSource,resizeGifArtwork} from '../src/utils/adminGifArtwork.js';
vi.mock('../src/utils/adminGifArtwork.js',async()=>({...await vi.importActual('../src/utils/adminGifArtwork.js'),gifArtworkDraft:vi.fn(),blankGifArtwork:vi.fn(),readGifResizeSource:vi.fn(),resizeGifArtwork:vi.fn()}));
const base='https://fixture.example.invalid',endpoint=base+'/api/admin/frame-gif-artwork',url='data:image/png;base64,c3ludGhldGlj';
const row=(id)=>({id,name:'Frame '+id,slotJson:'[{"x":10}]',active:false,updatedAt:'2026-12-01T02:00:30Z',createdAt:'2026-01-01T00:00:00Z',imageUrl:'/files/frames/'+id+'.png'});
const data=(width=100,height=80)=>({file:new Blob(['synthetic'],{type:'image/png'}),url,width,height});
const reply=(v,status=200)=>Promise.resolve({ok:status>=200&&status<300,status,json:async()=>({data:v})});
let host,root,rows,api,onSaved,onClose,send;
const dialog=()=>document.querySelector('[role=dialog]');
const named=(text)=>[...dialog().querySelectorAll('button')].find(b=>b.textContent.trim()===text);
const click=e=>act(async()=>e.click());
const open=mode=>act(async()=>root.render(<AdminGifArtworkDialog kioskName="Booth Melati" apiBase={base} token="fixture-only" mode={mode} onClose={onClose} onSaved={onSaved}/>));
const writes=()=>api.mock.calls.filter(([,o])=>o?.method);
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');host.className='jiwalu-admin-shell';document.body.append(host);root=createRoot(host);
 rows=[row('first'),row('other')];onSaved=vi.fn();onClose=vi.fn();send=()=>reply(null,503);
 blankGifArtwork.mockReset().mockImplementation((w,h)=>Promise.resolve(data(w,h)));
 gifArtworkDraft.mockReset().mockResolvedValue(data());
 readGifResizeSource.mockReset().mockImplementation(value=>Promise.resolve(value instanceof Blob?value:new Blob(['original artwork'],{type:'image/png'})));
 resizeGifArtwork.mockReset().mockImplementation((_,w,h)=>Promise.resolve({...data(w,h),resizedFrom:{width:1920,height:1080}}));
 api=vi.fn((u,o={})=>{if(u!==endpoint)throw new Error('other endpoint');return o.method?send(o):reply(rows);});vi.stubGlobal('fetch',api);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('new GIF artwork dialogs',()=>{
 it('view shows only actual frame, explicitly chooses one of multiple, no editing or mutation',async()=>{
  await open('lihat');expect(dialog().textContent).toContain('Booth Melati');expect(dialog().querySelector('img')).toBeNull();expect(dialog().querySelector('input[type=file]')).toBeNull();
  const s=dialog().querySelector('select');await act(async()=>{s.value='other';s.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(dialog().querySelector('img').src).toBe(base+'/files/frames/other.png');expect(writes()).toHaveLength(0);
 });
 it('empty is honest and a local transparent preset is only stored when Save is pressed',async()=>{
  rows=[];await open('ubah');const save=named('Perbarui Frame GIF');
  expect(dialog().textContent).toContain('Belum ada frame GIF.');expect(save.disabled).toBe(true);
  expect(dialog().querySelectorAll('.jw-gif-preset-row button')).toHaveLength(9);
  const p=dialog().querySelector('[aria-label="4:3 Portrait 1080 × 1440 px"]');await click(p);
  expect(dialog().querySelector('figcaption').textContent).toBe('1080 × 1440 px');expect(writes()).toHaveLength(0);expect(save.disabled).toBe(false);
  send=opts=>{const id=opts.body.get('id');expect(id).toMatch(/^custom_[0-9a-f]{32}$/);expect(opts.method).toBe('POST');expect(opts.body.has('updatedAt')).toBe(false);expect(opts.headers['Content-Type']).toBeUndefined();
    return reply({...row(id),name:'Frame GIF',active:true,slotJson:'[]',imageUrl:url});};await click(save);expect(writes()).toHaveLength(1);expect(onSaved).toHaveBeenCalledTimes(1);
 });
 it('updates the selected ID only and retains draft after invalid receipt; a verified readback prevents a second write',async()=>{
  await open('ubah');expect(named('Ganti Frame').disabled).toBe(true);
  const s=dialog().querySelector('select');await act(async()=>{s.value='other';s.dispatchEvent(new Event('change',{bubbles:true}));});
  await click(dialog().querySelector('[aria-label="1:1 Persegi 1080 × 1080 px"]'));
  send=o=>{expect(o.method).toBe('PUT');expect(o.body.get('id')).toBe('other');expect(o.body.get('updatedAt')).toBe(rows[1].updatedAt);return reply({...rows[0],imageUrl:url});};
  await click(named('Perbarui Frame GIF'));expect(dialog().querySelector('[role=alert]').textContent).toContain('belum terkonfirmasi');expect(onSaved).not.toHaveBeenCalled();
  rows[1]={...rows[1],imageUrl:url,updatedAt:'2026-12-01T02:00:31Z'};await click(named('Perbarui Frame GIF'));expect(writes()).toHaveLength(1);expect(onSaved).toHaveBeenCalledTimes(1);
 });
 it('stale save blocks further mutation; retry refreshes selection instead of force-overwriting',async()=>{
  rows=[row('single')];await open('ubah');await click(dialog().querySelector('[aria-label="1:1 Persegi 1080 × 1080 px"]'));send=()=>reply({},409);
  await click(named('Perbarui Frame GIF'));expect(named('Perbarui Frame GIF').disabled).toBe(true);expect(onSaved).not.toHaveBeenCalled();
  rows=[];await click(named('Muat ulang koleksi'));expect(dialog().textContent).toContain('Belum ada frame GIF.');expect(writes()).toHaveLength(1);
 });
 it('cancel after replacement does not write, and invalid replacement cannot leave an earlier preset savable',async()=>{
  rows=[row('single')];await open('ubah');const preset=dialog().querySelector('[aria-label="1:1 Persegi 1080 × 1080 px"]');await click(preset);
  gifArtworkDraft.mockRejectedValueOnce(new Error('PNG tidak transparan.'));const input=dialog().querySelector('input[type=file]');Object.defineProperty(input,'files',{value:[new File(['x'],'x.png')]});
  await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));expect(named('Perbarui Frame GIF').disabled).toBe(true);expect(dialog().textContent).toContain('PNG tidak transparan.');
  await click(named('Batal'));expect(onClose).toHaveBeenCalledOnce();expect(writes()).toHaveLength(0);
 });
 it('shows only the manual blank presets, without a second photo picker or sample prompt',async()=>{
  rows=[row('single')];await open('ubah');
  expect(dialog().querySelector('.jw-gif-presets h3').textContent).toBe('Template PNG kosong');
  expect(dialog().querySelectorAll('.jw-gif-preset-row button')).toHaveLength(9);
  expect([...dialog().querySelectorAll('input[type=file]')].map(el=>el.getAttribute('aria-label'))).toEqual(['File PNG transparan']);
  expect(dialog().textContent).not.toMatch(/foto contoh|Atau pilih ukuran manual/i);
  expect(dialog().textContent).toContain('Ubah ukuran desain');
  expect(writes()).toHaveLength(0);
 });
 const choose=async(label,value)=>{
  const field=dialog().querySelector('select[aria-label="'+label+'"]');
  await act(async()=>{field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));});
 };
 it('resizes the exact selected existing artwork, holds its source and never saves a different target',async()=>{
  const old='data:image/png;base64,b2xk';
  rows[1].imageUrl=old;
  await open('ubah');
  expect(named('Pratinjau ukuran').disabled).toBe(true);
  await choose('Pilih frame dari koleksi','other');
  await choose('Ukuran hasil','1080x1350');await click(named('Pratinjau ukuran'));
  expect(readGifResizeSource.mock.calls[0][0]).toBe(old);
  const original=resizeGifArtwork.mock.calls[0][0];
  expect(dialog().textContent).toContain('Desain 1920 × 1080 menjadi 1080 × 1350 px');
  expect(dialog().querySelector('figcaption').textContent).toBe('1080 × 1350 px');
  expect(writes()).toHaveLength(0);
  await choose('Ukuran hasil','1080x1620');
  expect(named('Perbarui Frame GIF').disabled).toBe(true);
  await click(named('Pratinjau ukuran'));
  expect(readGifResizeSource).toHaveBeenCalledOnce();expect(resizeGifArtwork.mock.calls[1][0]).toBe(original);
  await choose('Ukuran hasil','1080x1350');
  expect(named('Perbarui Frame GIF').disabled).toBe(true);
  await click(named('Pratinjau ukuran'));
  send=opts=>{
    expect(opts.method).toBe('PUT');expect(opts.body.get('id')).toBe('other');expect(opts.body.get('updatedAt')).toBe(rows[1].updatedAt);
    expect([...opts.body.keys()]).toEqual(['id','updatedAt','file']);
    return reply({...rows[1],imageUrl:url,updatedAt:'2026-12-01T02:00:31Z'});
  };
  await click(named('Perbarui Frame GIF'));expect(writes()).toHaveLength(1);
  expect(onSaved).toHaveBeenCalledOnce();
 });

 it('resizes an uploaded artwork draft, aborts a stale job on selection change, and restores the draft on undo',async()=>{
  rows[1].imageUrl='data:image/png;base64,b2xk';await open('ubah');
  await choose('Pilih frame dari koleksi','other');
  const uploaded={...data(1920,1080),url:'data:image/png;base64,dXBsb2Fk'};
  gifArtworkDraft.mockResolvedValueOnce(uploaded);
  const input=dialog().querySelector('[aria-label="File PNG transparan"]');Object.defineProperty(input,'files',{value:[new File(['x'],'x.png')]});
  await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
  await choose('Ukuran hasil','1080x1350');await click(named('Pratinjau ukuran'));
  expect(readGifResizeSource.mock.calls[0][0]).toBe(uploaded.file);
  await click(named('Urungkan ubah ukuran'));
  expect(dialog().querySelector('img').getAttribute('src')).toBe(uploaded.url);
  expect(named('Perbarui Frame GIF').disabled).toBe(false);
  let resolve,signal;
  resizeGifArtwork.mockImplementationOnce((blob,w,h,s)=>{signal=s;return new Promise(resolveJob=>{resolve=()=>resolveJob({...data(w,h),resizedFrom:{width:1920,height:1080}});});});
  await choose('Ukuran hasil','1080x1350');await click(named('Pratinjau ukuran'));
  await choose('Pilih frame dari koleksi','first');
  await act(async()=>resolve());expect(signal.aborted).toBe(true);
  expect(dialog().textContent).not.toContain('Desain 1920 × 1080 menjadi');
  expect(named('Perbarui Frame GIF').disabled).toBe(true);
  expect(writes()).toHaveLength(0);
 });
 it('does not use an explicitly created transparent blank as an artwork source',async()=>{
  rows=[{...row('single'),imageUrl:'data:image/png;base64,b2xk'}];await open('ubah');
  await click(dialog().querySelector('[aria-label="1:1 Persegi 1080 × 1080 px"]'));
  expect(named('Pratinjau ukuran').disabled).toBe(true);
  expect(readGifResizeSource).not.toHaveBeenCalled();expect(resizeGifArtwork).not.toHaveBeenCalled();
  expect(writes()).toHaveLength(0);
 });
 it('limits raster headers and scopes stored preview sources to the artwork collection',()=>{
  function sample(w,h,k='tEXt'){const a=new Uint8Array(8+25+12+12);a.set([137,80,78,71,13,10,26,10]);const d=new DataView(a.buffer);d.setUint32(8,13);const chunk=(i,name)=>a.set([...name].map(c=>c.charCodeAt(0)),i);
   chunk(12,'IHDR');d.setUint32(16,w);d.setUint32(20,h);chunk(37,k);chunk(49,'IEND');return a;}
  expect(inspectGifPng(sample(1080,1920))).toEqual({width:1080,height:1920});expect(()=>inspectGifPng(sample(9000,1))).toThrow(/4096/);expect(()=>inspectGifPng(sample(4096,4096))).toThrow();
  expect(()=>inspectGifPng(new Uint8Array(GIF_ART_MAX_BYTES+1))).toThrow(/3 MB/);expect(()=>inspectGifPng(sample(8,8,'acTL'))).toThrow();expect(()=>inspectGifPng(sample(8,8).slice(0,-1))).toThrow();
  expect(previewGifArt('javascript:void(0)',base)).toBe('');expect(previewGifArt('https://outside.invalid/files/frames/a.png',base)).toBe('');expect(previewGifArt('/api/settings',base)).toBe('');expect(previewGifArt('/files/frames/demo.png',base)).toBe(base+'/files/frames/demo.png');expect(GIF_ART_PRESETS.flatMap(([,s])=>s)).toHaveLength(9);
 });
});
