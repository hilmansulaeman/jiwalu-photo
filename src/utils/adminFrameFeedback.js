export const frameSuccess = message => ({ tone: 'success', message });
export const frameFailure = (message, reload = false) => ({ tone: 'error', message, reload });

const unconfirmed = {
  create: 'Simpanan belum terkonfirmasi. Coba simpan lagi untuk memeriksa.',
  rename: 'Nama belum terkonfirmasi. Nama terakhir tetap ditampilkan. Coba simpan lagi.',
  toggle: 'Status belum terkonfirmasi. Status terakhir tetap ditampilkan. Coba lagi.',
  delete: 'Penghapusan belum terkonfirmasi. Daftar terakhir tetap ditampilkan.',
  order: 'Urutan baru belum terkonfirmasi. Daftar terakhir tetap ditampilkan. Coba lagi.',
};

// Only allowlisted local copy is shown. HTTP response bodies and platform
// error strings are not shown as operator-facing mutation notices.
export function frameMutationFailure(action, cause) {
  const { status, frameReason, needsReload } = cause ?? {};
  if (status === 401) return frameFailure('Akses belum terverifikasi. Masuk kembali sebagai Owner lalu coba lagi.');
  if (status === 403) return frameFailure('Akses ditolak. Hanya Owner yang dapat mengubah bingkai foto.');
  if (action === 'order' && status === 409) return frameFailure('Daftar bingkai telah berubah. Muat urutan terbaru, lalu atur ulang.', true);
  if (action === 'order' && needsReload) return frameFailure('Simpanan belum terkonfirmasi. Muat urutan terbaru untuk memeriksa hasilnya.', true);
  if (frameReason === 'saved-different') return frameFailure('Bingkai sudah tersimpan dengan data lain. Tutup dialog lalu periksa daftar bingkai.', true);
  if (frameReason === 'upload') return frameFailure('File bingkai belum terunggah. Coba unggah lagi.');
  if (frameReason === 'blank') return frameFailure('Gambar untuk bingkai kosong belum bisa disiapkan. Coba lagi.');
  if (status === 404 && ['rename','toggle','delete'].includes(action)) {
    return frameFailure('Bingkai tidak ditemukan. Tutup dialog dan muat ulang katalog untuk memeriksa.', true);
  }
  if (status === 409) return frameFailure('Bingkai berubah di tempat lain. Tutup dialog dan muat ulang katalog sebelum mencoba lagi.', true);
  if (status === 400 && action === 'create') return frameFailure('Bingkai ditolak. Periksa nama atau file, lalu coba lagi.');
  if (status === 400 && action === 'rename') return frameFailure('Nama ditolak. Periksa nama bingkai, lalu coba lagi.');
  return frameFailure(unconfirmed[action], action === 'delete' || Boolean(needsReload));
}
