import { useEffect, useRef, useState } from 'react';
import { sessionDetailHref } from '../utils/adminLinkedSession.js';
import { ChevronRight } from 'lucide-react';
import { backendRequest } from '../utils/backendApi.js';
import {
  formatPaymentAmount, formatPaymentWib, paymentAmount, paymentReference, paymentSource, paymentStatus, paymentVoucher, paymentFrame, readPaymentTimeline,
} from '../utils/adminPaymentPresentation.js';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import { AdminNumberHead, AdminNumberCell } from './AdminRecordNumber.jsx';
import { AdminButton } from './ui/admin-form.jsx';
import { AdminDialog } from './ui/admin-overlay.jsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/admin-dashboard-table.jsx';

export function PaymentStatusBadge({ status }) {
  const {label,tone} = paymentStatus(status);
  return <span className="admin-ui-status normal-case" data-tone={tone}>{label}</span>;
}

export function AdminPaymentsTable({ rows, dataset, tableRegion, loading, onDetail }) {
  return <div ref={tableRegion} className="admin-table-scroll admin-ui-table admin-payments-table"
    role="region" tabIndex={0} aria-label="Daftar catatan" aria-busy={loading || undefined}>
    <Table bare role="table">
      <TableHeader role="rowgroup">
        <TableRow role="row">
          <AdminNumberHead role="columnheader" />
          <TableHead scope="col" role="columnheader">ID pembayaran</TableHead>
          <TableHead scope="col" role="columnheader">Status dan sumber</TableHead>
          <TableHead scope="col" role="columnheader" className="admin-payment-value">Nominal akhir</TableHead>
          <TableHead scope="col" role="columnheader">Voucher</TableHead>
          <TableHead scope="col" role="columnheader">Frame</TableHead>
          <TableHead scope="col" role="columnheader">Dicatat</TableHead>
          <TableHead scope="col" role="columnheader"><span className="sr-only">Tindakan</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup">
        {rows.map((payment,index) => {
          const id = paymentReference(payment?.id);
          const date = formatPaymentWib(payment?.createdAt);
          const voucher = paymentVoucher(payment);
          const frame = paymentFrame(payment);
          return <TableRow role="row" key={id || index}>
            <AdminNumberCell role="cell" index={index} slice={dataset} />
            <TableCell as="th" scope="row" role="rowheader" className="admin-payment-reference">
              {id ? <code title={id}>{id}</code> : <span className="admin-payment-muted">ID tidak tersedia</span>}
            </TableCell>
            <TableCell role="cell" className="admin-payment-state">
              <PaymentStatusBadge status={payment?.status} />
              <span className="admin-payment-muted">{paymentSource(payment).label}</span>
            </TableCell>
            <TableCell role="cell" className="admin-payment-value">
              <span className="admin-payment-mobile-label admin-payment-muted" aria-hidden="true">Nominal akhir</span>
              <strong>{formatPaymentAmount(payment?.amount,payment?.currency)}</strong>
            </TableCell>
            <TableCell role="cell" className="admin-payment-attribute admin-payment-voucher">
              <span className="admin-payment-mobile-label admin-payment-muted" aria-hidden="true">Voucher</span>
              <span className="admin-payment-attribute-value" title={voucher.label}>{voucher.label}</span>
            </TableCell>
            <TableCell role="cell" className="admin-payment-attribute admin-payment-frame">
              <span className="admin-payment-mobile-label admin-payment-muted" aria-hidden="true">Frame</span>
              <span className="admin-payment-attribute-value" title={frame.label}>{frame.label}</span>
            </TableCell>
            <TableCell role="cell" className="admin-payment-clock">
              {date === '—' ? 'Waktu tidak tersedia' : <time dateTime={payment.createdAt}>{date}</time>}
            </TableCell>
            <TableCell role="cell" className="admin-payment-action">
              {id && <AdminButton type="button" variant="ghost" size="sm" aria-label={'Lihat detail pembayaran ' + id}
                onClick={event => onDetail(payment,event.currentTarget)}>
                Detail <ChevronRight aria-hidden="true" />
              </AdminButton>}
            </TableCell>
          </TableRow>;
        })}
      </TableBody>
    </Table>
  </div>;
}

