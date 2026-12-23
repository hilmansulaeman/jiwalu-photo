// Shared business definition used by Owner home, report preview and XLS.
// Operational session statistics have a separate population; never infer payment from them.
import { checkOverviewRange, defaultOverviewRange } from './adminOverviewMetrics.js';

export const reportModes = [
  ['', 'Semua mode'], ['gateway', 'Gateway tercatat'], ['simulation', 'Simulasi'],
  ['free', 'Gratis'], ['unverified', 'Sumber belum terverifikasi'],
];
export const reportStatuses = [
  ['', 'Semua status'], ['confirmed', 'Semua yang berhasil'], ['pending', 'Menunggu'],
  ['paid', 'Dibayar (paid)'], ['success', 'Berhasil (success)'], ['settlement', 'Settlement'],
  ['failed', 'Gagal'], ['expired', 'Kedaluwarsa'], ['cancelled', 'Dibatalkan'],
];
export const defaultReportScope = now => ({...defaultOverviewRange(now), status:'',mode:'',query:''});
export const reportLabel = (options,code) => options.find(([id])=>id===code)?.[1] ?? 'Tidak diketahui';
export function checkReportScope(scope,now) {
  return checkOverviewRange(scope,now) ||
    (!reportStatuses.some(([id])=>id===(scope.status||'')) || !reportModes.some(([id])=>id===(scope.mode||''))
      ? 'Pilih status dan mode pembayaran yang tersedia.' : '');
}

// Require complete page receipts for authoritative reports. Abort if total changes,
// pages overlap or the response is truncated. Legacy unpaged arrays are all-at-once.
export async function fetchCompleteReportRows(readPage, {signal, allowLegacy=true}={}) {
  let expectedTotal=null, totalPages=1; const result=[], ids=new Set();
  for (let page=1;page<=totalPages;page++) {
    if(signal?.aborted) throw new Error('Pembacaan laporan dibatalkan.');
    const data=await readPage(page,100);
    if(signal?.aborted) throw new Error('Pembacaan laporan dibatalkan.');
    if(allowLegacy && page===1 && Array.isArray(data) && data.every(row=>typeof row?.id==='string' && row.id.trim()))return data;
    const count=data?.total;
    if(!Number.isSafeInteger(count)||count<0||data.page!==page||data.pageSize!==100||
      !Array.isArray(data.items)||data.totalPages!==Math.ceil(count/100)||
      data.items.length!==Math.max(0,Math.min(100,count-(page-1)*100))||
      (expectedTotal!==null && expectedTotal!==count))throw new Error('Daftar belum lengkap. Muat ulang.');
    expectedTotal=count; totalPages=data.totalPages;
    for (const row of data.items) {
      if(typeof row?.id!=='string'||!row.id.trim()||ids.has(row.id.trim()))throw new Error('Daftar berubah. Muat ulang.');
      ids.add(row.id.trim()); result.push(row);
    }
  }
  return result;
}

const wib=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
export function reportWorkbook({scope,summary,owner=false}) {
  if(!summary.paymentsReady)throw new Error('Data laporan belum lengkap.');
  const escape=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  function cell(value,tag='td'){
    const isNumber=typeof value==='number'&&Number.isFinite(value);
    const text=String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
    return '<'+tag+(isNumber?'':' style="mso-number-format:\'\\@\'"')+'>'+escape(!isNumber&&/^[\s]*[=+@-]/.test(text)?"'"+text:text)+'</'+tag+'>';
  }
  const tr=(values,tag)=>'<tr>'+values.map(v=>cell(v,tag)).join('')+'</tr>';
  const rows=summary.reportRows;
  const metadata=[
    ['Laporan pembayaran', 'Berdasarkan tanggal pencatatan, WIB'],
    ['Tanggal mulai',scope.from],['Tanggal selesai',scope.to],['Status',reportLabel(reportStatuses,scope.status||'')],
    ['Mode',reportLabel(reportModes,scope.mode||'')],['Cari sesi',scope.query||'Semua sesi'],['Jumlah transaksi',rows.length],
    ['Cakupan','Satu baris per ID pembayaran. Nominal berhasil hanya IDR valid; bukan pencairan.'],
  ].map(r=>tr(r)).join('');
  const totals=owner?'<table>'+tr(['Mode','Pembayaran berhasil','Nominal berhasil tercatat (IDR)','Nominal tidak tersedia'],'th')+
    reportModes.filter(([id])=>id&&(!scope.mode||id===scope.mode)).map(([id,label])=>{
      const {count,amount,missingAmount}=summary.paymentsByKind[id];
      return tr([label,count,count>0&&count===missingAmount?'':amount,missingAmount]);
    }).join('')+'</table>':'';
  const headers=['ID pembayaran','ID sesi','Waktu tercatat (WIB)','Status tercatat','Mode','Mata uang','Nominal transaksi','Nominal berhasil (IDR)'];
  const body=rows.map(r=>tr([r.id,r.sessionId,wib.format(r.time),r.status,reportLabel(reportModes,r.kind),r.currency,r.amount??'',r.recognizedAmount??''])).join('');
  const html='<!doctype html><html><head><meta charset="utf-8"></head><body><table>'+metadata+'</table><br>'+totals+'<br><table border="1">'+tr(headers,'th')+body+'</table></body></html>';
  return {html,filename:'jiwalu-pembayaran_'+scope.from+'_'+scope.to+'_'+(scope.status||'semua-status')+'_'+(scope.mode||'semua-mode')+'.xls'};
}
