# Admin Jiwalu siap dipakai operator

## Why

Admin v3 sudah punya 18 menu Owner dan halaman Operasional. Audit build aktif menunjukkan masih ada alur yang berhenti di tengah: **Simpan Profil** menampilkan sukses tanpa menyimpan, memilih proyek belum benar-benar menentukan proyek booth, dan operator tidak dapat menampilkan ulang QR hasil yang sudah diterbitkan. Sejumlah menu yang terlihat bisa digunakan juga berisi tombol mati atau fitur yang belum didukung. Prioritasnya memperbaiki kepercayaan dan pekerjaan sehari-hari, bukan menambah sidebar.

## What Changes

- **Betulkan — P0:** jangan tampilkan simpan palsu atau tombol yang tidak bekerja; rapikan akses ponsel dan samakan tindakan Owner/Staf dengan izin server; beri status yang jujur saat perangkat, Wi-Fi, data, atau pembayaran tidak terverifikasi.
- **Perbarui — P1:** pisahkan ringkasan Operasional dari pemeriksaan Perangkat; bedakan edit proyek dari mengaktifkan proyek untuk sesi baru; mudahkan pengelolaan Bingkai Foto, dan pisahkan pembayaran utama dari riwayat perubahan serta dari data simulasi.
- **Tambahkan — P1/P2:** panel **Sesi Bermasalah** di Sesi & Galeri untuk langkah pemulihan yang memang tersedia; akses terjaga untuk menampilkan lagi QR yang sudah diterbitkan; tautan kontekstual ke Recovery, Storage, dan log pengiriman jika relevan. Buat Filter, Voucher, dan aset GIF mudah dipahami tanpa membuka lagi mode GIF manual.
- Urutan, rincian, dan batas verifikasi per menu ada di [Matriks audit](audit-matrix.md). Ini usulan pekerjaan; tidak ada fitur yang diimplementasikan, dipasang, atau ditandai selesai oleh dokumen ini.

## Capabilities

### New Capabilities

Belum ada spesifikasi dasar yang tercatat di repo; ini pencatatan formal baru untuk perilaku berikut, bukan klaim bahwa semua menunya baru.

- `admin-operator-workflow`: kesiapan booth, navigasi operator, setelan dan proyek yang dipakai sesi baru.
- `admin-asset-management`: katalog Foto, Filter, integrasi GIF lama, dan pengelolaan voucher.
- `admin-session-support`: status, penanganan sesi, penggunaan kembali QR yang sudah diterbitkan dan alat bantu operator.
- `admin-business-and-access`: profil, keamanan akun, wewenang tim, audit, dan keterbacaan data bisnis.

### Modified Capabilities

Tidak ada spesifikasi dasar di `openspec/specs/` yang perlu diubah oleh perubahan ini.

## Impact

Potensi perubahan setelah proposal disepakati: menu React Admin, kontrak profil/proyek/katalog/sesi, dan data baca laporan. Mulai dengan perubahan UI yang tidak memerlukan server; perubahan kontrak/penyimpanan wajib diuji terpisah dan kompatibel dengan data lama. Alur booth yang sedang berjalan, pembayaran, pemilihan foto, kamera, hasil cetak, maupun isi dan batas galeri tamu tidak berubah karena dokumen ini.

Di luar lingkup: pembukaan akses server ke jaringan baru, pembayaran produksi/rekonsiliasi otomatis, pengelolaan kunci gateway dan payout, pengiriman pesan baru, perubahan firmware perangkat, serta penerbitan ulang atau perpanjangan QR pelanggan.
