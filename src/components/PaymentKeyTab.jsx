import { RecordHeader, RecordLine, RecordPanel, recordStyles as ui } from './AdminRecordLayout.jsx';

export default function PaymentKeyTab() {
  return (
    <section aria-labelledby="admin-gateway-title" className={ui.page}>
      <RecordHeader id="admin-gateway-title" title="API Payment">Gateway tidak bisa diubah dari dashboard.</RecordHeader>
      <RecordPanel id="admin-gateway-settings-title" title="Konfigurasi gateway">
        <dl className="mt-1">
          <RecordLine label="Pengelola">Kunci dan konfigurasi gateway dikelola oleh pengelola server, bukan dari Admin booth.</RecordLine>
          <RecordLine label="Verifikasi">Koneksi produksi dan pencairan tidak diverifikasi di halaman ini.</RecordLine>
        </dl>
      </RecordPanel>
    </section>
  );
}
