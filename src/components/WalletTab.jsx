import { AdminNumberHead, AdminNumberCell } from './AdminRecordNumber.jsx';
import { RecordHeader, RecordPanel, recordStyles as ui } from './AdminRecordLayout.jsx';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/admin-dashboard-table.jsx';
import { useEffect, useState } from 'react';
import { backendRequest, formatCurrency, formatDateTime } from '../utils/backendApi.js';

export default function WalletTab({ adminToken }) {
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setResult({ status: 'loading' });
    backendRequest('/api/admin/wallet', adminToken, { signal, cache: 'no-store', redirect: 'error' }).then(data => {
      if (!Array.isArray(data?.withdrawals) || data.withdrawals.some(row => !row ||
          typeof row !== 'object' || Array.isArray(row) || (row.status != null && typeof row.status !== 'string'))) {
        throw new Error('invalid wallet records');
      }
      if (!signal.aborted) setResult({ status: 'ready', rows: data.withdrawals });
    }).catch(error => {
      if (!signal.aborted) setResult(error?.status === 501 ? {status:'unsupported'} :
        {status:'error',message:adminErrorText(error,'Catatan dompet tidak dapat dimuat.')});
    });
    return () => controller.abort();
  }, [adminToken, refresh]);

  return (
    <section aria-labelledby="admin-wallet-title" className={ui.page} aria-busy={result.status === 'loading' || undefined}>
      <RecordHeader id="admin-wallet-title" title="Dompet">Catatan ini bukan saldo bank atau bukti pencairan. Penarikan dana tidak tersedia dari halaman ini.</RecordHeader>
      <RecordPanel id="admin-withdrawals-title" title="Catatan penarikan">
        {result.status === 'loading' && <p role="status" className={`mt-2 ${ui.caption}`}>Memuat catatan dompet…</p>}
        {result.status === 'unsupported' && <p role="status" className={`mt-2 ${ui.caption}`}>Backend booth ini tidak mendukung catatan dompet.</p>}
        {result.status === 'error' && (
          <AdminNotice notice={adminNotice('error', result.message, {title:'Catatan dompet belum tersedia'})}
            onAction={() => setRefresh(n => n + 1)} actionLabel="Muat ulang" />
        )}
        {result.status === 'ready' && (result.rows.length === 0 ? (
          <p className={`mt-2 ${ui.caption}`}>Belum ada catatan penarikan.</p>
        ) : (
          <Table className={`min-w-[360px] border-b tabular-nums ${ui.line}`}
            container={{className:`mt-3 ${ui.tableRegion}`, tabIndex:0, role:'region', 'aria-label':'Catatan pengajuan penarikan'}}>
            <TableHeader className={ui.tableHead}>
              <TableRow>
                <AdminNumberHead />
                <TableHead scope="col">Tanggal</TableHead>
                <TableHead scope="col" className="text-right">Nominal tercatat</TableHead>
                <TableHead scope="col">Status tercatat</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.map((row, index) => (
                <TableRow key={row.id || index} className={ui.line}>
                  <AdminNumberCell index={index} />
                  <TableCell as="th" scope="row" className="text-left font-normal">{formatDateTime(row.createdAt)}</TableCell>
                  <TableCell className="text-right">{Number.isFinite(row.amount) ? formatCurrency(row.amount) : '—'}</TableCell>
                  <TableCell className="whitespace-normal [overflow-wrap:anywhere]">{row.status || 'Tidak tersedia'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ))}
      </RecordPanel>
    </section>
  );
}
