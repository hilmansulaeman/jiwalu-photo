// @vitest-environment jsdom
import {describe,it,expect,vi,afterEach,beforeEach} from 'vitest';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import {measureAdminOverview} from '../src/utils/adminOverviewMetrics.js';
import {checkReportScope,defaultReportScope,fetchCompleteReportRows,reportWorkbook} from '../src/utils/adminReportScope.js';
vi.mock('../src/utils/supabaseClient',()=>({supabase:null}));

const now=new Date('2026-12-22T16:59:59.999Z');
const scope={from:'2026-12-22',to:'2026-12-22',status:'',mode:'',query:''};
const pay=(id,extras={})=>({id,sessionId:'session-'+id,provider:'midtrans',status:'paid',amount:30000,currency:'IDR',createdAt:'2026-12-21T17:00:00Z',...extras});
const rows=[pay('new'),pay('sim',{provider:'qris-simulation',amount:8000}),pay('not-paid',{status:'pending',amount:120000}),pay('free',{provider:'free',amount:0}),
  pay('old',{createdAt:'2026-12-21T16:59:59.999Z'}),pay('future',{createdAt:'2026-12-22T17:00:00Z'}),pay('bad-value',{currency:'USD'}),pay('old-version',{status:'paid',updatedAt:'2026-12-22T00:00:00Z'}),pay('old-version',{status:'failed',updatedAt:'2026-12-22T01:00:00Z'})];
