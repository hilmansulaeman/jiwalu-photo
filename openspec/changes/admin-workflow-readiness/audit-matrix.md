# Matriks audit Admin Jiwalu

Basis: Admin v3 aktif lokal. Seluruh **18 menu Owner** dibuka dengan fixture di Chromium terisolasi; sampel juga dilihat pada lebar 390 px, dan pemeriksaan tambahan pada 500 px menunjukkan menu/Keluar sulit dijangkau. Aksi berisiko tidak dijalankan. Status tabel merujuk pada alur, bukan klaim lulus ujung-ke-ujung dengan data/perangkat nyata. P0 = kebenaran dan akses dasar; P1 = alur kerja utama; P2 = kemudahan tambahan/kebutuhan produksi. Nomor merujuk ke [Tasks](tasks.md).

| Menu Owner | Yang ada dan apa yang kurang | Usulan / tugas |
|---|---|---|
| Operasional | Pintasan, demo dan status dasar tersedia. | **Perbarui:** proyek aktif dan hasil periksa singkat; bedakan alamat dilaporkan dan berhasil diuji. *(P1 · 1.4, 2.1)* |
| Perangkat | Mengulang banyak bagian Operasional; daftar kamera bukan bukti siap foto. Tidak ada langkah tes printer yang terlihat. | **Perbarui:** halaman detail cek kamera, printer, dan QR; uji manual yang eksplisit. *(P1 · 1.4, 2.1)* |
| Sesi & Galeri | Cari ID/kode, status, masa aktif, detail dan Lihat lokal. Tidak ada cara menampilkan lagi QR yang sudah terbit. | **Tambahkan:** Sesi Bermasalah, arahan pulih/lihat QR yang valid sesuai peran. *(P1 · 3.1–3.3)* |
| Setelan booth | Profil booth, kamera, timer dan simpan tersedia. Setelan jaringan/label lama bercampur dengan yang rutin. | **Perbarui:** kelompokkan dasar/lanjutan, bedakan global/proyek, pertahankan simpan yang jujur. *(P1 · 2.1)* |
| Proyek | Kartu dan tombol Edit sama-sama membuka pengaturan; lanjut ke booth tidak memilih proyek. | **Betulkan/Perbarui:** pisahkan edit dan aktivasi, tunjukkan proyek aktif, berlaku untuk sesi baru. *(P1 · 2.2)* |
| Bingkai | Smart Frame dan aktif/nonaktif tersedia. Kartu tersimpan hanya bisa aktif/nonaktif/hapus; Newest tidak bekerja. Di fixture Staf, kontrol Buat Baru, Nonaktifkan dan Hapus masih terlihat meski aksi tulis tanpa izin bukan alur yang sah. | **Betulkan/Perbarui:** nama, urutan tersimpan, status, ukuran dan jumlah jepretan; jagalah template lama. *(P0/P1 · 1.2, 1.3, 2.3)* |
| Filter | Daftar dan Tambah dengan CSS; siklus edit dan status belum jelas. Pratinjau Admin bergantung gambar eksternal. | **Perbarui:** filter tervalidasi dengan pratinjau yang sama dengan hasil; tidak perlu koneksi eksternal. *(P1 · 2.4)* |
| Bingkai GIF | Aset terpisah; Newest tidak bekerja, perannya pada booth tidak jelas. | **Betulkan:** pisahkan koleksi lama dari LIVE/GIF sesi sungguhan; arsipkan akses jika belum dibutuhkan tanpa menghapusnya. *(P0/P2 · 1.2, 2.4)* |
| Voucher | Pembuatan fixed/persen, kuota/masa berlaku, edit manual ada. Upload tabel tidak bekerja. | **Betulkan:** sembunyikan/sampaikan belum didukung; pertahankan alur manual dan validasinya. *(P0/P1 · 1.2, 2.4)* |
| Analitik | Filter WIB/ID dan pemisahan simulasi sudah ada; data proyek dan bukti cetak belum tersedia. | **Perbarui:** jangan mengarang atribusi proyek atau jumlah cetak; konsisten sumber/status. *(P1 · 1.4, 2.5)* |
| Riwayat transaksi | Kronologi pembayaran, filter status dan opsi ekspor. | **Perbarui:** tautkan rekaman ke Pembayaran dan Sesi terkait; bedakan kronologi dan saldo. *(P1 · 2.5)* |
| Pembayaran | Rekaman, status, cari/filter dan opsi ekspor. Belum merupakan bukti dana cair. | **Perbarui:** rangkum status yang bisa diverifikasi; tandai data uji atau belum direkonsiliasi. *(P1 · 2.5)* |
| Laporan | Pilihan unduhan per sumber dan bundle; cakupan periode/proyek belum jelas. | **Perbarui:** cakupan nyata, tanggal/filter, label unduhan, dan kolom minim data. *(P2 · 2.5, 4.3)* |
| Dompet | Bergantung penyimpanan/backend; UI pada respons tidak didukung menawarkan muat ulang. | **Betulkan:** tampilkan tersedia/tidak berdasarkan kapabilitas; jangan menawarkan pencairan jika belum didukung. *(P0/P2 · 1.2, 1.4)* |
| API Payment | Konfigurasi autentikasi gateway dikelola di deployment, bukan Admin kiosk. | **Betulkan:** jadikan status baca-saja; jangan tampilkan/simpan kunci dari UI ini. *(P0/P2 · 1.2, 1.4)* |
| Profil | Simpan memberi pesan sukses tanpa menyimpan; akun kosong mendapat isian contoh. 2FA punya tindakan terpisah. | **Betulkan sekarang:** hilangkan sukses palsu/isian contoh; simpan terverifikasi atau baca-saja. *(P0 · 1.1)* |
| Tim | Pengelolaan akun dan peran Owner/Staf terlihat. | **Perbarui:** jelaskan batas akses; aksi khusus Owner tidak tampil untuk Staf atau lolos via URL. *(P0 · 1.3)* |
| Audit | Filter dan detail tersedia; tabel di HP butuh perbaikan. | **Perbarui:** tampilan sempit yang bisa dibaca, ekspor sesuai filter dengan data sensitif diminimalkan. *(P0/P2 · 1.3, 4.3)* |

**Rute sekunder:** Recovery sudah ada (riwayat/draft lokal, jangan gandakan ke menu utama); Storage sudah ada (pembersihan perlu pratinjau dampak dan konfirmasi); Delivery Messages sudah ada (log baca-saja, tunjukkan hanya jika relevan); bookmark Statistik lama sudah menuju Analitik. Tidak ada fitur kirim ulang, refund, atau galeri baru yang otomatis ditambahkan.

**Batas bukti:** tidak login memakai akun nyata, tidak menjalankan pembayaran, shutter, printer, impor, ekspor, pembersihan, pengiriman, atau memindai QR dengan HP pelanggan. Status demo/produksi dan dukungan payout mengikuti kontrak, bukan asumsi audit. Tidak ada perubahan kode, pengaturan, jaringan, atau aplikasi aktif oleh spesifikasi ini.
