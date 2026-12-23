// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import {formatPaymentAmount,formatPaymentWib,paymentSource,readPaymentTimeline} from '../src/utils/adminPaymentPresentation.js';

vi.mock('../src/utils/supabaseClient',()=>({supabase:null}));
const stamp='2026-12-20T17:12:00.000Z';
const demo={id:'PAY-DEMO-1',sessionId:'SESSION-REF-001',provider:'qris-simulation',status:'paid',amount:15000,
  originalAmount:20000,discountAmount:5000,currency:'IDR',createdAt:stamp};
const gateway={...demo,id:'PAY-GATEWAY-2',sessionId:'SESSION-REF-002',provider:'midtrans',status:'pending',discountAmount:0};
const free={...demo,id:'PAY-FREE-3',sessionId:'SESSION-REF-003',provider:'free',amount:0,discountAmount:20000};
const first={id:'log-created-1',paymentId:demo.id,sessionId:demo.sessionId,event:'payment.created',statusAfter:'pending',createdAt:stamp};
const second={id:'log-changed-1',paymentId:demo.id,sessionId:demo.sessionId,event:'payment.webhook',
  statusBefore:'pending',statusAfter:'paid',createdAt:'2026-12-20T17:13:00.000Z',requestPayload:'SECRET-FIXTURE',ip:'192.0.2.99'};
const page=rows=>({page:1,pageSize:10,total:rows.length,totalPages:rows.length ? 1 : 0,items:rows});
const reply=(data,status=200)=>Promise.resolve({ok:status>=200&&status<300,status,json:async()=>({data})});
const pathOf=url=>new URL(url,location.href);
const btn=(text,root=document)=>[...root.querySelectorAll('button')].find(node=>node.textContent.trim()===text);
const detailButton=id=>document.querySelector('[aria-label="Lihat detail pembayaran '+id+'"]');
const dialog=()=>document.querySelector('[role="dialog"]');
const click=button=>act(async()=>{button.focus();button.click();});
const activate=tab=>act(async()=>{tab.focus();tab.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));});
const open=async path=>{history.replaceState({},'',path);await act(async()=>root.render(<AdminDashboard />));};
const readBlob=blob=>new Promise((yes,no)=>{const reader=new FileReader();reader.onload=()=>yes(reader.result);reader.onerror=no;reader.readAsText(blob);});
function select(element,value) { return act(async()=>{element.value=value;element.dispatchEvent(new Event('change',{bubbles:true}));}); }
function input(element,value) { return act(async()=>{Object.getOwnPropertyDescriptor(element.constructor.prototype,'value').set.call(element,value);element.dispatchEvent(new Event('input',{bubbles:true}));}); }
const follow=node=>act(async()=>{node.focus();node.dispatchEvent(new MouseEvent('click',{button:0,bubbles:true,cancelable:true}));});
let host,root,fetcher,role,logFixture,listFixture,sessionFixture,sheets;
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('localStorage',{
    getItem:key=>key==='urbanmenphoto_admin_token' ? 'isolated-staff-fixture' : null,
    setItem:vi.fn(), removeItem:vi.fn(),
  });
  role='owner';sheets=[];
  sessionFixture=()=>{throw new Error('Unexpected session read');};
  logFixture=()=>reply([]);
  listFixture=()=>reply(page([demo,gateway,free]));
  fetcher=vi.fn((url,opts)=>{
    const path=pathOf(url);
    if (path.pathname==='/api/admin/auth/me') return reply({role});
    if (path.pathname.startsWith('/api/admin/sessions/')) return sessionFixture(path,opts);
    if (path.pathname==='/api/admin/payments') return listFixture(path,opts);
    if (path.pathname==='/api/admin/payment-logs') return logFixture(path,opts);
    throw new Error('Unexpected synthetic API access '+path.pathname);
  });
  vi.stubGlobal('fetch',fetcher);
  const URLFixture=class extends URL {};
  URLFixture.createObjectURL=blob=>{sheets.push(blob);return 'blob:never-downloaded-fixture';};
  URLFixture.revokeObjectURL=vi.fn();
  vi.stubGlobal('URL',URLFixture);
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  if (root) await act(async()=>root.unmount());
  host?.remove();history.replaceState({},'','/');vi.restoreAllMocks();vi.unstubAllGlobals();
});
const calls=path=>fetcher.mock.calls.filter(([url])=>pathOf(url).pathname===path);

