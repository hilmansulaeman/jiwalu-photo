// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import {sessionSupportModel,canOpenLocalDraft,localDraftFromLocation,reportedLANStatus} from '../src/utils/adminSessionSupport.js';

vi.mock('../src/utils/supabaseClient',()=>({supabase:null}));
const id='session-scope-alpha', other='session-scope-bravo', exact='/api/admin/sessions/'+id;
const start='2026-12-22T02:00:00Z', end='2026-12-22T04:00:00Z', now=new Date('2026-12-22T03:00:00Z');
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5VoAAAAASUVORK5CYII=';
const origin='http://localhost:3000';
const lastKey='jiwaluphoto_last_recovery_session', historyKey='jiwaluphoto_recovery_history';
const session = (extra={}) => ({id,shortCode:'DRAFT-ALPHA',status:'paid',createdAt:start,expiresAt:end,images:[],...extra});
const pay = (extra={}) => ({id:'only-payment',sessionId:id,amount:12000,currency:'IDR',provider:'qris-simulation',status:'paid',...extra});
const detail = (sessionExtra={}, rows=[pay()]) => ({
  session:session({email:'SECRET_EMAIL',downloadUrl:'https://outside.invalid/SECRET_LINK',...sessionExtra}), payments:rows,
  messages:[{recipient:'SECRET_RECIPIENT'}], auditLogs:[{action:'SECRET_ACTION'}],
});
const draft = (extra={}) => ({id,backendSessionId:id,createdAt:'2026-12-22T02:45:00Z',updatedAt:'2026-12-22T02:46:00Z',
  finalImage:photo,customerToken:'SECRET_TOKEN',downloadUrl:'https://outside.invalid/SECRET_OTHER_LINK',finalizePayload:{contact:'SECRET_HIDDEN'},...extra});
const OK=(data,status=200)=>({status,ok:status===200,json:async()=>({data})});
const model=(d,id_=id)=>sessionSupportModel(d,id_,origin);
describe('Exact checkout, gallery and local capability truth',()=>{
  it('distinguishes statuses and sources without retaining contacts, capability fields or other payments',()=>{
    const d=detail();
    expect(model(d)).toMatchObject({gallery:'not-stored',checkout:{kind:'accepted',sources:[{label:'Simulasi'}]}});
    expect(model(detail({},[pay({status:'settlement',provider:'midtrans'})])).checkout.sources[0].label).toBe('Gateway tercatat');
    expect(model(detail({},[pay({status:'success',provider:'free',amount:0})])).checkout.sources[0].label).toBe('Gratis');
    expect(model(detail({},[pay({status:'settlement',provider:'unknown'})])).checkout.sources[0].label).toBe('Sumber belum terverifikasi');
    for (const [rows,kind] of [[[],'unrecorded'],[[pay({status:'failed'})],'denied'],[[pay({status:'pending'})],'pending'],
      [null,'unknown'],[[pay({sessionId:other})],'unknown'],[[pay(),pay({status:'failed'})],'unknown']]) {
      expect(model(detail({},rows)).checkout.kind).toBe(kind);
    }
    expect(JSON.stringify(model(d))).not.toMatch(/SECRET|outside|only-payment/);
    expect(()=>model(detail({id:other}))).toThrow();
    expect(canOpenLocalDraft(model(d),+now)).toBe(true);
    for (const change of [{status:'active'},{status:'expired'},{expiresAt:start},{expiresAt:'2026-02-31T00:00:00Z'},
      {createdAt:'invalid'},{finalImage:{url:'https://outside.invalid/looks-ready.jpg'}}]) {
      expect(canOpenLocalDraft(model(detail(change)),+now)).toBe(false);
    }
  });
  it('does not equate a stored gallery or configured listener with a reusable QR',()=>{
    const key='sessions/'+id+'/qr-'+'0123456789abcdef'.repeat(2)+'/final-digital.jpg';
    const finalImage={key,url:'/files/'+key};
    expect(model(detail({status:'finalized',finalImage})).gallery).toBe('wifi-stored');
    expect(model(detail({status:'finalized',finalImage:{...finalImage,key:other}})).gallery).toBe('stored');
    expect(model(detail({status:'finalized',finalImage:{...finalImage,url:'https://outside.invalid/files/'+key}})).gallery).toBe('unknown');
    expect(model(detail({status:'finalized'})).gallery).toBe('unknown');
    expect(reportedLANStatus({galleryVersion:2,lanGalleryOrigin:'http://192.168.1.10:8799'})).toBe('reported');
    expect(reportedLANStatus({galleryVersion:2,lanGalleryOrigin:''})).toBe('unavailable');
    for(const lanGalleryOrigin of [null,'http://127.0.0.1:8799','http://192.168.1.10:8799/path','https://198.51.100.21:8799']) {
      expect(reportedLANStatus({galleryVersion:2,lanGalleryOrigin})).toBe('unknown');
    }
    expect(localDraftFromLocation('/admin/recovery','')).toBe(null);
    expect(localDraftFromLocation('/admin/recovery','?session=one&session=two')).toBe('');
  });
});

