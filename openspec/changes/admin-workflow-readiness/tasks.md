# Tasks

## 1. Betulkan — P0: jangan menyesatkan operator

- [x] 1.1 Hilangkan data profil contoh dari akun kosong. Hubungkan kolom yang memang didukung ke penyimpanan terverifikasi, atau tampilkan baca-saja dan hilangkan Simpan palsu jika kontraknya belum ada. Uji gagal, klik ganda, dan buka kembali dari sesi baru sintetis.
- [x] 1.2 Hapus/nonaktifkan dengan keterangan kontrol tanpa alur (Newest Bingkai/Bingkai GIF, Upload Tabel Voucher dan kontrol lama lainnya); jangan menjanjikan dukungan impor, payout atau ubah kunci.
- [x] 1.3 Pastikan navigasi, fokus, menu aktif dan Keluar bisa dicapai pada layar sempit dengan keyboard/touch. Cocokkan akses tombol/URL Owner dan Staf dengan izin server.
- [x] 1.4 Bedakan live/terdeteksi/belum diuji/tidak siap, data gagal dimuat vs angka nol, pembayaran simulasi vs produksi, dan alamat Wi-Fi vs berhasil dipindai dari HP.

**Bukti P0:** frontend Admin lokal diperbarui tanpa restart. Profil baca-saja karena backend belum punya kontrak penyimpanan profil atau status 2FA akun sendiri; aturan verifikasi login tidak berubah. Simulasi, status yang belum diuji, dan kegagalan baca tidak dianggap pendapatan atau bukti kesiapan. Tes sintetis: 165/165 lulus, serta Chrome terisolasi menguji Owner/Staf dan navigasi/keluar pada 320/390/500 px. Tidak ada login nyata, uji kamera/cetak/HP, payout, atau perubahan jaringan. Bukti tahap berikutnya dicatat di bawah. Gerbang rilis menyeluruh tetap terpisah.

## 2. Perbarui — P1: jalur kerja sebelum booth dibuka

- [x] 2.1 Rangkum di Operasional; taruh pemeriksaan yang dapat dijalankan operator pada Perangkat. Rapikan Setelan booth (kamera/timer identitas dulu, jaringan lanjutan terpisah); pertahankan satu simpan tanpa efek pada proyek lain.
- [x] 2.2 Pisahkan Edit Proyek dan Aktifkan untuk sesi baru. Tampilkan proyek aktif, minta konfirmasi, dan buktikan proyek benar dipakai pada pelanggan berikutnya tanpa mengganggu sesi aktif/dibayar.
- [x] 2.3 Tambahkan kemampuan kelola nama, urutan dan aktivasi Bingkai Foto untuk Owner. Uji urutan tersimpan di pelanggan serta kompatibilitas 1200×1800, template lama dan 6/8/10 kotak.
- [x] 2.4 Rapikan Filter sebagai pilihan yang benar-benar dapat dirender; identifikasi peran aset Bingkai GIF tanpa mengubah GIF/LIVE booth. Jaga flow voucher manual dengan validasi dan jangan menerima impor diam-diam.
- [ ] 2.5 Hubungkan detail Pembayaran, Riwayat, Analitik, dan Laporan sesuai transaksi/sumber yang sama. Tampilkan mode dan jangkauan data; gunakan penyaringan yang sudah tersedia, jangan mengarang atribusi proyek atau angka produksi.

**Bukti 2.1:** frontend Admin lokal diperbarui secara statis, tanpa restart atau perubahan pengaturan. Operasional memakai ringkasan dan pintasan; Perangkat hanya membuka daftar kamera setelah tindakan operator dan membedakan panduan uji printer/HP dari hasil uji nyata. Setelan booth memakai urutan identitas, kamera dan timer, lalu Jaringan lanjutan yang tertutup secara default, dengan satu simpan terverifikasi untuk lingkup global atau proyek. 169 tes offline lulus; Chrome sintetis menguji Owner/Staf, tampilan 320/500 px, pengungkapan lanjutan, dan satu simpan setelah server mengakui. Tidak ada uji perangkat/HP, perpindahan proyek, atau transaksi nyata.

**Bukti 2.2:** frontend dan backend dipasang bersama pada booth lokal setelah Owner menyatakan sesi kosong. Proyek aktif belum ditetapkan; operator harus memilih dan mengonfirmasi sendiri dari Admin. Validasi offline: 182 tes frontend, suite Go dan tes kompetisi revisi dengan `-race` lulus. Chrome terisolasi membuktikan pemilihan lintas-tab, penolakan akses Staf, kewajiban konfirmasi, pemuatan proyek yang baru hanya untuk sesi berikutnya, dan penyimpanan PIN browser yang terpisah. Uji rilis membaca konfigurasi awal dan memeriksa byte aset serta penolakan anonim. Tidak ada proyek operasional yang diaktifkan, tidak ada transaksi atau kamera nyata, dan alamat galeri lama tetap tidak tersedia pada Wi-Fi saat ini; tidak ada bind pengganti.