describe('Payment ledger readability and exact payment chronology',()=>{
  it('keeps payment sources and missing payment amounts truthful',()=>{
    expect(paymentSource(demo).label).toBe('Simulasi');
    expect(paymentSource(free).label).toBe('Gratis');
    expect(paymentSource(gateway).note).toMatch(/belum terverifikasi/i);
    expect(paymentSource({...demo,provider:'unrecognized' }).label).toBe('Sumber belum terverifikasi');
    expect(formatPaymentAmount(null,'IDR')).toBe('—');
    expect(formatPaymentAmount(0,'IDR')).toMatch(/Rp\s*0/);
    expect(formatPaymentWib(stamp)).toMatch(/21 Des 2026.*00\.12 WIB/);
    expect(formatPaymentWib('incorrect')).toBe('—');
    expect(()=>readPaymentTimeline([first,{...second,paymentId:gateway.id}],demo)).toThrow('tidak cocok');
  });

  it.each(['owner','staff'])('loads only the operator-chosen payment history and keeps private payloads out (%s)',async activeRole=>{
    role=activeRole;
    logFixture=(path)=>{expect(path.searchParams.get('paymentId')).toBe(demo.id);return reply([second,first,first]);};
    await open('/admin/payments');
    expect(calls('/api/admin/payment-logs')).toHaveLength(0);
    expect(host.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(host.querySelector('tbody').textContent).toMatch(/Simulasi.*Gateway tercatat.*Gratis/);
    const button=detailButton(demo.id);
    await click(button);
    const modal=dialog();
    expect(modal.textContent).toMatch(/Rp\s*15\.000/);
    expect(modal.textContent).toContain(demo.id);
    expect(modal.textContent).toContain(demo.sessionId);
    expect(modal.querySelector('a')?.getAttribute('href')).toBe('/admin/gallery/' + demo.sessionId);
    expect([...modal.querySelectorAll('ol li strong')].map(item=>item.textContent)).toEqual(['Pembayaran dibuat','Pembaruan status']);
    expect(modal.textContent).toContain('Menunggu → Dibayar');
    expect(modal.textContent).not.toMatch(/SECRET-FIXTURE|192\.0\.2\.99/);
    expect(calls('/api/admin/sessions')).toHaveLength(0);
    expect(calls('/api/admin/payment-logs')).toHaveLength(1);
    expect(fetcher.mock.calls.every(([,opts])=>!opts.method || opts.method==='GET')).toBe(true);
    await click(modal.querySelector('[data-slot="dialog-close"]'));
    await act(async()=>{
      // Radix closes its focus scope on a timer before Admin requests the
      // next animation frame. Wait for the condition, not a particular frame.
      for(let attempt=0;attempt<12&&document.activeElement!==button;attempt++) {
        await new Promise(resolve=>setTimeout(resolve,15));
      }
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('shows a retry on mismatched history, then shows only the confirmed empty timeline',async()=>{
    let replyRows=[{...second,paymentId:'DIFFERENT-ID'}];
    logFixture=()=>reply(replyRows);
    await open('/admin/payments');await click(detailButton(demo.id));
    expect(dialog().querySelector('[role="alert"]').textContent).toContain('Riwayat pembayaran tidak dapat dimuat');
    expect(dialog().textContent).not.toMatch(/DIFFERENT-ID|Pembaruan status/);
    replyRows=[];await click(btn('Muat ulang riwayat',dialog()));
    expect(dialog().textContent).toContain('Belum ada kejadian tercatat');
    expect(calls('/api/admin/payment-logs')).toHaveLength(2);
  });

  it('aborts older requests on close and never applies the old timeline to a new payment',async()=>{
    let resolve,signal;
    logFixture=(path,opts)=>{
      if(path.searchParams.get('paymentId')!==demo.id) return reply([]);
      signal=opts.signal;
      return new Promise(done=>{resolve=()=>done(reply([first]));});
    };
    await open('/admin/payments');await click(detailButton(demo.id));
    expect(dialog().textContent).toContain('Memuat riwayat');
    await click(dialog().querySelector('[data-slot="dialog-close"]'));
    expect(signal.aborted).toBe(true);
    await click(detailButton(gateway.id));await act(async()=>resolve());
    expect(dialog().textContent).toContain(gateway.id);
    expect(dialog().textContent).toContain('Belum ada kejadian');
    expect(dialog().textContent).not.toMatch(/PAY-DEMO-1|Pembayaran dibuat/);
  });

  it.each(['owner','staff'])('opens the one linked Admin session after a deliberate click (%s)',async activeRole=>{
    role=activeRole;
    const media='/files/sessions/'+demo.sessionId+'/batch1/final-digital.jpg';
    sessionFixture=()=>reply({
      session:{id:demo.sessionId,shortCode:'MATCH1',status:'finalized',createdAt:stamp,
        finalImage:{url:media},images:[media,'https://elsewhere.invalid/unsafe.jpg'],email:'PRIVATE_CONTACT',downloadUrl:'/gallery/PRIVATE_CAP'},
      payments:[{id:demo.id,sessionId:demo.sessionId,checkoutUrl:'PRIVATE_PAYMENT'}],
      messages:[{recipient:'PRIVATE_RECIPIENT'}],auditLogs:[{action:'PRIVATE_AUDIT'}],
    });
    await open('/admin/payments');
    const draft=host.querySelector('input[aria-label="Cari catatan"]');await input(draft,'unsent-search');
    await click(detailButton(demo.id));
    const link=dialog().querySelector('a');
    expect(link.textContent).toContain('Buka sesi terkait');
    expect(calls('/api/admin/sessions/'+demo.sessionId)).toHaveLength(0);
    await follow(link);
    expect(location.pathname).toBe('/admin/gallery/'+demo.sessionId);
    const view=host.querySelector('.admin-linked-session');
    expect(view.textContent).toMatch(/Detail sesi.*MATCH1.*Selesai.*Hasil foto/);
    expect(view.querySelector('img').getAttribute('src')).toBe(media);
    expect(view.querySelectorAll('img')).toHaveLength(1);
    expect(view.textContent).not.toMatch(/PRIVATE|https:\/\/elsewhere/);
    const requests=calls('/api/admin/sessions/'+demo.sessionId);
    expect(requests).toHaveLength(1);
    expect(requests[0][1]).toMatchObject({cache:'no-store',redirect:'error',headers:{Authorization:'Bearer isolated-staff-fixture'}});
    expect(calls('/api/admin/sessions')).toHaveLength(0);
    expect(calls('/api/galleries/'+demo.sessionId)).toHaveLength(0);

    const back=vi.spyOn(window.history,'back').mockImplementation(()=>{});
    await click(btn('Kembali ke detail pembayaran',view));expect(back).toHaveBeenCalledOnce();
    await act(async()=>{history.replaceState({},'','/admin/payments');window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(dialog().textContent).toContain(demo.id);
    expect(draft.value).toBe('unsent-search');
    expect(calls('/api/admin/payments')).toHaveLength(1);
  });

  it('omits invalid or missing session links and never loads an unscoped session list',async()=>{
    listFixture=()=>reply(page([{...demo,sessionId:''},{...gateway,sessionId:'NOT/A/SESSION'}]));
    await open('/admin/payments');
    for(const row of [demo,gateway]){
      await click(detailButton(row.id));
      expect(dialog().querySelector('a')).toBeNull();
      expect(dialog().textContent).toContain('Tidak tersedia');
      await click(dialog().querySelector('[data-slot="dialog-close"]'));
    }
    expect(calls('/api/admin/sessions')).toHaveLength(0);
  });

  it('rejects cross-session and missing payment receipts without rendering private fields, then retries',async()=>{
    let n=0;
    sessionFixture=()=>{n++;return reply({
      session:{id:n===1?'OTHER':demo.sessionId,shortCode:n===3?'GOODCODE':'PRIVATE-OTHER',email:'PRIVATE'},
      payments:n===2?[]:[{id:demo.id,sessionId:demo.sessionId}],
    });};
    await open('/admin/payments');await click(detailButton(demo.id));await follow(dialog().querySelector('a'));
    for(let k=0;k<2;k++){
      const view=host.querySelector('.admin-linked-session');
      expect(view.querySelector('[role="alert"]').textContent).toContain('belum dapat dikonfirmasi');
      expect(view.textContent).not.toMatch(/PRIVATE|OTHER/);
      await click(btn('Coba lagi',view));
    }
    expect(host.querySelector('.admin-linked-session').textContent).toContain('GOODCODE');
    expect(calls('/api/admin/sessions')).toHaveLength(0);
  });

  it.each([403,404,410,503])('uses an exact only read on the standalone route: status %s',async status=>{
    sessionFixture=()=>reply({error:'private details'},status);
    await open('/admin/gallery/'+demo.sessionId);
    const view=host.querySelector('.admin-linked-session');
    expect(view.querySelector('[role="alert"]').textContent).toContain(status===403?'tidak memiliki akses':status===503?'belum dapat dikonfirmasi':'tidak ditemukan');
    expect(Boolean(btn('Coba lagi',view))).toBe(status===503);
    expect(btn('Kembali ke Sesi & Galeri',view)).toBeTruthy();
    expect(calls('/api/admin/sessions')).toHaveLength(0);
    expect(calls('/api/admin/payments')).toHaveLength(0);
  });

  it('does not fall back to a broad list for an invalid detail path',async()=>{
    await open('/admin/gallery/invalid/extra');
    expect(host.querySelector('[role="alert"]').textContent).toContain('Referensi sesi tidak valid');
    expect(fetcher.mock.calls.map(([url])=>pathOf(url).pathname)).toEqual(['/api/admin/auth/me']);
  });
  it('uses applied filters, not the draft, for Payments XLS and exports the same scope of records',async()=>{
    listFixture=(req)=>{
      if (req.searchParams.get('pageSize')==='100') {
        expect(req.searchParams.get('status')).toBe('paid');
        expect(req.searchParams.get('q')).toBe('PAY-DEMO');
        return reply([demo]);
      }
      return reply(page(req.searchParams.has('status')?[demo]:[demo,gateway]));
    };
    await open('/admin/payments');
    const search=host.querySelector('input[aria-label="Cari catatan"]');
    await input(search,'PAY-DEMO');
    await select(host.querySelector('select'),'paid');
    await click(btn('Terapkan',host));
    await input(search,'UNAPPLIED');
    await click(btn('Export XLS',host));
    const doc=await readBlob(sheets[0]);
    expect(doc).toContain(demo.id);
    expect(doc).not.toMatch(/UNAPPLIED|PAY-GATEWAY|Sesi &amp; Galeri|Lihat detail/);
    expect(doc).toContain('Dicatat (WIB)');
    expect(doc).toMatch(/Mata uang[\s\S]*IDR/);
  });

  it('keeps the two workspaces in one sidebar destination and preserves each filter on history navigation',async()=>{
    logFixture=()=>reply([first,second]);
    await open('/admin/transaction?qa=fixture');
    expect(location.pathname).toBe('/admin/payments');
    expect(location.search).toBe('?qa=fixture&tab=riwayat');
    const tab = name => [...host.querySelectorAll('[role="tab"]')].find(el=>el.textContent===name);
    const active=()=>host.querySelector('[role="tabpanel"][data-state="active"]');
    const history=tab('Riwayat pembayaran'),transactions=tab('Transaksi');
    expect(history.getAttribute('aria-selected')).toBe('true');
    expect(calls('/api/admin/payments')).toHaveLength(0);
    await select(active().querySelector('select[aria-label="Status transaksi"]'),'pending');
    await activate(transactions);
    expect(location.search).toBe('?qa=fixture');
    expect(active().textContent).toContain(demo.id);
    const inputEl=active().querySelector('input[aria-label="Cari catatan"]');
    await input(inputEl,'unsent-draft');
    await activate(history);
    expect(active().querySelector('select[aria-label="Status transaksi"]').value).toBe('pending');
    expect(calls('/api/admin/payment-logs')).toHaveLength(1);
    await act(async()=>{
      window.history.replaceState({},'', '/admin/payments?qa=fixture');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(transactions.getAttribute('aria-selected')).toBe('true');
    expect(active().querySelector('input[aria-label="Cari catatan"]').value).toBe('unsent-draft');
    expect(calls('/api/admin/payments')).toHaveLength(1);
    expect([...host.querySelectorAll('#admin-navigation button')].filter(b=>b.textContent.trim()==='Riwayat pembayaran')).toHaveLength(0);
  });

  it('shows persisted voucher and frame metadata without enriching it from customer or current catalogs',async()=>{
    const frozen={...demo,voucher:{state:'used',id:'voucher-historical',code:'FROZEN_CODE'},frame:{id:'custom-original',name:'Nama sesi lama'}};
    const legacy={...gateway,voucherId:'voucher-deleted',frame:{id:'custom-legacy'}};
    listFixture=()=>reply(page([frozen,legacy,{...free,voucher:{state:'none'}}]));
    await open('/admin/payments');
    expect(host.querySelector('tbody').textContent).toMatch(/FROZEN_CODE.*Nama sesi lama.*voucher-deleted.*custom-legacy.*Tidak pakai.*Tidak tercatat/);
    await click(detailButton(demo.id));
    expect(dialog().textContent).toMatch(/FROZEN_CODE.*Nama sesi lama.*custom-original/);
    expect(fetcher.mock.calls.map(([url])=>pathOf(url).pathname)).toEqual([
      '/api/admin/auth/me','/api/admin/payments','/api/admin/payment-logs',
    ]);
  });

  it('keeps the Riwayat XLS to the selected event statuses and disables empty exports',async()=>{
    logFixture=path=>{expect(path.search).toBe('?view=ledger');return reply([
      {...first,paymentId:'ONLY-PENDING',ip:'192.0.2.99'}, {...second,paymentId:'EXCLUDE-PAID'},
    ]);};
    await open('/admin/transaction');
    const picker=host.querySelector('select[aria-label="Status transaksi"]');
    await select(picker,'pending');await click(btn('Export XLS',host));
    const doc=await readBlob(sheets[0]);
    expect(doc).toContain('ONLY-PENDING');
    expect(doc).not.toMatch(/EXCLUDE-PAID|192\.0\.2\.99/);
    await select(picker,'expired');
    expect(btn('Export XLS',host).disabled).toBe(true);
    expect(calls('/api/admin/payment-logs')).toHaveLength(1);
  });
});