const btn=(label,base=document)=>[...base.querySelectorAll('button')].find(node=>node.textContent.trim()===label);
const click=async element=>{expect(element).toBeTruthy();await act(async()=>{element.focus();element.click();});};
let host,root,role,store,fetcher,detailResponse,network,decs;
const calls=path=>fetcher.mock.calls.filter(([url])=>new URL(url,location.origin).pathname===path);
const allGET=()=>expect(fetcher.mock.calls.every(([,o])=>!o?.method || o.method==='GET')).toBe(true);
const text=()=>host.querySelector('main')?.textContent || '';
const pop=path=>act(async()=>{history.replaceState({},'',path);window.dispatchEvent(new PopStateEvent('popstate'));});
const open=path=>act(async()=>{history.replaceState({},'',path);root.render(<AdminDashboard/>);});
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);
  role='owner';decs=[];
  store=new Map([['urbanmenphoto_admin_token','synthetic-auth']]);
  vi.stubGlobal('localStorage',{getItem:vi.fn(k=>store.get(k)??null),setItem:vi.fn(),removeItem:vi.fn()});
  vi.stubGlobal('Image',class {
    naturalWidth=12;naturalHeight=10;
    removeAttribute(){}
    set src(value){decs.push(value);queueMicrotask(()=>value===photo ? this.onload?.() : this.onerror?.());}
  });
  network=()=>OK({galleryVersion:2,lanGalleryOrigin:'http://192.168.1.10:8799'});
  detailResponse=()=>OK(detail());
  fetcher=vi.fn(async(url,opts)=>{
    const path=new URL(url,location.origin).pathname;
    if(path==='/api/admin/auth/me') return OK({role});
    if(path==='/api/admin/sessions') return OK([session(),session({id:other,shortCode:'OTHER'})]);
    if(path===exact) return detailResponse(opts);
    if(path==='/health') return network();
    throw new Error('Unexpected synthetic route '+path);
  });
  vi.stubGlobal('fetch',fetcher);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();history.replaceState({},'','/');
  vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();
});

