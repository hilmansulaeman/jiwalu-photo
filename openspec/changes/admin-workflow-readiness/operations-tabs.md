# Operasional: dua tampilan, satu menu

Menu **Operasional** berisi dua tab untuk Owner dan Staf:
- **Ringkasan**: kesiapan kamera yang disetel, status server, ketersediaan bingkai/galeri Wi-Fi, proyek untuk sesi baru, dan pintasan booth.
- **Perangkat**: rincian kamera/koneksi serta panduan uji printer dan QR. Status yang dilaporkan server tidak membuktikan kertas tercetak atau HP sudah memindai.

Alamat utama: `/admin/operations`; tab perangkat: `/admin/operations?tab=perangkat`. Bookmark `/admin/booth_health` dan `/admin/devices` membuka tab Perangkat setelah peran diverifikasi tanpa menambah riwayat. `/admin` tetap Beranda analitik untuk Owner, Ringkasan operasional untuk Staf. Setelan booth tetap khusus Owner.

Hanya isi tab aktif yang dimuat. Berpindah tab, menekan panah pada daftar tab, dan tombol Kembali/Maju browser tidak memilih kamera, menampilkan preview, mencetak, atau membuka galeri tamu. Membaca daftar kamera tetap memerlukan tindakan **Cek daftar kamera**. Perubahan hanya UI, tanpa API atau data baru.
