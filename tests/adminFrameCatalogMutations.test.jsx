// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import FrameManager from '../src/components/FrameManager.jsx';
import {backendRequest} from '../src/utils/backendApi.js';

vi.mock('../src/utils/backendApi.js', async () => ({
  ...await vi.importActual('../src/utils/backendApi.js'),
  getFramePhotoApiUrl: () => 'http://localhost:8789',
  backendRequest: vi.fn(),
}));

const slots = count => Array.from({length:count},(_,i)=>({
  x:50+(i%2)*550,y:50+Math.floor(i/2)*305,width:490,height:270,source:`photo_${i+1}`,
}));
const frame = (id,name,count,active=true) => ({
  id,name,imageUrl:'/files/frames/demo.png',layoutCount:count,active,templateType:'print_sheet',paperSize:'4r',
  slotJson:JSON.stringify({width:1200,height:1800,slots:slots(count)}),
});
const a=frame('custom_exact','Denim',6);
const b=frame('b','Festival',8,false);
const c=frame('c','Klasik',10);
const fixture=[a,b,c];
const rejected = status => Object.assign(new Error('fixture failure'),{status});

let host,root;
const btn = title => [...document.querySelectorAll('button')].find(el=>el.textContent.trim() === title);
const dialog = () => document.querySelector('[role="dialog"]');
const actions = () => backendRequest.mock.calls.filter(call => call[2]?.method);
const findRows = () => [...document.querySelectorAll('.jw-asset-order-identity strong')].map(el=>el.textContent);
const visibleNames = () => [...host.querySelectorAll('.jw-asset-name')].map(el=>el.textContent);
const click = async target => {expect(target).toBeTruthy();await act(async()=>target.click());};
const type = async (node,value) => act(async()=>{
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));
});
const mount = async (canManage=true) => act(async()=>root.render(<div className="jiwalu-admin-shell">
  <main className="jiwalu-admin-content" tabIndex={-1}><FrameManager adminToken="synthetic-admin" canManage={canManage}/></main>
</div>));
async function chooseMenu(label) {
  const control=btn('Tindakan');
  await act(async()=>control.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
  const item=[...document.querySelectorAll('[role="menuitem"]')].find(el=>el.textContent.trim()===label);
  await click(item);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  backendRequest.mockReset().mockResolvedValue(fixture);
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());
  host.remove();vi.unstubAllGlobals();
});

