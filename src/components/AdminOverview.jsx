import AdminReportFilters, {ScopeCaption} from './AdminReportFilters.jsx';
import {defaultReportScope} from '../utils/adminReportScope.js';
import { useState } from 'react';
import AdminNotice, {adminNotice} from './AdminNotice.jsx';
import { ChevronDown } from './ui/icons.jsx';
import { AdminHomeHealth } from './AdminOperations.jsx';
import { HomeLedger, HomeBoothDirectory } from './AdminHomeLedger.jsx';
import { recordStyles as ui } from './AdminRecordLayout.jsx';
import { DashboardHeading, DashboardPage, DashboardPanel, DashboardSessionChart } from './AdminDashboardTemplate.jsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/admin-dashboard-table.jsx';
import { AdminButton } from './ui/admin-form.jsx';
import { defaultOverviewRange, measureAdminOverview } from '../utils/adminOverviewMetrics.js';

const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const number = new Intl.NumberFormat('id-ID');
const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', dateStyle: 'medium' });
const sessionStamp = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const paymentKinds = [
  { kind: 'gateway', title: 'Gateway tercatat', note: 'Lingkungan gateway dan pencairan belum terverifikasi.' },
  { kind: 'simulation', title: 'Simulasi', note: 'Uji coba, bukan uang masuk.' },
  { kind: 'free', title: 'Gratis', note: 'Rp0, termasuk voucher yang menutup harga.' },
  { kind: 'unverified', title: 'Sumber lain', note: 'Sumber pembayaran belum terverifikasi.' },
];

const formattedDay = (key) => dateLabel.format(new Date(key + 'T00:00:00Z'));
const asCount = (ready, value) => ready ? number.format(value) : '—';
const disclosureSummary = 'flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-focus,#245997)] [&::-webkit-details-marker]:hidden';

function DisclosureArrow() {
  return <ChevronDown aria-hidden="true" className="size-3 shrink-0 text-[var(--admin-muted,#5d6169)] group-open:rotate-180" />;
}

function ShowMoney({ ready, row }) {
  if (!ready || (row.missingAmount > 0 && row.missingAmount === row.count)) return <>—</>;
  return <>{rupiah.format(row.amount)}{row.missingAmount > 0 && <span className={ui.hint}> (sebagian)</span>}</>;
}

