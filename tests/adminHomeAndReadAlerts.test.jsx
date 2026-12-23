// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi,afterEach,beforeEach} from 'vitest';
import AdminOverview from '../src/components/AdminOverview.jsx';
import {AdminHomeHealth,AdminDeviceChecks} from '../src/components/AdminOperations.jsx';
import WalletTab from '../src/components/WalletTab.jsx';
import {measureAdminOverview} from '../src/utils/adminOverviewMetrics.js';

const now=new Date('2026-12-21T02:00:00Z');
const session={id:'S1',shortCode:'TEST',status:'finalized',createdAt:'2026-12-20T17:04:00Z'};
const payment=(id,provider,amount,createdAt,status='paid')=>({id,sessionId:'S1',status,provider,amount,createdAt,currency:'IDR'});
const rows=[
  payment('early','midtrans',5000,'2026-12-20T16:59:59Z'),
  payment('today','midtrans',12000,'2026-12-20T17:00:00Z'),
  payment('sim','dummy',34000,'2026-12-21T01:00:00Z'),
  payment('free','free',0,'2026-12-20T23:00:00Z'),
  payment('pending','midtrans',99000,'2026-12-21T01:00:00Z','pending'),
  payment('future','midtrans',95000,'2026-12-21T02:00:01Z')
];
let host,root;
const ok=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>({data}),text:async()=>JSON.stringify({data})});
const fail=status=>({ok:false,status,json:async()=>({error:{message:'PRIVATE-SERVER-DIAGNOSTIC'}})});
const button=name=>[...host.querySelectorAll('button')].find(el=>el.textContent.trim()===name);
const click=async name=>act(async()=>button(name).click());
const render=el=>act(async()=>root.render(el));
const err=()=>host.querySelector('[data-admin-notice="error"]');
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const storage=new Map();
  vi.stubGlobal('localStorage',{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)});
  vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('Unexpected synthetic request');}));
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.restoreAllMocks();
});
describe('Beranda: no guessed health, earnings or per-booth attribution',()=>{
  it('uses real WIB day boundaries and separates simulation and free from gateway',async()=>{
    await render(<AdminOverview now={now} sessions={[session]} payments={rows}/>);
    expect(host.querySelector('h1').textContent).toBe('Beranda');
    expect(host.querySelector('[data-home-amount]').textContent).toMatch(/17\.000/);
    await click('Hari ini');
    expect(host.querySelector('[data-home-amount]').textContent).toMatch(/12\.000/);
    expect(host.querySelector('[data-home-series="gateway"]').getAttribute('data-values')).toBe('12000');
    await click('Simulasi');
    expect(host.querySelector('[data-home-series="simulation"]').getAttribute('data-values')).toBe('34000');
    expect(host.querySelector('.home-ledger-note').textContent).toContain('bukan penerimaan uang');
    expect(host.querySelector('[aria-labelledby="home-booths"]').textContent).toContain('belum ditautkan ke ID booth');
    expect(host.textContent).not.toMatch(/99\.000|95\.000/);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps genuine empty, missing amounts and unavailable distinct without seeded curves',async()=>{
    const go=vi.fn();
    await render(<AdminOverview now={now} sessions={[]} payments={[]} onRetry={go}/>);
    expect(err()).toBeNull();expect(host.querySelector('[data-home-amount]').textContent).toMatch(/Rp\s*0/);
    const zero = host.querySelector('[data-home-series="gateway"]');
    expect(zero.dataset.values.split(',')).toEqual(Array(28).fill('0'));
    expect(zero.querySelector('[data-home-zero-line]').getAttribute('x2')).toBe('900');
    expect(zero.querySelector('.home-money-axis').textContent).toBe('Rp 0');
    expect(host.textContent).toContain('Belum ada pembayaran gateway');
    await click('Hari ini');
    expect(host.querySelector('[data-home-series="gateway"]').dataset.values).toBe('0');
    expect(host.querySelector('[aria-label="Angka grafik pembayaran"] tbody').textContent).toMatch(/Rp\s*0/);
    await render(<AdminOverview now={now} sessions={[]} payments={[]} paymentsLoading onRetry={go}/>);
    expect(host.querySelector('[data-home-series]')).toBeNull();
    expect(host.textContent).toContain('Memuat catatan pembayaran');
    await render(<AdminOverview now={now} sessions={[session]} payments={[{...rows[1],amount:null}]} onRetry={go}/>);
    expect(host.querySelector('[data-home-amount]').textContent).toBe('—');expect(err()).toBeNull();
    expect(host.querySelector('[data-home-series]')).toBeNull();
    await render(<AdminOverview now={now} sessions={[session]} payments={[rows[2],rows[4]]} onRetry={go}/>);
    expect(host.querySelector('[data-home-series="gateway"]').dataset.values).toBe('0');
    await click('Simulasi');
    expect(host.querySelector('[data-home-series="simulation"]').dataset.values).toBe('34000');
    expect(host.querySelector('[data-home-zero-line]')).toBeNull();
    await render(<AdminOverview now={now} sessions={[session]} payments={[rows[1]]} sourceErrors={['payments','sessions']} onRetry={go}/>);
    expect(host.querySelectorAll('[data-admin-notice="error"]')).toHaveLength(1);
    expect(err().textContent).toContain('Catatan sesi belum tersedia. Catatan pembayaran belum tersedia.');
    expect(host.querySelector('[data-home-series]')).toBeNull();
    await click('Muat ulang analitik');expect(go).toHaveBeenCalledOnce();
  });
  it('bounds long windows and never turns missing-currency days into known zero',()=>{
    const data=measureAdminOverview({now,payments:[{...rows[0],currency:'USD'},rows[1]],sessions:[],range:{from:'2026-12-19',to:'2026-12-21'}});
    expect(data.paymentTrend.map(d=>[d.key,d.payments.gateway.amount,d.payments.gateway.missingAmount])).toEqual([
      ['2026-12-19',0,0],['2026-12-20',0,1],['2026-12-21',12000,0]]);
    const long=measureAdminOverview({now,sessions:[],payments:[],range:{from:'1995-01-01',to:'2026-12-21'}});
    expect(long.paymentTrend.length).toBeLessThanOrEqual(56);
  });
  it('makes only passive reads for health, does not misreport an offline gallery as server failure, retries',async()=>{
    let healthy=false;
    const request=vi.fn(async u=>{const path=new URL(u).pathname;
      if(path==='/api/frames')return ok([]);
      if(path==='/health')return healthy?ok({ok:true}):fail(503);
      throw Error('Unexpected read');});
    vi.stubGlobal('fetch',request);const nav=vi.fn();
    await render(<AdminHomeHealth onOpenOperations={nav}/>);
    expect(err().textContent).toContain('koneksi server');expect(host.textContent).not.toContain('PRIVATE-');
    expect([...host.querySelectorAll('dd')].map(d=>d.textContent)).toEqual(['Belum diketahui','0 bingkai','Belum diketahui']);
    healthy=true;await click('Muat ulang kesehatan');expect(err()).toBeNull();
    expect(host.textContent).toContain('Terhubung');expect(host.textContent).toContain('Belum tersedia');
    await click('Buka Operasional');expect(nav).toHaveBeenCalledOnce();
    expect(request.mock.calls.map(([u])=>new URL(u).pathname).sort()).toEqual(['/api/frames','/api/frames','/health','/health']);
  });
  it('shows a wallet 503 as error with retry, but a 501 honestly as unsupported',async()=>{
    let response=fail(503);
    vi.stubGlobal('fetch',vi.fn(async()=>response));
    await render(<WalletTab adminToken="synthetic"/>);
    expect(err().textContent).toContain('Catatan dompet tidak dapat dimuat');expect(host.textContent).not.toContain('PRIVATE-');
    response=fail(501);await click('Muat ulang');expect(err()).toBeNull();
    expect(host.textContent).toContain('tidak mendukung catatan dompet');
  });
  it('retries only failed passive health source, never querying the camera',async()=>{
    let healthy=false;
    const request=vi.fn(async u=>{const p=new URL(u).pathname;
      if(p==='/health')return healthy?ok({ok:true}):fail(503);
      if(p==='/api/booth-project-status')return fail(404);
      throw Error('Unexpected endpoint');});
    vi.stubGlobal('fetch',request);
    await render(<AdminDeviceChecks onNavigate={vi.fn()} owner/>);
    expect(err()).toBeTruthy();
    healthy=true;await click('Muat ulang status perangkat');
    expect(err()).toBeNull();expect(request.mock.calls.map(([u])=>new URL(u).pathname).sort()).toEqual(['/api/booth-project-status','/health','/health']);
  });
});
