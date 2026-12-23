// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import AdminPagination from '../src/components/AdminPagination.jsx';
import { adminRowNumber, localPageOf, paginationRange, readAdminListPage } from '../src/utils/adminPagination.js';

let host;
let root;
let fakeFetch;
let local;

function reply(data, status = 200) {
  return Promise.resolve({ ok:status >= 200 && status < 300, status, json:async () => ({ data }) });
}

const button = (label) => [...host.querySelectorAll('button')].find(node => node.textContent.trim() === label);
const named = (label) => host.querySelector(`button[aria-label="${label}"]`);
const nav = () => host.querySelector('[data-slot="pagination"]');
const legend = () => host.querySelector('.admin-pager-range')?.textContent;
const numbers = () => [...host.querySelectorAll('tbody td.admin-record-number')].map(el => el.textContent.trim());
const header = () => host.querySelector('thead th:first-child');
const report = (params,total,prefix) => {
  const page = Number(params.get('page'));
  const pageSize = Number(params.get('pageSize'));
  const offset = (page - 1) * pageSize;
  const items = Array.from({ length:Math.max(0,Math.min(total-offset,pageSize)) },(_,i) => ({
    id:`${prefix}-${String(offset+i+1).padStart(3,'0')}`, sessionId:'fixture', amount:1000, status:'paid',
  }));
  return { page,pageSize,total,totalPages:Math.ceil(total/pageSize),items };
};

async function type(selector, text) {
  const el = host.querySelector(selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set.call(el,text);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  local = new Map([
    ['urbanmenphoto_admin_token','synthetic-test-token'],['urbanmenphoto_admin_user',JSON.stringify({role:'owner'})],
  ]);
  vi.stubGlobal('localStorage',{
    getItem:key=>local.get(key)??null, setItem:(k,v)=>local.set(k,v), removeItem:k=>local.delete(k),
  });
  fakeFetch = vi.fn((url) => {
    const { pathname } = new URL(url,window.location.origin);
    if (pathname === '/api/admin/auth/me') return reply({role:'owner'});
    throw new Error('Unexpected fixture GET: '+pathname);
  });
  vi.stubGlobal('fetch',fakeFetch);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  window.history.replaceState({},'','/');
  vi.unstubAllGlobals();
});

async function open(path) {
  window.history.replaceState({},'',path);
  await act(async () => root.render(<AdminDashboard />));
}

