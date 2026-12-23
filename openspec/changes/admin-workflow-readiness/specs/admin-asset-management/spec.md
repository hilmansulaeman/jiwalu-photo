# Admin Asset Management

## Purpose

Menentukan cara mengelola bingkai, filter, aset GIF, dan voucher agar tampilan Admin mencerminkan aset yang memang dapat dipakai pelanggan.

## ADDED Requirements

### Requirement: Bingkai aktif dan tersimpan menjadi katalog resmi

Admin SHALL mengizinkan pengguna yang berhak mengubah nama, urutan dan status aktif bingkai tersimpan dengan pengakuan server. Katalog pelanggan SHALL memakai daftar aktif tersimpan dan menjaga pilihan sesi yang sedang berjalan.

#### Scenario: Owner menyimpan urutan dan menonaktifkan satu bingkai

- **WHEN** nama/status/urutan berhasil disimpan Owner
- **THEN** katalog sesi berikutnya menggunakan urutan dan status baru; sesi yang sedang berlangsung tidak dipaksa memuat ulang. Pada hasil gagal, tampilkan pesan dan pertahankan data terakhir yang dikonfirmasi.

#### Scenario: Staf membuka katalog

- **WHEN** Staf yang hanya berhak melihat bingkai membuka Admin
- **THEN** dia dapat membaca daftar dan preview tanpa tombol tulis, hapus, atau aktivasi yang tidak diizinkan oleh server.

### Requirement: Ukuran dan tata letak tidak berubah diam-diam

Admin SHALL menerima unggahan atau penggantian Frame Photo hanya dengan ukuran aktual 1200×1800 piksel dan skema slot yang valid, tanpa me-resize untuk mengakali validasi. Bingkai lama tetap bisa dibaca tanpa migrasi otomatis.

#### Scenario: Ukuran baru salah

- **WHEN** Owner memilih sumber 1800×1200 atau ukuran lain yang tidak sesuai
- **THEN** tolak sebelum simpan dan jelaskan ukuran yang terbaca serta ukuran 1200×1800 yang diharapkan. Jangan me-resize sumber.

#### Scenario: Bingkai sah memiliki slot berulang

- **WHEN** Owner menyimpan bingkai sesuai persyaratan dengan layout 6, 8, atau 10 kotak
- **THEN** geometri dan rotasi disimpan tanpa perubahan diam-diam; pemetaan pelanggan tetap menghasilkan masing-masing 3, 4, dan 5 jepretan.

### Requirement: Filter memiliki hasil yang dapat diperkirakan

Admin SHALL memperlihatkan efek yang dapat dirender oleh mesin hasil pelanggan, menjaga Original, dan mencegah presentasi pengaturan filter yang tidak didukung. Efek dibatasi pada foto, bukan artwork bingkai.

#### Scenario: Filter dilihat di Admin tanpa koneksi eksternal

- **WHEN** operator memilih filter yang didukung atau memasukkan pengaturan efek yang belum bisa dirender
- **THEN** pratinjau yang tersedia memakai contoh lokal dan pemetaan efek yang sama dengan hasil, sedangkan input tidak didukung ditolak atau ditandai tidak tersedia sebelum aktif.

### Requirement: Aset GIF lama berbeda dari hasil sesi

Admin SHALL memisahkan pengelolaan aset GIF lama dari GIF tiga foto dan LIVE berbingkai yang dihasilkan booth. Fitur yang belum terhubung SHALL tidak mengaku mengubah hasil pelanggan.

#### Scenario: Aset GIF lama tidak aktif untuk booth

- **WHEN** operator melihat atau mengubah koleksi lama
- **THEN** label menjelaskan keterbatasannya; tidak membuka mode GIF manual, tidak mengganti sumber LIVE, dan tidak menghapus aset lama otomatis. Tombol urut kosong tidak ditawarkan.

#### Scenario: Owner melihat daftar koleksi per kiosk

- **WHEN** Owner membuka Daftar Frame GIF dan mencari nama kiosk
- **THEN** daftar hanya mewakili instalasi terkait; Lihat membuka pratinjau dalam dialog, dan Ubah membuka dialog PNG transparan. Tidak ada halaman Kelola koleksi terpisah. Bookmark halaman lama kembali ke daftar tanpa membuka dialog atau mengubah aset. Tanggal memakai updatedAt terakhir yang sah di antara aset yang masih ada, dalam WIB. Koleksi kosong, tanggal belum tercatat dan kegagalan permintaan dipisahkan; tidak ada waktu atau tautan publik buatan.

#### Scenario: Owner mengganti gambar pada satu frame

- **WHEN** Owner membuka Ubah, memilih aset secara eksplisit bila koleksi berisi beberapa aset, lalu memilih file transparan atau template PNG kosong
- **THEN** tampilkan pratinjau lokal dan dimensi aktual sebelum ada pengiriman. Batal tidak menyimpan. Perbarui hanya mengubah gambar pada ID dan versi terpilih; tidak mengubah nama, status, kotak, atau aset lain. Jika koleksi kosong, pembuatan pertama harus dikonfirmasi saat masih kosong.

#### Scenario: Pemilik mengubah ukuran desain yang ada

- **WHEN** Owner memilih desain PNG transparan yang sudah tersimpan atau draft unggahan PNG, memilih ukuran 1080×1350 atau ukuran yang tersedia, lalu meminta pratinjau
- **THEN** gunakan piksel desain itu sendiri, utuh dan proporsional di tengah kanvas PNG yang persis sebesar target. Area tambahan tetap transparan. Pilihan ukuran lain kembali memakai desain awal, bukan hasil skala sebelumnya. Batal atau Urungkan tidak mengubah aset. Perbarui hanya mengirim pratinjau untuk target yang sama dengan ID dan versi yang dipilih. Template kosong bukan sumber ubah ukuran. GIF, LIVE, dan cetak pelanggan tidak berubah.

#### Scenario: File atau versi ditolak

- **WHEN** PNG melebihi 3 MiB, bukan PNG statis yang benar-benar memiliki transparansi, terlalu besar untuk didekode, atau versi pilihan tidak cocok
- **THEN** tolak tanpa membuat aset unggahan yatim atau menyentuh data sesi. Pengakuan simpan harus merujuk ke perubahan yang persis diminta; jika tidak, pertahankan draf dan tampilkan kegagalan.

### Requirement: Voucher manual jujur mengenai dukungan

Admin SHALL memberikan langkah pembuatan/edit voucher manual yang jelas dengan pemeriksaan tipe nominal/persen, kuota dan periode. Impor massal SHALL tidak ditawarkan sebagai berfungsi jika belum tersedia.

#### Scenario: Operator mengelola voucher tanpa fitur impor

- **WHEN** nilai voucher tidak valid atau operator mencari kontrol impor yang belum didukung
- **THEN** formulir menampilkan alasan dan tidak menyimpan nilai salah; pilihan impor tidak berpura-pura menerima berkas. Validasi masa/kuota tetap menjadi keputusan server.