describe('Authenticated scoped session recovery',()=>{
  it('requires sign-in on both deep-link paths without a placeholder Alert or data read',async()=>{
    store.delete('urbanmenphoto_admin_token');
    await open('/admin/gallery/'+id+'?view=recovery');
    expect(host.querySelector('h1').textContent).toBe('Masuk ke Admin');
    expect(host.querySelector('.admin-notice-empty')).toBeNull();
    expect(calls(exact)).toHaveLength(0);
    await pop('/admin/recovery?session='+id);
    expect(host.querySelector('h1').textContent).toBe('Masuk ke Admin');
    expect(calls(exact)).toHaveLength(0);expect(calls('/health')).toHaveLength(0);
    expect(localStorage.getItem).not.toHaveBeenCalledWith(lastKey);
  });

  it.each(['owner','staff'])('preserves queue filters and opens one deliberate local draft, never writing to server (%s)',async asRole=>{
    role=asRole;store.set(lastKey,JSON.stringify(draft()));
    store.set(historyKey,JSON.stringify([draft({id:other,backendSessionId:other,printImage:'https://outside.invalid/SECRET_MEDIA'})]));
    await open('/admin/gallery');
    expect(calls(exact)).toHaveLength(0);expect(calls('/health')).toHaveLength(0);expect(decs).toHaveLength(0);
    const search=host.querySelector('input[type=search]');
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'DRAFT-ALPHA');search.dispatchEvent(new Event('input',{bubbles:true}));});
    const trigger=host.querySelector('[data-session-support="'+id+'"]');
    await click(trigger);
    expect(location.pathname+location.search).toBe('/admin/gallery/'+id+'?view=recovery');
    expect(text()).toMatch(/Checkout diterima.*Simulasi.*bukan dana yang masuk/);
    expect(text()).toMatch(/Belum ada hasil galeri.*Akses dari HP belum diuji/);
    expect(host.querySelector('.admin-linked-session img')).toBeNull();
    expect(calls(exact)).toHaveLength(1);
    expect(calls(exact)[0][1]).toMatchObject({cache:'no-store',redirect:'error',headers:{Authorization:'Bearer synthetic-auth'}});
    expect(calls('/health')[0][1]).toMatchObject({mode:'same-origin',credentials:'omit',redirect:'error'});
    expect(calls('/health')[0][1].headers).toBeUndefined();
    expect(calls('/api/admin/sessions')).toHaveLength(1);
    await click(btn('Buka draft lokal'));
    expect(location.pathname+location.search).toBe('/admin/recovery?session='+id);
    expect(text()).toMatch(/Draft lokal sesi.*DRAFT-ALPHA.*Salinan dari browser ini/);
    const download=host.querySelector('.admin-linked-session a[download]');
    expect(download.getAttribute('href')).toBe(photo);
    expect(download.getAttribute('download')).toBe('jiwalu-draft-lokal.png');
    expect(host.querySelector('.admin-linked-session').innerHTML).not.toMatch(/SECRET|outside|OTHER/);
    for(const label of ['Buka galeri lama','Cetak ulang','Hapus draft ini','Coba simpan ulang']) expect(btn(label)).toBeUndefined();
    expect(calls(exact)).toHaveLength(2);
    expect(calls('/health')).toHaveLength(1);
    allGET();expect(localStorage.setItem.mock.calls.filter(([key])=>key===lastKey||key===historyKey)).toHaveLength(0);
    await pop('/admin/gallery/'+id+'?view=recovery');expect(text()).toContain('Pemulihan sesi');
    await pop('/admin/gallery');expect(host.querySelector('input[type=search]').value).toBe('DRAFT-ALPHA');
  });

  it('rejects mismatched, stale, inaccessible, unsafe and undecodable local entries without exposing other records',async()=>{
    const badPng='data:image/png;base64,iVBORw0KGgoAAA==';
    store.set(historyKey,JSON.stringify([draft({id:other,backendSessionId:other,localGalleryId:id})]));
    await open('/admin/gallery/'+id+'?view=recovery');
    expect(text()).toContain('Tidak ada draft');expect(btn('Buka draft lokal')).toBeFalsy();expect(decs).toHaveLength(0);
    for(const [entry,status] of [
      [draft({id:other}),'tidak cocok'],
      [draft({createdAt:'2026-12-21T23:45:00Z'}),'tidak cocok'],
      [draft({updatedAt:'2026-12-22T03:45:00Z'}),'tidak cocok'],
      [draft({finalImage:'https://outside.invalid/SECRET_MEDIA'}),'tidak cocok'],
      [draft({finalImage:badPng}),'tidak cocok'],
      ['{not json','tidak dapat dibaca'],
    ]) {
      store.set(lastKey,typeof entry==='string'?entry:JSON.stringify(entry));
      await click(btn('Periksa lagi'));expect(text()).toContain(status);expect(btn('Buka draft lokal')).toBeFalsy();
    }
    expect(decs.every(src=>src.startsWith('data:image/png;'))).toBe(true);
    expect(host.querySelector('main').innerHTML).not.toMatch(/SECRET|outside|OTHER/);
    allGET();
  });

  it('rechecks the exact scope on entry to the draft and notices removal in another tab',async()=>{
    store.set(lastKey,JSON.stringify(draft()));
    await open('/admin/gallery/'+id+'?view=recovery');
    expect(btn('Buka draft lokal')).toBeTruthy();
    store.delete(lastKey);
    await click(btn('Buka draft lokal'));
    expect(text()).toContain('Tidak ada draft');expect(host.querySelector('.admin-linked-session a[download]')).toBeNull();
    store.set(lastKey,JSON.stringify(draft()));
    await act(async()=>window.dispatchEvent(new StorageEvent('storage',{key:lastKey})));
    expect(host.querySelector('.admin-linked-session a[download]')).toBeTruthy();
    vi.setSystemTime(new Date('2026-12-22T04:00:00Z'));
    await act(async()=>window.dispatchEvent(new StorageEvent('storage',{key:lastKey})));
    expect(host.querySelector('.admin-linked-session a[download]')).toBeNull();
    expect(text()).toContain('Kedaluwarsa');
    allGET();
  });

  it.each([[403,'tidak memiliki akses'],[404,'tidak ditemukan'],[410,'Masa akses sudah berakhir'],[503,'belum dapat dikonfirmasi'],[200,'belum dapat dikonfirmasi']])(
    'keeps protected or malformed details (%s) from reaching health or local storage',async(status,message)=>{
      store.set(lastKey,JSON.stringify(draft()));
      detailResponse=()=>OK(detail({id:other}),status);
      await open('/admin/recovery?session='+id);
      expect(text()).toContain(message);expect(calls(exact)).toHaveLength(1);expect(calls('/health')).toHaveLength(0);
      expect(decs).toHaveLength(0);expect(localStorage.getItem).not.toHaveBeenCalledWith(lastKey);
      if(status===503) {
        detailResponse=()=>OK(detail());
        await click(btn('Periksa lagi'));expect(host.querySelector('.admin-linked-session a[download]')).toBeTruthy();
      }
      allGET();
    }
  );

  it('never switches to generic Recovery when a scoped identifier is invalid',async()=>{
    store.set(lastKey,JSON.stringify(draft()));
    await open('/admin/recovery?session='+id+'&session='+other);
    expect(text()).toContain('Referensi sesi tidak valid.');expect(calls(exact)).toHaveLength(0);expect(decs).toHaveLength(0);
    expect(host.querySelector('.admin-linked-session a[download]')).toBeNull();
    expect(btn('Hapus semua draft')).toBeFalsy();
    allGET();
  });

  it('aborts the old detail on navigation and never checks its health or reads its draft',async()=>{
    let resolve,signal;
    detailResponse=opts=>{signal=opts.signal;return new Promise(done=>{resolve=()=>done(OK(detail()));});};
    store.set(lastKey,JSON.stringify(draft()));
    await open('/admin/gallery/'+id+'?view=recovery');
    expect(text()).toContain('Memeriksa detail sesi');
    await pop('/admin/gallery');
    await act(async()=>resolve());
    expect(signal.aborted).toBe(true);expect(calls('/health')).toHaveLength(0);expect(decs).toHaveLength(0);
    expect(text()).not.toContain('Checkout diterima');
    allGET();
  });
});