export default function AdminOverview({ sessions, payments, sourceErrors, loading = false, paymentsLoading = loading, now = new Date(), onOpenSessions, onOpenOperations, onRetry, paymentSessions, reportScope, onScopeChange, onOpenReports, financeAsOf, onReloadPayments }) {
  const [localScope,setLocalScope]=useState(()=>defaultReportScope(now));
  const applied=reportScope || localScope;
  const setApplied=onScopeChange || setLocalScope;
  const [filterVersion,setFilterVersion]=useState(0);
  const switchFilter=patch=>{setApplied({...applied,...patch});setFilterVersion(v=>v+1);};
  const summary = measureAdminOverview({
    sessions: loading ? undefined : sessions,
    payments: paymentsLoading ? undefined : payments,
    sourceErrors, paymentSessions, range: applied, query: applied.query, now,
  });
  const { sessionsReady, paymentsReady, sessionsCreated, recentFinalized, successfulPayments, paymentsByKind, periods } = summary;

  const readFailures = [
    !loading && !sessionsReady && 'Catatan sesi belum tersedia.',
    !paymentsLoading && !paymentsReady && 'Catatan pembayaran belum tersedia.',
  ].filter(Boolean);

  return (
    <DashboardPage className="admin-home" aria-labelledby="admin-overview-title">
      <div className="home-top">
        <DashboardHeading id="admin-overview-title" title="Beranda">
          <span role="status">Analitik booth · {loading ? 'Memuat catatan… ' : ''}{formattedDay(applied.from)} – {formattedDay(applied.to)} (WIB)
             · <ScopeCaption scope={applied}/></span>
        </DashboardHeading>
      <AdminReportFilters key={filterVersion} prefix="overview" scope={applied} onApply={setApplied} now={now}/>
      </div>

      {onOpenOperations && <AdminHomeHealth onOpenOperations={onOpenOperations} />}
      {readFailures.length > 0 && <AdminNotice notice={adminNotice('error',
        readFailures.join(' ') + ' Angka yang belum tersedia ditandai dengan —, bukan nol.',
        {title:'Analitik belum lengkap'})} onAction={onRetry} actionLabel="Muat ulang analitik" />}

      <HomeLedger mode={applied.mode} onModeChange={mode=>switchFilter({mode})} summary={summary} paymentsLoading={paymentsLoading} dateLabel={formattedDay(applied.from)+' – '+formattedDay(applied.to)} rangeControls={
<div className="admin-dashboard-range" role="group" aria-label="Rentang grafik">
          {[1, 7, 28, 90].map((days) => {
            const range = defaultOverviewRange(now, days);
            const selected = applied.from === range.from && applied.to === range.to;
            return <AdminButton key={days} type="button" size="sm" variant="ghost" aria-pressed={selected} onClick={() => switchFilter(range)}>{days===1 ? 'Hari ini' : days+' hari'}</AdminButton>;
          })}
        </div>
      } />

      {onOpenReports && <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={ui.hint}>Transaksi sesuai filter: <strong>{asCount(paymentsReady,summary.reportRows.length)}</strong>. Nominal grafik hanya dari pembayaran berhasil dengan nilai IDR tercatat.</p>
        <div className="flex flex-wrap items-center gap-2">
          {paymentsReady && financeAsOf && <span className={ui.hint}>Data dimuat {sessionStamp.format(financeAsOf)} WIB.</span>}
          {paymentsReady && onReloadPayments && <AdminButton type="button" variant="ghost" onClick={onReloadPayments}>Muat ulang pembayaran</AdminButton>}
          <AdminButton type="button" variant="outline" className="min-h-11" onClick={onOpenReports}>Buka laporan dengan filter ini</AdminButton>
        </div>
      </div>}

      <div className="home-secondary">
      <HomeBoothDirectory />
      <DashboardPanel id="overview-recent-title" title="Galeri terbaru" description="Hingga lima hasil dalam periode ini." className="admin-dashboard-recent"
        action={onOpenSessions && <AdminButton type="button" variant="ghost" onClick={onOpenSessions}>Buka Sesi &amp; Galeri</AdminButton>}>
        {sessionsReady && recentFinalized.length === 0 && <p className={ui.caption}>Tidak ada galeri tercatat untuk pilihan ini.</p>}
        {!sessionsReady && <p className={ui.caption}>{loading ? 'Memuat galeri…' : 'Catatan galeri belum tersedia.'}</p>}
        {sessionsReady && recentFinalized.length > 0 && (
          <Table container={{className:ui.tableRegion}}>
            <TableHeader><TableRow>
              <TableHead scope="col">Kode sesi</TableHead><TableHead scope="col" className="text-right">Sesi dibuat (WIB)</TableHead>
            </TableRow></TableHeader>
            <TableBody>{recentFinalized.map(entry => (
              <TableRow key={entry.id}>
                <TableCell as="th" scope="row" className="text-left font-medium [overflow-wrap:anywhere]">{entry.code}</TableCell>
                <TableCell className="text-right tabular-nums"><time dateTime={entry.createdAt}>{sessionStamp.format(new Date(entry.createdAt))}</time></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
        <p className={`mt-2 ${ui.hint}`}>Galeri dihitung dari hasil yang tercatat di server, bukan unduhan di booth, akses QR, atau bukti cetak.</p>
      </DashboardPanel>
      </div>

      <details className="group home-detail">
        <summary className={disclosureSummary}>Rincian aktivitas sesi <DisclosureArrow /></summary>
      <DashboardPanel id="overview-activity-title" title="Aktivitas sesi" description="Menurut tanggal sesi dibuat (WIB)." className="admin-dashboard-trends">

        {!sessionsReady ? <p className="admin-dashboard-chart-empty">{loading ? 'Memuat aktivitas sesi…' : 'Aktivitas sesi belum tersedia.'}</p>
          : sessionsCreated === 0 ? <p className="admin-dashboard-chart-empty">Tidak ada sesi yang cocok dengan filter ini.</p>
            : <>
              <DashboardSessionChart points={periods} />
              <details className={`group min-w-0 border-t ${ui.line}`}>
                <summary className={disclosureSummary}>Lihat angka per periode <DisclosureArrow /></summary>
                <Table className="min-w-[21rem] border-separate border-spacing-0 tabular-nums" container={{tabIndex:0, role:'region', 'aria-labelledby':'overview-activity-title', className:ui.tableRegion}}>
                  <TableHeader><TableRow>
                    <TableHead scope="col" className="sticky left-0 z-[1] bg-[var(--admin-surface,#fff)]">Tanggal (WIB)</TableHead>
                    <TableHead scope="col" className="text-right">Sesi dibuat</TableHead>
                    <TableHead scope="col" className="text-right">Galeri tercatat</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>{periods.map(period => <TableRow key={period.key}>
                    <TableCell as="th" scope="row" className="sticky left-0 z-[1] bg-[var(--admin-surface,#fff)] text-left font-medium">{period.label}</TableCell>
                    <TableCell className="text-right">{number.format(period.created)}</TableCell>
                    <TableCell className="text-right">{number.format(period.finalized)}</TableCell>
                  </TableRow>)}</TableBody>
                </Table>
              </details>
            </>}

      </DashboardPanel>

      </details>

      <details className={`group min-w-0 border-y ${ui.line}`}>
        <summary className={disclosureSummary}>Rincian pembayaran <DisclosureArrow /></summary>
        <div className="grid min-w-0 gap-3 pb-4" aria-busy={paymentsLoading || undefined}>
          {paymentsLoading && <p className={ui.caption} role="status">Memuat pembayaran…</p>}
          {!paymentsLoading && paymentsReady && !loading && !sessionsReady && !Array.isArray(paymentSessions) && applied.query && <p className={ui.hint}>Catatan sesi belum tersedia. Pencarian pembayaran hanya bisa memakai ID sesi.</p>}
          <p className={ui.caption}>Pembayaran tercatat berhasil: <strong>{asCount(paymentsReady, successfulPayments)}</strong>. Bukan omzet atau pencairan terverifikasi.</p>
          <h2 id="overview-payments-title" className={ui.heading}>Pembayaran menurut sumber</h2>
          <Table className={`min-w-[250px] table-fixed border-b tabular-nums ${ui.line}`}
            container={{className:ui.tableRegion, role:'region', tabIndex:0, 'aria-labelledby':'overview-payments-title'}}>
            <TableHeader className={ui.tableHead}>
              <TableRow>
                <TableHead scope="col" className="w-[48%]">Sumber</TableHead>
                <TableHead scope="col" className="w-[19%] text-right">Catatan</TableHead>
                <TableHead scope="col" className="text-right">Nominal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paymentKinds.map(({ kind, title, note }) => (
                <TableRow key={kind} className={ui.line}>
                  <TableCell as="th" scope="row" className="align-top whitespace-normal text-left font-normal sm:px-3">
                    <span className="block text-sm font-medium" data-ledger-source>{title}</span>
                    <p className={ui.hint}>{note}</p>
                  </TableCell>
                  <TableCell className="align-top text-right sm:px-3">{asCount(paymentsReady, paymentsByKind[kind].count)}</TableCell>
                  <TableCell className="align-top whitespace-normal text-right font-semibold [overflow-wrap:anywhere] sm:px-3" data-ledger-amount><ShowMoney ready={paymentsReady} row={paymentsByKind[kind]} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {paymentsReady && successfulPayments > 0 && (
            <>
              <h2 id="overview-payment-period-title" className={ui.heading}>Pembayaran per periode</h2>
              <Table className={`min-w-[30rem] border-b border-separate border-spacing-0 tabular-nums ${ui.line}`}
                container={{className:ui.tableRegion, role:'region', tabIndex:0, 'aria-labelledby':'overview-payment-period-title'}}>
                <TableHeader className={ui.tableHead}>
                  <TableRow>
                    <TableHead scope="col" className="sticky left-0 z-[1] bg-[var(--admin-sidebar,#f8f8f8)]">Tanggal (WIB)</TableHead>
                    {['Gateway', 'Simulasi', 'Gratis', 'Sumber lain'].map((label) => (
                      <TableHead key={label} scope="col" className="text-right">{label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {periods.map((period) => (
                    <TableRow key={period.key}>
                      <TableCell as="th" scope="row" className={`sticky left-0 z-[1] border-t bg-[var(--admin-surface,#fff)] text-left font-medium ${ui.line}`}>{period.label}</TableCell>
                      {paymentKinds.map(({ kind }) => (
                        <TableCell key={kind} className={`border-t text-right ${ui.line}`}>{number.format(period.payments[kind].count)}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </div>
      </details>
    </DashboardPage>
  );
}