function measure(patch={},data=rows){const applied={...scope,...patch};return measureAdminOverview({sessions:[],payments:data,query:applied.query,range:applied,now});}
const parse=html=>new DOMParser().parseFromString(html,'text/html');
const asRows=table=>[...table.rows].map(tr=>[...tr.cells].map(td=>td.textContent));
describe('A single recorded payment reporting definition',()=>{
  it('includes both WIB endpoints, deduplicates by newest record, partitions sources and only recognizes successful IDR',()=>{
    const m=measure();
    expect(m.reportRows.map(r=>r.id).sort()).toEqual(['bad-value','free','new','not-paid','old-version','sim']);
    expect(m.paymentsByKind.gateway).toEqual({count:2,amount:30000,missingAmount:1});
    expect(m.paymentsByKind.simulation.amount).toBe(8000);
    expect(m.reportRows.find(r=>r.id==='old-version').recognizedAmount).toBe(null);
    expect(measure({status:'confirmed',mode:'simulation'}).reportRows.map(r=>r.id)).toEqual(['sim']);
    expect(measure({status:'pending',mode:'gateway'}).reportRows.map(r=>r.id)).toEqual(['not-paid']);
    expect(measure({status:'settlement'},[pay('s',{status:'settlement'}),pay('p')]).reportRows.map(r=>r.id)).toEqual(['s']);
  });
  it('exports scoped rows rather than status events; excludes private properties & unrecognized money; staff gets no owner summary',()=>{
    const d=pay('=sum-test',{raw:'PRIVATE_RAW',email:'PRIVATE_EMAIL',shortCode:'PRIVATE_LINK',url:'PRIVATE_MEDIA',status:'success'});
    const m=measure({},[d,...rows]);const owner=parse(reportWorkbook({scope,summary:m,owner:true}).html);
    const tables=owner.querySelectorAll('table'), items=asRows(tables[2]);
    expect(items.length-1).toBe(m.reportRows.length);
    expect(items.find(r=>r[0]==='not-paid').at(-1)).toBe('');expect(items.find(r=>r[0]==='bad-value').at(-1)).toBe('');
    expect(items.find(r=>r[0]==='sim').at(-1)).toBe('8000');
    expect(items.some(r=>r[0]==="'=sum-test")).toBe(true);expect(owner.body.textContent).not.toMatch(/PRIVATE_/);
    expect(asRows(tables[1]).find(r=>r[0]==='Gateway tercatat')).toEqual(['Gateway tercatat','3','60000','1']);
    expect(parse(reportWorkbook({scope,summary:m,owner:false}).html).querySelectorAll('table')).toHaveLength(2);
  });
  it('distinguishes no data from an unavailable source',()=>{
    expect(measure({},[]).reportRows.length).toBe(0);
    const m=measureAdminOverview({payments:rows,sourceErrors:['payments'],now,range:scope});
    expect(()=>reportWorkbook({scope,summary:m})).toThrow();expect(m.paymentsReady).toBe(false);
    expect(checkReportScope({...scope,from:'2026-02-30'},now)).toBeTruthy();expect(checkReportScope({...scope,status:'fake'},now)).toBeTruthy();
  });
  const pag=(p,total,items)=>({page:p,pageSize:100,total,totalPages:Math.ceil(total/100),items});
  it('reads the complete ledger; rejects truncated, mismatched, moved, duplicate and failed pages',async()=>{
    const block=Array.from({length:100},(_,i)=>pay('row-'+i));
    expect(await fetchCompleteReportRows(p=>p===1?pag(1,101,block):pag(2,101,[pay('end')]))).toHaveLength(101);
    for (const second of [pag(1,101,[pay('end')]),pag(2,100,[]),pag(2,101,[]),pag(2,101,[pay('row-0')]),{items:[]}]) {
      await expect(fetchCompleteReportRows(p=>p===1?pag(1,101,block):second)).rejects.toThrow();
    }
    expect(await fetchCompleteReportRows(()=>pag(1,0,[]))).toEqual([]);
  });
});
let host,root,store,role,download,log,requests,source,rejectSecond;
const OK=d=>({ok:true,status:200,json:async()=>({data:d})});
const btn=(text,n=host)=>[...n.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
const click=async b=>{expect(b).toBeTruthy();await act(async()=>b.click());};
const pick=async(label,value)=>{await act(async()=>{const sel=host.querySelector('select[aria-label="'+label+'"]');sel.value=value;sel.dispatchEvent(new Event('change',{bubbles:true}));});};
const readBlob=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsText(b);});
beforeEach(()=>{
  role='owner';source=rows;rejectSecond=false;log=[];requests=[];store=new Map([['urbanmenphoto_admin_token','fixture']]);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('localStorage',{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)});
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);
  vi.stubGlobal('fetch',vi.fn(async url=>{
    const u=new URL(url);requests.push(u.pathname+u.search);
    if(u.pathname==='/api/admin/auth/me')return OK({id:'u',role,email:'user@example.invalid'});
    if(u.pathname==='/health')return OK({ok:true});if(u.pathname==='/api/frames')return OK([]);
    if(u.pathname==='/api/admin/sessions')return OK([{id:'session-sim',shortCode:'EXACT'}]);
    if(u.pathname==='/api/admin/payments'){
      const page=Number(u.searchParams.get('page'));if(rejectSecond&&page===2)return {ok:false,status:503,json:async()=>({})};
      if(source===rows)return OK(source);
      const size=Number(u.searchParams.get('pageSize'));return OK({page,pageSize:size,total:source.length,totalPages:Math.ceil(source.length/size),items:source.slice((page-1)*size,page*size)});
    }
    throw Error('Unexpected synthetic read '+u.pathname);
  }));
  vi.stubGlobal('URL',class extends URL {static createObjectURL(blob){download=blob;log.push(blob);return 'blob:test';}static revokeObjectURL(){}});
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();window.history.replaceState({},'','/');vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function render(path){window.history.replaceState({},'',path);await act(async()=>root.render(<AdminDashboard/>));}
describe('Beranda → Laporan → XLS through Admin',()=>{
  it('transfers applied filters and same snapshot, not unapplied form edits, and downloads all matching rows',async()=>{
    source=Array.from({length:125},(_,i)=>pay('row-'+i,{provider:i===0?'midtrans':'dummy',status:i===1?'pending':'paid',amount:1000}));
    await render('/admin');
    await pick('Status pembayaran','paid');await pick('Mode pembayaran','simulation');
    await click(btn('Terapkan filter'));expect(host.querySelector('[data-home-amount]').textContent).toMatch(/123\.000/);
    await pick('Mode pembayaran','gateway'); // still a draft
    await click(btn('Buka laporan dengan filter ini'));
    expect(host.querySelector('[data-report-count]').textContent).toBe('123');
    expect(host.querySelector('[data-report-mode=simulation]').textContent).toMatch(/123\.000/);
    const before=requests.length;await click(btn('Unduh Excel pembayaran'));expect(requests.length).toBe(before);
    const list=asRows(parse(await readBlob(download)).querySelectorAll('table')[2]);
    expect(list.length-1).toBe(123);expect(list.slice(1).reduce((n,r)=>n+Number(r.at(-1)),0)).toBe(123000);
    expect(requests.filter(x=>x.includes('/payments?'))).toHaveLength(2);
    await click(btn('Lihat di Beranda'));expect(host.querySelector('[data-home-amount]').textContent).toMatch(/123\.000/);
  });
  it('fails closed on a later page and permits retry; Staff sees only its authorized report',async()=>{
    role='staff';source=Array.from({length:101},(_,i)=>pay('s-'+i));rejectSecond=true;
    await render('/admin/reports');expect(btn('Unduh Excel pembayaran').disabled).toBe(true);expect(host.querySelector('[data-report-count]')).toBeNull();expect(host.querySelector('[role=alert]')).not.toBeNull();
    rejectSecond=false;await click(btn('Muat ulang laporan'));expect(host.querySelector('[data-report-count]').textContent).toBe('101');
    expect(host.querySelector('[data-report-mode]')).toBeNull();expect(btn('Lihat di Beranda')).toBeFalsy();expect(host.textContent).not.toMatch(/Audit aktivitas/);
    expect(requests.every(x=>!x.startsWith('/api/admin/sessions'))).toBe(true);
  });
});
