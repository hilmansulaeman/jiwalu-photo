# Admin Business and Access

## Purpose

Mendefinisikan perilaku profil, peran, audit dan layar bisnis yang jujur agar Admin tidak mengaku menyimpan atau menerima pendapatan tanpa bukti.

## ADDED Requirements

### Requirement: Simpan Profil berdasarkan penyimpanan yang nyata

Admin SHALL menampilkan hanya kolom profil yang didukung dan tidak mengisi akun yang kosong dengan identitas contoh. Pesan berhasil SHALL bergantung pada penyimpanan yang dapat dibaca kembali; kolom tanpa kontrak simpan harus baca-saja.

#### Scenario: Perubahan profil berhasil atau ditolak

- **WHEN** pengguna yang benar mengubah kolom yang diizinkan, lalu menyimpan
- **THEN** keberhasilan terverifikasi saat membuka profil kembali; penolakan atau koneksi gagal menampilkan pesan benar dan tidak mengaku sukses, serta tidak mengubah peran atau 2FA.

### Requirement: Izin Tim dan Audit mengikuti server

Admin SHALL menjelaskan batas Owner/Staf dan menjaga izin server untuk tindakan sensitif, termasuk perubahan akses, data pelanggan dan unduhan audit. Kontak tak perlu dan rahasia tidak masuk rekap.

#### Scenario: Staf mencoba tindakan Owner dari bookmark

- **WHEN** sesi Staf mencoba membuka tindakan khusus Owner atau memanipulasi antarmuka
- **THEN** aplikasi memblokir tindakan sesuai izin server dan memberi arahan ke bagian yang tersedia. Audit yang sah mencatat tindakan tanpa token/kunci/link bertanda tangan.

### Requirement: Pembayaran, riwayat dan hasil terukur dibedakan

Admin SHALL menjelaskan beda rekaman pembayaran, kronologi kejadian, dan laporan. Simulasi, gratis, pending, gagal dan nominal belum direkonsiliasi SHALL tidak menjadi angka pendapatan produksi terverifikasi. Tanggal filter mengikuti WIB.

#### Scenario: Campuran data produksi dan percobaan tampil

- **WHEN** ada pembayaran demo, pending, gagal, duplikat kejadian, dan transaksi yang benar-benar terverifikasi
- **THEN** tampilkan kategori terpisah; jangan menghitung ganda, menganggap file sebagai cetakan, atau mengatribusikan proyek yang tidak direkam.

#### Scenario: Rentang valid tanpa pembayaran berhasil

- **WHEN** catatan pembayaran berhasil dimuat lengkap, tetapi tidak ada pembayaran berhasil untuk kombinasi filter WIB dan sumber yang dipilih
- **THEN** grafik memperlihatkan garis Rp0 dan label tanggal yang sesuai, bukan nilai contoh; pilihan Gateway dan Simulasi tetap terpisah.

#### Scenario: Sumber gagal atau tidak mendukung suatu dimensi

- **WHEN** server, pengiriman, atau rekonsiliasi belum memberikan data yang sah
- **THEN** tampilkan tidak tersedia/belum diverifikasi, bukan angka nol palsu; ekspor mempertahankan filter yang diterapkan, sumber data dan lingkup izin.

### Requirement: Dompet dan API Payment tidak menawarkan dukungan palsu

Admin SHALL menyatakan kapabilitas dompet dan status konfigurasi gateway berdasarkan sumber resmi. Tanpa dukungan, UI SHALL baca-saja dan tidak menawarkan pencairan atau input kunci.

#### Scenario: Backend tidak mendukung dompet atau Admin tidak mengelola gateway

- **WHEN** backend memberi status tidak didukung atau gateway dikelola di deployment
- **THEN** jelaskan status dan arahkan ke pengelola yang sah tanpa menawarkan formulir payout atau rahasia dan tanpa mencoba transaksi layanan nyata.
