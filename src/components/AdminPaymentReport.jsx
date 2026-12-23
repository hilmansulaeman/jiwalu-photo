import {useMemo,useState} from 'react';
import AdminNotice,{adminNotice} from './AdminNotice.jsx';
import {AdminPageHeader} from './AdminUi.jsx';
import {AdminButton} from './ui/admin-form.jsx';
import {Table,TableHead,TableHeader,TableBody,TableCell,TableRow} from './ui/admin-dashboard-table.jsx';
import {recordStyles as ui} from './AdminRecordLayout.jsx';
import AdminPagination from './AdminPagination.jsx';
import {localPageOf} from '../utils/adminPagination.js';
import AdminReportFilters,{ScopeCaption} from './AdminReportFilters.jsx';
import {measureAdminOverview} from '../utils/adminOverviewMetrics.js';
import {reportModes,reportLabel,reportWorkbook} from '../utils/adminReportScope.js';
import {formatPaymentWib,formatPaymentAmount,paymentStatus} from '../utils/adminPaymentPresentation.js';

export default function AdminPaymentReport({scope,onApply,ledger,lookup,owner=false,download,onBackHome}){
  const [page,setPage]=useState(1),[notice,setNotice]=useState(null);
  const missing=ledger.failed || (!!scope.query && lookup.failed);
  const loading=ledger.loading || (!!scope.query && lookup.loading);
  const summary=useMemo(()=>measureAdminOverview({sessions:lookup.rows, payments:missing||loading?undefined:ledger.rows,
    range:scope,query:scope.query,now:ledger.asOf||new Date()}),[scope,missing,loading,ledger.rows,lookup.rows,ledger.asOf]);
  const ready=summary.paymentsReady && !missing && !loading;
  const list=localPageOf(summary.reportRows,page,10);
  const apply=next=>{setPage(1);setNotice(null);onApply(next);};
  const reload=()=>{setNotice(null);ledger.retry();if(scope.query)lookup.retry();};
  const xls=()=>{
    if(!ready || !summary.reportRows.length)return;
    try{const {html,filename}=reportWorkbook({scope,summary,owner});download(filename,html);setNotice(adminNotice('info','Unduhan '+summary.reportRows.length+' transaksi sesuai filter dimulai.'));}
    catch{setNotice(adminNotice('error','File belum bisa disiapkan. Coba lagi.'));}
  };
  return <section className="admin-ui-panel min-w-0 space-y-4" aria-label="Laporan pembayaran">
    <AdminPageHeader title="Laporan" description={owner?"Cocokkan transaksi dengan angka di Beranda sebelum mengunduh Excel.":"Pilih periode, status, dan mode sebelum mengunduh daftar transaksi."}>
      {onBackHome&&<AdminButton type="button" variant="outline" onClick={onBackHome}>Lihat di Beranda</AdminButton>}
    </AdminPageHeader>
    <AdminReportFilters prefix="report" scope={scope} onApply={apply} now={new Date()} openByDefault/>
    <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[var(--admin-outline)] pt-3">
      <div><h2 className={ui.heading}>Rekap pembayaran</h2>
        <p className={ui.caption}>{scope.from} – {scope.to} WIB · <ScopeCaption scope={scope}/></p></div>
      <div className="flex flex-wrap gap-2">
        {ready&&<AdminButton type="button" variant="outline" onClick={reload}>Muat ulang data</AdminButton>}
        <AdminButton type="button" disabled={!ready||!list.total} onClick={xls}>Unduh Excel pembayaran</AdminButton></div>
    </div>
    {missing?<AdminNotice notice={adminNotice('error','Daftar pembayaran atau pencarian sesi belum lengkap. Tidak ada angka atau unduhan dari data parsial.')} actionLabel="Muat ulang laporan" onAction={reload}/>:
      loading?<p role="status">Memuat seluruh halaman transaksi…</p>:null}
    {ready&&<>
      <p className={ui.hint}>Data dimuat {formatPaymentWib(ledger.asOf.toISOString())}. Excel memakai catatan yang sama, bukan meminta daftar baru.</p>
      <p className={ui.caption}><strong data-report-count>{list.total}</strong> transaksi cocok · satu baris per ID pembayaran, bukan per perubahan status. Nominal berhasil hanya menghitung IDR yang tercatat; bukan bukti pencairan.</p>
      {owner&&<dl aria-label="Nominal berhasil per mode" className="grid gap-2 min-[460px]:grid-cols-2 lg:grid-cols-4">
        {reportModes.filter(([id])=>id&&(!scope.mode||scope.mode===id)).map(([id,label])=>{
          const {count,amount,missingAmount}=summary.paymentsByKind[id];
          return <div key={id} className="min-w-0 border-l-2 border-[var(--admin-outline)] pl-2">
            <dt className={ui.hint}>{label}</dt><dd className="font-semibold tabular-nums" data-report-mode={id}>{count&&missingAmount===count?'—':formatPaymentAmount(amount,'IDR')}</dd>
            <small>{count} berhasil{missingAmount?' · '+missingAmount+' nominal tidak tersedia':''}</small></div>;
        })}
      </dl>}
      {list.rows.length ? <>
        <Table className="min-w-[37rem]" container={{className:ui.tableRegion,tabIndex:0,role:'region','aria-label':'Transaksi untuk diekspor'}}>
          <TableHeader><TableRow>{['No.','Waktu (WIB) / ID','Status','Mode','Nominal akhir'].map(h=><TableHead scope="col" key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{list.rows.map((r,i)=><TableRow key={r.id}><TableCell>{(list.page-1)*10+i+1}</TableCell>
            <TableCell>{formatPaymentWib(new Date(r.time).toISOString())}<small className="block">{r.id}</small></TableCell>
            <TableCell>{paymentStatus(r.status).label} <small>({r.status||'—'})</small></TableCell><TableCell>{reportLabel(reportModes,r.kind)}</TableCell>
            <TableCell className="tabular-nums">{r.amount===null?'—':r.currency==='IDR'?formatPaymentAmount(r.amount,r.currency):r.currency?r.amount.toLocaleString('id-ID')+' '+r.currency:r.amount.toLocaleString('id-ID')+' (mata uang tidak tercatat)'}</TableCell></TableRow>)}</TableBody>
        </Table>
        <AdminPagination {...list} rowCount={list.rows.length} onPageChange={setPage} label="Halaman laporan pembayaran"/>
      </>:<p className={ui.caption}>Tidak ada transaksi yang cocok. Ubah filter untuk melihat catatan lain.</p>}
      {notice && <AdminNotice notice={notice}/>}
    </>}
  </section>;
}