export function AdminPaymentDetails({ payment, adminToken, opener, onClose, onOpenSession, focusSessionLink }) {
  const handoffFocus = useRef(false);
  const [attempt,setAttempt] = useState(0);
  const [timeline,setTimeline] = useState({status:'loading'});
  const id = paymentReference(payment.id);
  const sessionId = paymentReference(payment.sessionId);
  const source = paymentSource(payment);
  const voucher = paymentVoucher(payment);
  const frame = paymentFrame(payment);
  const discount = paymentAmount(payment.discountAmount,payment.currency);

  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    const params = new URLSearchParams({paymentId:id,view:'ledger'});
    backendRequest('/api/admin/payment-logs?' + params,adminToken,{signal,cache:'no-store',redirect:'error'}).then(data => {
      if (!signal.aborted) setTimeline({status:'ready',rows:readPaymentTimeline(data,payment)});
    }).catch(error => {
      if (!signal.aborted) setTimeline(error?.status === 403
        ? {status:'denied', message:'Akun ini tidak bisa melihat riwayat pembayaran.'}
        : {status:'error', message:adminErrorText(error,'Riwayat pembayaran tidak dapat dimuat.')});
    });
    return () => controller.abort();
  },[adminToken,id,payment,attempt]);

  return <AdminDialog open title="Detail pembayaran" description="Status terakhir di daftar dan riwayat untuk pembayaran ini."
    onOpenChange={open => { if (!open) onClose(); }} className="admin-payment-detail" restoreFocusRef={opener} skipFocusRestoreRef={handoffFocus}>
    <div className="admin-payment-detail-summary">
      <div><span className="admin-payment-muted">Nominal akhir</span>
        <strong>{formatPaymentAmount(payment.amount,payment.currency)}</strong></div>
      <div><span className="admin-payment-muted">Status tercatat</span>
        <PaymentStatusBadge status={payment.status} /></div>
    </div>
    <dl className="admin-payment-detail-facts">
      <div><dt>Sumber</dt><dd>{source.label}<small>{source.note}</small></dd></div>
      <div><dt>Dicatat</dt><dd>{formatPaymentWib(payment.createdAt)}</dd></div>
      {discount > 0 && <>
        <div><dt>Harga awal</dt><dd>{formatPaymentAmount(payment.originalAmount,payment.currency)}</dd></div>
        <div><dt>Potongan</dt><dd>{formatPaymentAmount(discount,payment.currency)}</dd></div>
      </>}
      <div><dt>Voucher</dt><dd>{voucher.detail}</dd></div>
      <div><dt>Frame sesi</dt><dd>{frame.detail}{frame.id && <small><code>{frame.id}</code></small>}</dd></div>
      <div><dt>ID pembayaran</dt><dd><code>{id}</code></dd></div>
      <div><dt>ID sesi</dt><dd>{sessionId ? <>
        <code>{sessionId}</code>
        {onOpenSession && <AdminButton asChild variant="outline" size="sm" className="admin-open-linked-session">
          <a href={sessionDetailHref(sessionId)} data-admin-dialog-focus={focusSessionLink || undefined}
            onClick={event => {
              if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              if (onOpenSession(payment)) { handoffFocus.current = true;event.preventDefault(); }
            }}>Buka sesi terkait <ChevronRight aria-hidden="true" /></a>
        </AdminButton>}
      </> : 'Tidak tersedia'}</dd></div>
    </dl>
    <section className="admin-payment-timeline" aria-busy={timeline.status === 'loading' || undefined}>
      <h3>Riwayat pembayaran</h3>
      {timeline.status === 'loading' && <p role="status">Memuat riwayat…</p>}
      {(timeline.status === 'denied' || timeline.status === 'error') && <AdminNotice
        notice={adminNotice('error',timeline.message,{title:'Riwayat pembayaran belum tersedia'})}
        actionLabel="Muat ulang riwayat" onAction={timeline.status === 'error' ? event => {
          // Return to the permanent close control before retry unmounts the button.
          event.currentTarget.closest('[role="dialog"]')?.querySelector('[data-slot="dialog-close"]')?.focus({preventScroll:true});
          setTimeline({status:'loading'});setAttempt(previous => previous + 1);
        } : undefined} />}
      {timeline.status === 'ready' && (timeline.rows.length ? <ol role="list">
        {timeline.rows.map(row => <li key={row.id}>
          <strong>{row.event}</strong>
          <span>{formatPaymentWib(row.createdAt) === '—' ? 'Waktu tidak tersedia' : formatPaymentWib(row.createdAt)}</span>
          {(row.previous || row.current) && <span>{row.previous && row.previous !== row.current ? row.previous + ' → ' : ''}{row.current || 'Status tidak diketahui'}</span>}
        </li>)}
      </ol> : <p>Belum ada kejadian tercatat untuk pembayaran ini.</p>)}
    </section>
  </AdminDialog>;
}
