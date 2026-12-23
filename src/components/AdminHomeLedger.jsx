import { useId, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from './ui/admin-dashboard-card.jsx';
import { AdminButton } from './ui/admin-form.jsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/admin-dashboard-table.jsx';
import { DashboardPanel } from './AdminDashboardTemplate.jsx';
import './AdminHome.css';

const money = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
const short = new Intl.NumberFormat('id-ID',{notation:'compact',maximumFractionDigits:1});
const number = new Intl.NumberFormat('id-ID');

function SourceChart({trend,source}) {
  const gradient = useId();
  const values = trend.map(day => day.payments[source].missingAmount ? null : day.payments[source].amount);
  const max = Math.max(0,...values.filter(value => value !== null));
  const allZero = values.every(value => value === 0);
  const width=900, height=140;
  const x = i => trend.length === 1 ? width / 2 : width * i / (trend.length-1);
  const y = amount => max > 0 ? 5 + (height-10)*(1-amount/max) : height-5;
  const segments = [];
  let line = null;
  trend.forEach((day,index) => {
    const row = day.payments[source];
    if (row.missingAmount) { line = null; return; } // Unknown day ≠ zero; never bridge the gap.
    if (!line) { line=[]; segments.push(line); }
    line.push([x(index),y(row.amount)]);
  });
  const tickIndices = [...new Set([0,Math.round((trend.length-1)/3),Math.round((trend.length-1)*2/3),trend.length-1])];
  return <div className="home-money-chart" aria-hidden="true" data-home-series={source}
    data-values={values.map(value => value ?? '?').join(',')}>
    <div className="home-money-axis">{max > 0 && <span>Rp {short.format(max)}</span>}<span>Rp 0</span></div>
    <svg viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none">
      <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".17" /><stop offset="100%" stopColor="currentColor" stopOpacity=".02" /></linearGradient></defs>
      {[5,height/2,height-5].map(v => <line key={v} x1="0" x2={width} y1={v} y2={v} stroke="var(--dash-border)" vectorEffect="non-scaling-stroke" />)}
      {allZero ? <line data-home-zero-line x1="0" x2={width} y1={height-5} y2={height-5}
        stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" /> : segments.map((pts,i) => {
        if(pts.length===1) return <circle key={i} cx={pts[0][0]} cy={pts[0][1]} r="3" fill="currentColor" />;
        const d='M'+pts.map(pt=>pt.join(' ')).join(' L');
        return <g key={i}><path d={d+' V'+(height-5)+' H'+pts[0][0]+' Z'} fill={'url(#'+gradient+')'} />
          <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></g>;
      })}
    </svg>
    <div className="home-money-dates">{tickIndices.map(i=><span key={i}>{trend[i].label.split(' – ')[0]}</span>)}</div>
  </div>;
}

