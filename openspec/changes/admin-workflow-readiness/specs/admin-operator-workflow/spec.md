# Admin Operator Workflow

## Purpose

Mendefinisikan jalur kerja operator dari Admin sampai booth siap melayani, dengan konfigurasi yang benar, perangkat yang diberi status jujur, dan navigasi yang bisa dijangkau.

## ADDED Requirements

### Requirement: Ringkasan dan periksa perangkat terpisah

Admin SHALL menampilkan Operasional sebagai ringkasan dan Perangkat sebagai halaman pemeriksaan detail. Status kamera, printer, QR Wi-Fi, dan backend SHALL membedakan pengamatan dan hasil uji.

#### Scenario: Daftar telah terbaca, perangkat belum diuji

- **WHEN** kamera yang dipilih muncul di inventaris, tetapi belum ada pemeriksaan gambar dari operator
- **THEN** tunjukkan jenis penyedia dan status Terdeteksi, bukan lulus foto; jangan membuka kamera, meminta mikrofon, atau memicu shutter saat membuka atau memeriksa daftar.

#### Scenario: Printer dan Wi-Fi belum terbukti

- **WHEN** printer belum diuji atau server hanya melaporkan alamat galeri
- **THEN** statusnya Belum diuji/Cek manual; ketiadaan akses HP tidak boleh ditampilkan sebagai QR siap, dan klik print/dialog saja bukan bukti cetak berhasil.

### Requirement: Setelan tersimpan pada lingkup yang benar

Admin SHALL memisahkan setelan rutin (identitas, kamera, timer) dari setelan lanjutan, menandai setelan global vs proyek, dan hanya melaporkan sukses setelah penyimpanan tujuan terkait mengakui perubahan.

#### Scenario: Permintaan menyimpan tidak terkonfirmasi

- **WHEN** operator mengklik simpan dua kali, atau server menolak, timeout, atau gagal mengakui perubahan
- **THEN** satu percobaan aktif diizinkan; tampilkan kegagalan/ketidakpastian, tahan draft, dan jangan menimpa cache aktif atau proyek lain tanpa konfirmasi yang sah.

### Requirement: Proyek aktif untuk sesi baru

Admin SHALL memisahkan Edit dari Aktifkan, menampilkan proyek yang sedang aktif, dan menerapkan perubahan yang dikonfirmasi hanya ke sesi baru booth terkait.

#### Scenario: Operator mengaktifkan proyek sambil ada sesi yang sudah dimulai

- **WHEN** operator berwenang mengonfirmasi proyek B saat proyek A aktif dan satu sesi sudah mulai atau dibayar
- **THEN** setelah pengakuan yang sah booth menunjukkan B untuk sesi baru; sesi lama tetap pada A beserta pembayaran, kamera, bingkai dan hasil awalnya.

#### Scenario: Kartu proyek dibuka tanpa konfirmasi

- **WHEN** operator hanya membuka kartu/edit atau keluar sebelum konfirmasi
- **THEN** proyek aktif tidak berubah; kesalahan penyimpanan juga tidak mengganti konteks booth.

### Requirement: Navigasi kecil dan peran terverifikasi

Admin SHALL memberi akses keyboard dan sentuh ke pilihan menu aktif, kembali, dan Keluar, sesuai izin yang telah diverifikasi oleh server.

#### Scenario: Staf membuka menu pada layar sempit

- **WHEN** Staf membuka Admin pada lebar 320, 390, 500, atau 768 piksel atau menavigasi dengan keyboard
- **THEN** indikator aktif, kontrol yang sah dan Keluar dapat dicapai tanpa horizontal scroll pada halaman, dan tanpa terjebak scroll di navigasi atau tabel; tindakan khusus Owner tidak tersedia dari UI, fokus, maupun rute langsung.

### Requirement: Direktori kiosk sesuai instalasi

Admin SHALL menyediakan Daftar Kiosk khusus Owner yang dapat dicari berdasarkan nama, menampilkan nomor baris dan jumlah semua bingkai foto tersimpan pada instalasi yang sama, serta menyediakan tautan ke Setelan booth global.

#### Scenario: Data komersial belum tersedia

- **WHEN** Owner membuka daftar untuk booth lokal tanpa model lisensi, harga per cetak, atau masa berlaku
- **THEN** kolom terkait menampilkan tanda pisah dengan keterangan, bukan harga paket, kunci aktivasi, atau contoh dari rancangan. Kegagalan memuat jumlah bingkai tidak ditampilkan sebagai nol.

#### Scenario: Operator membuka konfigurasi dari konteks yang berbeda

- **WHEN** Owner memilih Ubah dari direktori, atau mengedit sebuah proyek dari menu Proyek
- **THEN** direktori menuju setelan global dan kembali ke direktori; editor proyek tetap menggunakan lingkup serta tujuan kembali Proyek. Staf tidak mendapat akses baru.

### Requirement: Tema Admin lokal tidak mengubah tampilan pelanggan

Admin SHALL menggunakan tema terang secara bawaan dan menyediakan tombol `Mode gelap` untuk Owner dan Staf. Tema SHALL berlaku untuk seluruh Admin termasuk dialog, kalender, menu, status, dan layar masuk. Preferensi SHALL disimpan hanya di browser yang memilihnya.

#### Scenario: Operator mengganti tema

- **WHEN** operator menyalakan mode gelap, pindah menu atau memuat ulang Admin
- **THEN** Admin mengikuti pilihan browser tanpa perubahan pada tampilan booth, galeri pelanggan, atau foto/frame asli; jika browser menolak penyimpanan, tombol tetap bekerja selama Admin terbuka.