describe('Admin pager keeps real ranges and a stable keyboard target', () => {
  it('clamps local rows before rendering, and only trusts actual consistent server metadata', () => {
    const rows = Array.from({length:12},(_,i)=>i+1);
    const page=localPageOf(rows,3,10);
    expect(page).toEqual({ rows:[11,12], total:12, page:2, pageSize:10, totalPages:2 });
    expect(paginationRange({ ...page,count:2 })).toEqual({ from:11,to:12 });
    expect(readAdminListPage({ items:[], page:3, pageSize:10, total:12, totalPages:2 },3,10).backfillPage).toBe(2);
    expect(readAdminListPage({ items:[1], page:1, pageSize:10, total:12, totalPages:2 },1,10).total).toBeNull();
    expect(readAdminListPage({ items:[1], page:1, pageSize:10 },1,10).total).toBeNull();
    expect(readAdminListPage(rows,2,10).rows).toEqual([11,12]);
    expect(adminRowNumber(0,page)).toBe(11);
    expect(adminRowNumber(1,readAdminListPage({ items:['a','b'], page:2, pageSize:25 },2,25))).toBe(27);
    expect(adminRowNumber(0,readAdminListPage({ items:['a'], page:2 },2,25))).toBeNull();
    expect(adminRowNumber(0,readAdminListPage({ items:['a'], page:1, pageSize:25 },2,25))).toBeNull();
    expect(adminRowNumber(0,readAdminListPage({ items:['a'], page:2,pageSize:10 },2,25))).toBeNull();
  });

  it('uses two native buttons, focuses the current-page marker at the boundary, and hides single page', async () => {
    function Demo({ count }) {
      const [page,setPage] = useState(1);
      const items=Array.from({length:count},(_,i)=>i);
      const now=localPageOf(items,page,10);
      return <AdminPagination {...now} rowCount={now.rows.length} onPageChange={setPage} />;
    }
    await act(async () => root.render(<Demo count={12}/>));
    expect(nav().querySelectorAll('button')).toHaveLength(2);
    expect(legend()).toMatch(/1–10 dari 12/);
    expect(named('Halaman sebelumnya').disabled).toBe(true);
    const next=named('Halaman berikutnya');
    await act(async () => { next.focus(); next.click(); });
    expect(legend()).toMatch(/11–12 dari 12/);
    expect(next.disabled).toBe(true);
    expect(document.activeElement).toBe(nav().querySelector('[aria-current="page"]'));
    await act(async () => root.render(<Demo count={10}/>));
    expect(nav()).toBeNull();
  });

  it('keeps unsubmitted filter drafts out of paging and ignores an aborted out-of-order reply', async () => {
    let resolvePrevious;
    let olderSignal;
    const initial = fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const req=new URL(url,window.location.origin);
      if (req.pathname !== '/api/admin/payments') return initial(url,options);
      if (req.searchParams.get('page') === '2' && !req.searchParams.has('q')) {
        olderSignal=options.signal;
        return new Promise(resolve => { resolvePrevious=()=>resolve(reply(report(req.searchParams,63,'OLDER'))); });
      }
      return reply(report(req.searchParams,req.searchParams.has('q') ? 26 : 63,req.searchParams.has('q') ? 'FILTERED' : 'ORIGINAL'));
    });
    await open('/admin/payments');
    expect(legend()).toMatch(/1–10 dari 63/);
    expect(nav().closest('.admin-table-scroll')).toBeNull();
    expect(header().textContent).toBe('No.');
    expect(header().scope).toBe('col');
    expect(numbers().slice(0,3)).toEqual(['1','2','3']);
    await type('[aria-label="Cari catatan"]','draft-name');
    await act(async () => named('Halaman berikutnya').click());
    expect(olderSignal).toBeTruthy();
    expect(legend()).toMatch(/1–10 dari 63/);
    expect(named('Halaman berikutnya').getAttribute('aria-disabled')).toBe('true');
    await act(async () => button('Terapkan').click());
    expect(olderSignal.aborted).toBe(true);
    expect(legend()).toMatch(/1–10 dari 26/);
    expect(host.querySelector('tbody').textContent).toContain('FILTERED-001');
    expect(numbers().slice(0,2)).toEqual(['1','2']);
    await act(async () => resolvePrevious());
    expect(host.querySelector('tbody').textContent).not.toContain('OLDER');
    expect(legend()).toMatch(/1–10 dari 26/);
  });

  it('refetches an actual server boundary once and does not fake a total when it becomes unavailable', async () => {
    let total=63;
    let partial=false;
    const calls=[];
    const initial=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,opts) => {
      const req=new URL(url,window.location.origin);
      if (req.pathname !== '/api/admin/messages') return initial(url,opts);
      calls.push(Number(req.searchParams.get('page')));
      const result=report(req.searchParams,total,'MESSAGE');
      return reply(partial ? {items:result.items} : result);
    });
    await open('/admin/messages');
    await act(async () => named('Halaman berikutnya').click());
    await act(async () => named('Halaman berikutnya').click());
    expect(legend()).toMatch(/51–63 dari 63/);
    expect(numbers().slice(0,2)).toEqual(['51','52']);
    total=12;
    await act(async () => button('Refresh').click());
    expect(calls).toEqual([1,2,3,3,1]);
    expect(nav()).toBeNull();
    expect(host.querySelectorAll('tbody tr')).toHaveLength(12);
    expect(numbers().at(-1)).toBe('12');
    partial=true;
    await act(async () => button('Refresh').click());
    expect(host.querySelector('.admin-pager-partial').textContent).toContain('Jumlah total belum tersedia.');
    expect(legend()).toBeUndefined();
    expect(numbers()[0]).toContain('Urutan belum tersedia');
    expect(numbers()[0]).not.toMatch(/\d/);
  });

  it('moves keyboard focus to the table when a server shrink removes the pager itself', async () => {
    let total=54;
    const initial=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,opts) => {
      const req=new URL(url,window.location.origin);
      return req.pathname === '/api/admin/payments' ? reply(report(req.searchParams,total,'ROW')) : initial(url,opts);
    });
    await open('/admin/payments');
    const next=named('Halaman berikutnya');
    total=10;
    await act(async () => { next.focus(); next.click(); });
    expect(nav()).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('[aria-label="Daftar catatan"]'));
  });

  it('keeps Gallery owner delete scoped and immediately displays the remaining canonical page', async () => {
    const sessions=Array.from({length:11},(_,i)=>({ id:'sess-'+(i+1), shortCode:'GALLERY-ROWS-'+(i+1), status:'finalized' }));
    const initial=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const {pathname}=new URL(url,window.location.origin);
      if (pathname === '/api/admin/sessions') return reply(sessions);
      if (pathname === '/api/admin/sessions/sess-11' && options?.method === 'DELETE') return reply(null,204);
      return initial(url,options);
    });
    await open('/admin/gallery');
    await act(async () => named('Halaman berikutnya').click());
    expect(host.querySelector('tbody').textContent).toContain('GALLERY-ROWS-11');
    expect(header().textContent).toBe('No.');
    expect(numbers()).toEqual(['No. 11']);
    const rowDelete = [...host.querySelector('tbody').querySelectorAll('button')].find(node => node.textContent === 'Hapus');
    await act(async () => rowDelete.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('GALLERY-ROWS-11');
    await act(async () => [...dialog.querySelectorAll('button')].find(node=>node.textContent==='Hapus').click());
    expect(nav()).toBeNull();
    expect(host.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(host.querySelector('tbody').textContent).not.toContain('GALLERY-ROWS-11');
    expect(numbers().at(-1)).toBe('No. 10');
    expect(fakeFetch.mock.calls.filter(([,opts])=>opts?.method==='DELETE')).toHaveLength(1);
  });

  it('retains Delivery page-size controls, and shows the confirmed offset when a page omits the total', async () => {
    let omitTotal=false;
    const base=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const req=new URL(url,window.location.origin);
      if (req.pathname!=='/api/admin/messages') return base(url,options);
      const payload=report(req.searchParams,75,'PAY');
      if (!omitTotal) return reply(payload);
      return reply({items:payload.items,page:payload.page,pageSize:payload.pageSize});
    });
    await open('/admin/messages');
    await act(async () => named('Halaman berikutnya').click());
    expect(numbers()[0]).toBe('26');
    const size=host.querySelector('select[aria-label="Baris per halaman"]');
    await act(async () => {
      size.value='10';
      size.dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(numbers()).toEqual(['1','2','3','4','5','6','7','8','9','10']);
    omitTotal=true;
    await act(async () => named('Halaman berikutnya').click());
    expect(nav()).toBeNull();
    expect(numbers()[0]).toBe('11');
    expect(host.querySelector('.admin-pager-partial').textContent).toContain('Jumlah total belum tersedia.');
    await type('[aria-label="Cari catatan"]','different applied filter');
    await act(async () => button('Terapkan').click());
    expect(numbers()[0]).toBe('1');
  });

  it('gives Payments ten rows per page, keeps later records, and rejects a conflicting size', async () => {
    const calls=[];
    let wrongSize=false;
    const base=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const req=new URL(url,window.location.origin);
      if (req.pathname!=='/api/admin/payments') return base(url,options);
      calls.push([req.searchParams.get('page'),req.searchParams.get('pageSize'),req.searchParams.get('q')]);
      if (wrongSize) req.searchParams.set('pageSize','25');
      return reply(report(req.searchParams,23,'PAY'));
    });
    await open('/admin/payments');
    expect(numbers()).toEqual(['1','2','3','4','5','6','7','8','9','10']);
    expect(host.querySelector('select[aria-label="Baris per halaman"]')).toBeNull();
    await act(async () => named('Halaman berikutnya').click());
    expect(numbers()[0]).toBe('11');
    expect(numbers().at(-1)).toBe('20');
    expect(legend()).toContain('11–20 dari 23');
    await act(async () => named('Halaman berikutnya').click());
    expect(numbers()).toEqual(['21','22','23']);
    wrongSize=true;
    await act(async () => button('Refresh').click());
    expect(numbers()).toEqual(['21','22','23']);
    expect(host.textContent).toContain('Ukuran halaman pembayaran tidak sesuai');
    wrongSize=false;
    await type('[aria-label="Cari catatan"]','new filter');
    await act(async () => button('Terapkan').click());
    expect(numbers()[0]).toBe('1');
    expect(calls).toEqual([['1','10',null],['2','10',null],['3','10',null],['3','10',null],['1','10','new filter']]);
  });

  it('exposes the six exact payment statuses and applies a chosen or cleared status only on command', async () => {
    const entries=[];
    const base=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const req=new URL(url,window.location.origin);
      if (req.pathname!=='/api/admin/payments') return base(url,options);
      const p=req.searchParams;
      entries.push([p.get('page'),p.get('pageSize'),p.get('status'),p.get('q')]);
      return reply(report(p,23,'PAY'));
    });
    await open('/admin/payments');
    const select=host.querySelector('select[data-slot="native-select"]');
    expect(select.closest('label').textContent).toMatch(/^Status pembayaran/);
    expect(Array.from(select.options, el=>[el.value,el.textContent])).toEqual([
      ['','Semua status'], ['pending','Menunggu'], ['paid','Dibayar'], ['success','Berhasil'],
      ['failed','Gagal'], ['expired','Kedaluwarsa'], ['cancelled','Dibatalkan'],
    ]);
    expect(host.querySelector('input[placeholder="Filter status"]')).toBeNull();
    const choose = value => act(async () => {
      select.focus();
      select.value=value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await choose('pending');
    expect(entries).toEqual([['1','10',null,null]]);
    await act(async () => named('Halaman berikutnya').click());
    expect(numbers()[0]).toBe('11');
    await act(async () => button('Refresh').click());
    await type('[aria-label="Cari catatan"]','fixture');
    await act(async () => button('Terapkan').click());
    expect(numbers()[0]).toBe('1');
    await choose('success');
    expect(document.activeElement).toBe(select);
    await act(async () => named('Halaman berikutnya').click());
    await act(async () => button('Terapkan').click());
    expect(numbers()[0]).toBe('1');
    await choose('');
    await act(async () => button('Terapkan').click());
    expect(entries).toEqual([
      ['1','10',null,null], ['2','10',null,null], ['2','10',null,null],
      ['1','10','pending','fixture'], ['2','10','pending','fixture'],
      ['1','10','success','fixture'], ['1','10',null,'fixture'],
    ]);
    expect(host.querySelector('input[aria-label="Cari catatan"]').value).toBe('fixture');
    expect(host.querySelector('select[aria-label="Baris per halaman"]')).toBeNull();
  });

  it('keeps the compact Transaction filter instant, local, and independent of Refresh', async () => {
    const logs=Array.from({length:23},(_,i)=>({
      id:'audit-payment-'+i,paymentId:'TRANSACTION-'+(i+1),sessionId:'simulated',
      event:'fixture',statusAfter:i<12?'paid':'pending',provider:'fixture',
    }));
    let requests=0;
    const base=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const req=new URL(url,window.location.origin);
      if (req.pathname!=='/api/admin/payment-logs') return base(url,options);
      requests++;
      expect(req.search).toBe('?view=ledger');
      return reply(logs);
    });
    await open('/admin/transaction');
    const toolbar=host.querySelector('.admin-transaction-toolbar');
    const select=toolbar.querySelector('select[aria-label="Status transaksi"][data-slot="native-select"]');
    expect(toolbar.contains(button('Refresh'))).toBe(true);
    expect(select.options[0].textContent).toBe('Semua Status');
    expect(numbers().at(-1)).toBe('10');
    await act(async () => named('Halaman berikutnya').click());
    expect(numbers()[0]).toBe('11');
    const choose = value => act(async () => {
      select.focus();
      select.value=value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await choose('pending');
    expect(document.activeElement).toBe(select);
    expect(requests).toBe(1);
    expect(numbers()[0]).toBe('1');
    expect(host.querySelector('tbody').textContent).toContain('TRANSACTION-13');
    expect(host.querySelector('tbody').textContent).not.toContain('TRANSACTION-1...');
    await act(async () => named('Halaman berikutnya').click());
    expect(numbers()).toEqual(['11']);
    await act(async () => button('Refresh').click());
    expect(requests).toBe(2);
    expect(select.value).toBe('pending');
    expect(numbers()).toEqual(['11']);
    await choose('ALL');
    expect(numbers()[0]).toBe('1');
    expect(requests).toBe(2);
  });

  it('numbers Audit activity in current order while keeping the existing audit ID in detail only', async () => {
    const seed = Array.from({length:12},(_,i)=>({id:'fixture-id-'+i, action:'admin.voucher.update', resource:'voucher-'+i, success:true}));
    const base=fakeFetch.getMockImplementation();
    fakeFetch.mockImplementation((url,options) => {
      const path=new URL(url,window.location.origin).pathname;
      if (path==='/api/admin/audit-logs') return reply(seed);
      if (path==='/api/admin/users') return reply([]);
      return base(url,options);
    });
    await open('/admin/audit_logs');
    const stamps = () => [...host.querySelectorAll('.admin-record-stamp')].map(el=>el.textContent);
    expect(stamps().slice(0,2)).toEqual(['No. 1','No. 2']);
    await act(async () => named('Halaman berikutnya').click());
    expect(stamps()).toEqual(['No. 11','No. 12']);
    expect(host.textContent).not.toContain(seed[10].id);
    await act(async () => host.querySelector('.admin-audit-row').click());
    expect(host.querySelector('.admin-ui-audit aside').textContent).toContain(seed[10].id);
    await type('[aria-label="Cari audit"]','voucher-2');
    expect(stamps()).toEqual(['No. 1']);
  });
});