export function HomeLedger({summary, paymentsLoading, dateLabel, rangeControls,mode='',onModeChange}) {
  const source=mode || 'gateway';
  const {paymentsByKind,successfulPayments,sessionsCreated,sessionsFinalized,sessionsReady,paymentsReady,paymentTrend} = summary;
  const row = paymentsByKind[source];
  const isGateway = source === 'gateway';
  const sourceName = {gateway:'gateway',simulation:'simulasi',free:'gratis',unverified:'sumber lain'}[source];
  const hasAmounts = paymentsReady && row.count > row.missingAmount;
  const allAmountsUnknown = paymentsReady && row.count > 0 && !hasAmounts;
  const hasCompletePoint = hasAmounts && paymentTrend.some(d=>d.payments[source].count && !d.payments[source].missingAmount);
  const noPayments = paymentsReady && paymentTrend.length > 0 && row.count === 0;
  const showChart = noPayments || hasCompletePoint;
  const metric = (isReady,value) => isReady ? number.format(value) : '—';
  return <Card as="section" aria-labelledby="home-payments-heading" className="home-ledger admin-dashboard-panel">
    <CardHeader><CardTitle as="h2" id="home-payments-heading">Nilai pembayaran</CardTitle>
      <p className="home-ledger-period">{dateLabel} · WIB</p>
      <div role="group" aria-label="Sumber grafik pembayaran" className="home-sources">
        {[['gateway','Gateway'],['simulation','Simulasi']].map(([id,label])=>
          <AdminButton type="button" variant="ghost" size="sm" key={id} aria-pressed={source===id} onClick={()=>onModeChange?.(id)}>{label}</AdminButton>)}
      </div>
    </CardHeader>
    <CardContent>
      <div className="home-ledger-top">
        <div><span className="home-source-label">{isGateway?'Gateway tercatat':source==='simulation'?'Pembayaran simulasi':source==='free'?'Gratis':'Sumber belum terverifikasi'}</span>
          <strong data-home-amount>{paymentsReady && !allAmountsUnknown ? money.format(row.amount) : '—'}</strong>
          {hasAmounts && row.missingAmount>0 && <span className="home-partial">Nominal sebagian</span>}
        </div>
        {rangeControls}
      </div>
      <p className="home-ledger-note">{isGateway
        ? 'Pembayaran gateway berstatus berhasil; bukan bukti pencairan. Simulasi dan voucher gratis tidak ikut dihitung.'
        : source==='simulation'?'Nilai transaksi simulasi yang berhasil, bukan penerimaan uang.':'Catatan berhasil pada mode ini, bukan bukti penerimaan uang.'}</p>
      {showChart ? <SourceChart source={source} trend={paymentTrend}/> :
        <p className="home-money-empty">{paymentsLoading?'Memuat catatan pembayaran…':!paymentsReady?'Grafik belum tersedia.':
          'Nominal lengkap per periode belum tersedia.'}</p>}
      {noPayments && <p className="home-ledger-note">Belum ada pembayaran {sourceName} yang berhasil untuk filter ini.</p>}
      {showChart && <details className="home-trend-data">
        <summary>Lihat angka grafik</summary>
        <Table container={{className:'admin-table-scroll',tabIndex:0,role:'region','aria-label':'Angka grafik pembayaran'}}>
          <TableHeader><TableRow><TableHead scope="col">Periode (WIB)</TableHead><TableHead scope="col">Nominal {sourceName}</TableHead></TableRow></TableHeader>
          <TableBody>{paymentTrend.map(day=><TableRow key={day.key}><TableCell as="th" scope="row">{day.label}</TableCell>
            <TableCell>{day.payments[source].missingAmount ? 'Tidak lengkap' : money.format(day.payments[source].amount)}</TableCell></TableRow>)}</TableBody>
        </Table>
      </details>}
      <dl className="home-metrics admin-dashboard-overview-metrics">
        <div><dt>Sesi dibuat</dt><dd>{metric(sessionsReady,sessionsCreated)}</dd></div>
        <div><dt>Galeri tercatat</dt><dd>{metric(sessionsReady,sessionsFinalized)}</dd></div>
        <div><dt>Pembayaran berhasil</dt><dd>{metric(paymentsReady,successfulPayments)}</dd><small>{mode?'Mode terpilih':'Semua sumber'}</small></div>
      </dl>
    </CardContent>
  </Card>;
}

export function HomeBoothDirectory() {
  // Identifies this device only. Payment & session records lack a booth key,
  // so never attribute an installation-wide sum to the currently named booth.
  const [label] = useState(() => {
    try {
      // Use only the operator's saved display label, never a newly generated
      // default booth ID or a guessed name for historical payments.
      const name = JSON.parse(window.localStorage.getItem('potobox_kiosk_settings') || '{}').kioskName;
      if (typeof name === 'string' && name.trim()) return name.trim();
    } catch { /* storage is optional on this device */ }
    return 'Booth ini';
  });
  return <DashboardPanel id="home-booths" title="Daftar booth" description="Identitas lokal di perangkat ini.">
    <div className="home-booth-line"><strong>{label}</strong><span>Perangkat ini</span></div>
    <p className="home-ledger-note">Ringkasan menampilkan total server. Transaksi belum ditautkan ke ID booth, jadi belum ada peringkat antarbooth.</p>
  </DashboardPanel>;
}