describe('Owner photo-frame catalog',()=>{
  it('uses exact booth capture counts and protects the catalog for staff', async()=>{
    await mount(false);
    const list=host.querySelector('.jw-asset-gallery');
    expect(list.querySelector('[aria-label="Denim"]').textContent).toContain('3 jepretan');
    expect(list.querySelector('[aria-label="Denim"]').textContent).toContain('4R · 1200×1800 px');
    expect(list.querySelector('[aria-label="Festival"]').textContent).toContain('4 jepretan');
    expect(list.querySelector('[aria-label="Festival"]').textContent).toContain('Nonaktif');
    expect(list.querySelector('[aria-label="Klasik"]').textContent).toContain('5 jepretan');
    expect(btn('Urutkan')).toBeUndefined();
    expect(btn('Buat Baru')).toBeUndefined();
    await click(list.querySelector('[aria-label="Denim"]'));
    expect(dialog().textContent).toContain('1200×1800 px');
    expect(btn('Tindakan')).toBeUndefined();
    expect(btn('Ubah nama')).toBeUndefined();
    expect(actions()).toHaveLength(0);
  });

  it('reorders all rows including inactive independent of search; only an acknowledged save changes the catalog',async()=>{
    await mount();
    await type(document.querySelector('input[type=search]'),'denim');
    expect(visibleNames()).toEqual(['Denim']);
    await click(btn('Urutkan'));
    expect(findRows()).toEqual(['Denim','Festival','Klasik']);
    const mover=document.querySelector('button[aria-label="Naikkan Festival"]');
    mover.focus();
    await click(mover);
    expect(findRows()).toEqual(['Festival','Denim','Klasik']);
    expect(document.activeElement).toBe(mover);
    expect(mover.getAttribute('aria-disabled')).toBe('true');
    expect(actions()).toHaveLength(0);
    let acknowledge;
    backendRequest.mockImplementationOnce(()=>new Promise(resolve=>{acknowledge=resolve;}));
    await click(btn('Simpan urutan'));
    const [path,_,options]=actions()[0];
    expect(path).toBe('/api/admin/frames/order');
    expect(options.method).toBe('PUT');
    expect(JSON.parse(options.body)).toEqual({frameIds:['b','custom_exact','c'],expectedFrameIds:['custom_exact','b','c']});
    expect(btn('Menyimpan…').disabled).toBe(true);
    await act(async()=>acknowledge([b,a,c]));
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('Urutan tersimpan.');
    await type(document.querySelector('input[type=search]'),'');
    expect(visibleNames()).toEqual(['Festival','Denim','Klasik']);
  });

  it('does not save when canceled; 409 preserves last confirmed list until explicit successful reload',async()=>{
    await mount();
    await click(btn('Urutkan'));
    await click(document.querySelector('button[aria-label="Turunkan Denim"]'));
    await click(btn('Batal'));
    expect(visibleNames()).toEqual(['Denim','Festival','Klasik']);
    expect(actions()).toHaveLength(0);
    expect(host.querySelector('.jw-frame-alert')).toBeNull();

    await click(btn('Urutkan'));
    await click(document.querySelector('button[aria-label="Turunkan Denim"]'));
    backendRequest.mockRejectedValueOnce(rejected(409));
    await click(btn('Simpan urutan'));
    expect(dialog().querySelector('[role=alert]').textContent).toMatch(/Daftar bingkai telah berubah/);
    expect(btn('Simpan urutan').disabled).toBe(true);
    expect(visibleNames()).toEqual(['Denim','Festival','Klasik']);
    backendRequest.mockRejectedValueOnce(rejected(503));
    await click(btn('Muat urutan terbaru'));
    expect(dialog().querySelector('[role=alert]').textContent).toMatch(/belum dapat dimuat/);
    expect(visibleNames()).toEqual(['Denim','Festival','Klasik']);
    const d=frame('d','Yang baru',6);
    backendRequest.mockResolvedValueOnce([d,a,b,c]);
    await click(btn('Muat urutan terbaru'));
    expect(findRows()).toEqual(['Yang baru','Denim','Festival','Klasik']);
    expect(visibleNames()).toEqual(['Yang baru','Denim','Festival','Klasik']);
    expect(btn('Simpan urutan').disabled).toBe(true);
    expect(actions()).toHaveLength(1);
  });

  it('keeps rejected names unchanged; submits exact ID and only changed fields for rename or status', async()=>{
    await mount();
    await click(host.querySelector('.jw-asset-item[aria-label="Denim"]'));
    await click(btn('Ubah nama'));
    const input=dialog().querySelector('input');
    expect(input.value).toBe('Denim');
    expect(document.activeElement).toBe(input);
    await type(input,'   ');
    expect(btn('Simpan nama').disabled).toBe(true);
    await type(input,'   Denim Biru   ');
    backendRequest.mockRejectedValueOnce(rejected(503));
    await click(btn('Simpan nama'));
    expect(dialog().querySelector('[role=alert]').textContent).toContain('Nama belum terkonfirmasi');
    const failedNotice=dialog().querySelector('.jw-frame-alert[data-slot=alert][data-tone=error]');
    expect(failedNotice).not.toBeNull();
    expect(failedNotice.querySelector('[data-slot=alert-title]').textContent).toBe('Perlu diperiksa');
    expect(failedNotice.querySelectorAll('[data-slot=alert-description] [role=alert]')).toHaveLength(1);
    expect(failedNotice.getAttribute('role')).toBeNull();
    expect(host.querySelector('.jw-asset-catalog .jw-frame-alert')).toBeNull();
    expect(visibleNames()[0]).toBe('Denim');
    expect(input.value).toBe('   Denim Biru   ');
    const renamed={...a,name:'Denim Biru'};
    backendRequest.mockResolvedValueOnce(renamed);
    await click(btn('Simpan nama'));
    expect(dialog().querySelector('[data-slot=dialog-title]').textContent).toBe('Denim Biru');
    expect(visibleNames()[0]).toBe('Denim Biru');
    expect(document.activeElement).toBe(btn('Ubah nama'));
    const confirmed=dialog().querySelector('.jw-frame-alert[data-slot=alert][data-tone=success]');
    expect(confirmed.querySelector('[data-slot=alert-title]').textContent).toBe('Berhasil');
    expect(confirmed.querySelector('[data-slot=alert-description] [role=status]').textContent).toContain('Nama tersimpan');
    expect(confirmed.querySelector('[role=alert]')).toBeNull();
    expect(host.querySelector('.jw-asset-catalog .jw-frame-alert')).toBeNull();

    backendRequest.mockResolvedValueOnce({...renamed,active:false});
    await chooseMenu('Nonaktifkan Frame');
    expect(dialog().textContent).toContain('Bingkai “Denim Biru” dinonaktifkan.');
    expect(dialog().textContent).toContain('Nonaktif');
    expect(actions().map(([url,,options])=>[url,options.method,JSON.parse(options.body)])).toEqual([
      ['/api/admin/frames/custom_exact','PATCH',{name:'Denim Biru'}],
      ['/api/admin/frames/custom_exact','PATCH',{name:'Denim Biru'}],
      ['/api/admin/frames/custom_exact','PATCH',{active:false}],
    ]);
    await click(btn('Tutup'));
    const afterClose=host.querySelector('.jw-asset-catalog .jw-frame-alert');
    expect(afterClose.textContent).toContain('dinonaktifkan.');
    expect(afterClose.querySelector('[role=status]').textContent).toBe('');
    await click(host.querySelector('[aria-label="Tutup pemberitahuan"]'));
    expect(host.querySelector('.jw-frame-alert')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('input[type=search]'));
  });


  it('keeps direct rename and the separated destructive action safely cancelable',async()=>{
    await mount();
    const opener=host.querySelector('.jw-asset-item[aria-label="Denim"]');
    opener.focus();
    await click(opener);
    expect(dialog().querySelector('.jw-asset-inspector-body').textContent).toContain('6 kotak · 3 jepretan');
    expect(btn('Ubah nama').closest('footer')).toBe(btn('Tindakan').closest('footer'));
    await click(btn('Ubah nama'));
    await click(btn('Batal'));
    expect(document.activeElement).toBe(btn('Ubah nama'));
    await chooseMenu('Hapus Bingkai');
    expect(document.activeElement).toBe(btn('Batal'));
    await click(btn('Batal'));
    expect(document.activeElement).toBe(btn('Tindakan'));
    await click(btn('Tutup'));
    expect(dialog()).toBeNull();
    expect(actions()).toHaveLength(0);
  });
  it('keeps a blank-frame draft on rejected save and publishes only the confirmed receipt', async () => {
    const toBlob=vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(callback=>callback(new Blob(['fixture'],{type:'image/png'})));
    const upload=vi.fn().mockResolvedValue({ok:true,json:async()=>({data:{url:'/files/frames/blank.png'}})});
    vi.stubGlobal('fetch',upload);
    try {
      await mount();
      await click(btn('Buat Baru'));
      const input=dialog().querySelector('[aria-label="Nama bingkai"]');
      await type(input,'Admin Blank');
      let pending;
      backendRequest.mockImplementation(async (_url,_token,options) => {
        if (options?.method === 'POST') return new Promise((resolve,reject) => { pending={resolve,reject}; });
        return fixture;
      });
      const submit=btn('Buat Bingkai Kosong');
      await act(async()=>{submit.click();submit.click();});
      expect(actions()).toHaveLength(1);
      expect(host.querySelector('.jw-frame-alert')).toBeNull();
      await act(async()=>pending.reject(Object.assign(new Error('internal-id/secret'),{status:503})));
      expect(input.value).toBe('Admin Blank');
      expect(dialog().querySelector('.jw-frame-alert [role=alert]').textContent).toContain('Simpanan belum terkonfirmasi.');
      expect(dialog().textContent).not.toContain('internal-id/secret');
      expect(visibleNames()).not.toContain('Admin Blank');
      await click(btn('Buat Bingkai Kosong'));
      const [first,second]=actions().map(([, , options])=>JSON.parse(options.body));
      expect(second).toEqual(first);
      expect(second.id).toMatch(/^frame-blank-[a-f0-9]{32}$/);
      expect(upload).toHaveBeenCalledOnce();
      backendRequest.mockResolvedValueOnce([second,...fixture]);
      await act(async()=>pending.resolve(second));
      expect(dialog()).toBeNull();
      expect(visibleNames()).toContain('Admin Blank');
      expect(host.querySelector('.jw-frame-alert [role=status]').textContent).toBe('Bingkai “Admin Blank” tersimpan.');
    } finally {
      toBlob.mockRestore();
    }
  });

  it('keeps rejection actionable and trusts only the empty successful photo deletion', async () => {
    await mount();
    await click(host.querySelector('.jw-asset-item[aria-label="Denim"]'));
    await chooseMenu('Hapus Bingkai');
    expect(host.querySelector('.jw-frame-alert')).toBeNull();
    backendRequest.mockRejectedValueOnce(Object.assign(new Error('raw-secret-403'),{status:403}));
    await click(btn('Hapus Bingkai'));
    expect(dialog().querySelector('.jw-frame-alert [role=alert]').textContent).toMatch(/Akses ditolak.*Owner/);
    expect(dialog().textContent).not.toContain('raw-secret-403');
    expect(visibleNames()).toContain('Denim');
    backendRequest.mockRejectedValueOnce(rejected(503));
    await click(btn('Hapus Bingkai'));
    expect(dialog().querySelector('[role=alert]').textContent).toContain('Penghapusan belum terkonfirmasi');
    expect(visibleNames()).toContain('Denim');
    await click(btn('Batal'));
    await click(btn('Tutup'));
    const previous=host.querySelector('.jw-frame-alert[data-tone=error]');
    expect(previous.textContent).toContain('Penghapusan belum terkonfirmasi');
    expect(previous.querySelector('[role=alert]')).toBeNull();
    expect(btn('Muat ulang daftar')).toBeTruthy();
    await click(host.querySelector('.jw-asset-item[aria-label="Denim"]'));
    await chooseMenu('Hapus Bingkai');
    backendRequest.mockResolvedValueOnce(null);
    await click(btn('Hapus Bingkai'));
    expect(dialog()).toBeNull();
    expect(visibleNames()).not.toContain('Denim');
    expect(host.querySelector('.jw-frame-alert[data-tone=success] [role=status]').textContent).toBe('Bingkai “Denim” dihapus.');
    expect(actions().at(-1)[2]).toMatchObject({method:'DELETE',expectedStatus:204});
  });

  it('takes empty 204 as confirmation and rejects other 2xx only for callers opting in', async () => {
    const actual=(await vi.importActual('../src/utils/backendApi.js')).backendRequest;
    vi.stubGlobal('fetch',vi.fn()
      .mockResolvedValueOnce(new Response(null,{status:204}))
      .mockResolvedValueOnce(new Response('{}',{status:200}))
      .mockResolvedValueOnce(new Response('{}',{status:200})));
    await expect(actual('/fixture','fixture',{apiBase:'',method:'DELETE',expectedStatus:204})).resolves.toBeNull();
    await expect(actual('/fixture','fixture',{apiBase:'',method:'DELETE',expectedStatus:204})).rejects.toThrow(/expected confirmation/);
    await expect(actual('/fixture','fixture',{apiBase:'',method:'DELETE'})).resolves.toEqual({});
  });

  it('does not invent an exact image size for legacy slot arrays',async()=>{
    const legacy={...a,id:'legacy',name:'Lama',slotJson:JSON.stringify(slots(6).map(slot=>({...slot,width:420})))};
    backendRequest.mockResolvedValueOnce([legacy]);
    await mount();
    const item=host.querySelector('.jw-asset-item[aria-label="Lama"]');
    await click(item);
    expect(dialog().textContent).toContain('Ukuran tersimpanTidak tercatat');
    expect(dialog().textContent).toContain('3 jepretan');
    expect(actions()).toHaveLength(0);
  });
});