**Bukti 2.3:** Owner dapat mengubah nama/status dan menyimpan urutan lengkap Bingkai Foto setelah server mengakui. Staf tetap baca-saja. Katalog bersifat global; hanya bingkai aktif muncul untuk pelanggan, dan sesi dikunci pada daftar terurut saat Mulai Foto sebelum pembayaran, dengan atau tanpa proyek aktif. Urutan basi mendapat 409; nama/status tidak mengubah artwork, dimensi lama maupun slot. Validasi: 210 tes frontend, suite Go dan uji -race terarah, upgrade PostgreSQL 16 pada soket uji terisolasi, uji binary dengan JSON sintetis melintasi restart, serta Chrome independen termasuk alur 6/8/10→3/4/5. Rilis lokal dilakukan setelah konfirmasi Owner bahwa sesi kosong; ketujuh bingkai aktif, urutan, berkas JSON dan status proyek tetap sama. Tidak ada edit bingkai, perangkat, pembayaran atau perubahan jaringan nyata; QR Wi-Fi tetap belum tersedia.

**Bukti 2.4:** Filter Admin menampilkan lima pilihan yang dipakai editor pelanggan (Original, Hitam putih, Hangat, Vintage, Dingin). Contoh ilustrasi lokal memakai matriks raster hasil cetak pada area foto saja. Filter kustom lama yang dilaporkan server dapat dilihat terpisah, tanpa CSS bebas atau publikasi ke booth. Bingkai GIF lama dilabeli sebagai koleksi terpisah dari GIF tiga foto dan LIVE berbingkai; aksi koleksi lama memakai ID tersimpan utuh. Form voucher manual memvalidasi nominal/persen, kuota bilangan bulat dan periode WIB, menolak salah input sebelum kirim, serta menunggu konfirmasi yang cocok. Tidak ada impor berkas. **Verifikasi:** 231 tes frontend offline, uji kontrak Go voucher terisolasi dan Chrome sintetis pada build rilis (Owner/Staf, 320/1440, piksel pratinjau/hasil, alur voucher dan koleksi). Berkas statis yang disajikan booth telah dicocokkan, aset lama dan worker GIF dipertahankan untuk tab aktif, dengan salinan HTML untuk rollback. Tanpa restart, perubahan data asli, pembayaran, kamera, koneksi jaringan baru atau cetak nyata.

## 3. Tambahkan — P1/P2: bantuan dari detail sesi

- [ ] 3.1 Tambahkan navigasi Sesi Bermasalah dengan status/alasan dan tindakan yang cocok. Hubungkan Recovery jika draft lokal sah, Storage untuk pemilik, dan log pengiriman sesuai dukungan. Kenakan batas izin, tanggal dan relevansi data.
- [ ] 3.2 Rancang dan uji baca ulang QR yang sudah diterbitkan hanya dari detail sesi yang masih aktif/valid dengan otorisasi yang tepat. Uji Owner/Staf yang diizinkan dan ditolak, tanpa link baru, log capability atau perluasan jaringan.
- [ ] 3.3 Bedakan cetak ulang yang sengaja diminta dari fakta bahwa kertas tercetak. Untuk Storage, tampilkan cakupan pembersihan/konfirmasi agar sesi aktif aman. Jangan mengirim pesan, melakukan retry pembayaran, atau melakukan aksi perangkat dari daftar sesi.

## 4. Gerbang penerimaan dan rilis

- [ ] 4.1 Uji peran lewat UI dan API, keyboard/touch di 320/390/500/768/1440 px, termasuk menu/keluar dapat dicapai, perubahan lebar tabel dan fokus hidup.
- [ ] 4.2 Uji dengan fixture kegagalan 4xx/5xx, respons cacat, offline, duplikat klik/response terlambat, izin kurang, dan versi lama yang masih aktif. Uji paket pelanggan yang sudah ada: 6→3, 8→4, 10→5, filter, hasil, tanpa shutter/printer/pembayaran/unggah nyata.
- [ ] 4.3 Pastikan laporan dan ekspor tidak memuat token, capability QR/tanda tangan atau kontak yang tidak diperlukan; validasi listener tamu tidak membuka Admin/kamera/tulis/file lintas sesi. Uji scope re-open yang aman dan keadaan Wi-Fi gagal secara sintetis.
- [ ] 4.4 Catat bukti, keterbatasan uji perangkat/HP, dan rencana rollback. Rilis hanya setelah persetujuan dan verifikasi build, tanpa reload tab kerja; bila ada backend/restart, koordinasikan jendela idle dan jaga listener, data serta alur pelanggan.
