import { RecordHeader, RecordLine, RecordPanel, recordStyles as ui } from './AdminRecordLayout.jsx';

export default function ProfileTab({ adminUser }) {
  const twoFactor = adminUser?.twoFactorEnabled;
  return (
    <section aria-labelledby="admin-profile-title" className={ui.page}>
      <RecordHeader id="admin-profile-title" title="Profil akun">Identitas dari sesi Admin terverifikasi. Profil ini hanya bisa dilihat.</RecordHeader>
      <RecordPanel id="admin-profile-account-title" title="Identitas akun">
        <dl className="mt-1">
          <RecordLine label="Email akun"><span className="break-all">{adminUser?.email || 'Tidak tersedia'}</span></RecordLine>
          <RecordLine label="Peran akun">{adminUser?.role === 'owner' ? 'Owner' : adminUser?.role === 'staff' ? 'Staf' : 'Tidak tersedia'}</RecordLine>
        </dl>
        <p className={`mt-4 ${ui.hint}`}>Nama, perusahaan, dan nomor telepon belum bisa diubah di Admin.</p>
      </RecordPanel>
      <RecordPanel id="admin-profile-security-title" title="Keamanan akun">
        <dl className="mt-1">
          <RecordLine label="Autentikasi dua faktor">{typeof twoFactor === 'boolean' ? (twoFactor ? 'Aktif' : 'Nonaktif') : 'Status tidak tersedia dari server ini.'}</RecordLine>
        </dl>
        <p className={`mt-2 ${ui.hint}`}>2FA tidak bisa diubah dari halaman ini.</p>
      </RecordPanel>
    </section>
  );
}
