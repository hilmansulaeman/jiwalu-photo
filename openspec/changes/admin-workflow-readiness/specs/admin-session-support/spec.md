# Admin Session Support

## Purpose

Mendefinisikan cara menemukan dan membantu satu sesi yang bermasalah, dengan batas privasi hasil, akses QR tamu, dan langkah pemulihan yang jelas.

## ADDED Requirements

### Requirement: Sesi Bermasalah berada dalam Sesi dan Galeri

Admin SHALL menyediakan pencarian kode/ID, status dan masa aktif dari sumber sah, serta jalur Sesi Bermasalah yang memilih tindakan berdasarkan bukti, bukan asumsi.

#### Scenario: Sesi dibayar belum selesai atau draft tidak ada

- **WHEN** operator membuka sesi yang belum selesai
- **THEN** jelaskan status dan tindakan yang diizinkan; tampilkan Recovery hanya bila draft lokal milik sesi tersebut tersedia. Jika tidak ada, jangan mengulangi pembayaran, mengambil foto, atau membuat data pengganti otomatis.

### Requirement: QR hasil lama hanya ditampilkan dari detail yang terotorisasi

Admin SHALL hanya menampilkan ulang QR atau link tamu yang sudah diterbitkan untuk sesi yang sama, setelah tindakan eksplisit, izin server, dan masa aktif terverifikasi. Alur ini MUST NOT membuat capability baru, mengunggah ulang hasil, menambah hak akses jaringan, atau memperpanjang masa aktif.

#### Scenario: Operator berwenang membuka QR sesi yang masih berlaku

- **WHEN** satu hasil yang sudah diterbitkan masih aktif dan operator berwenang memilih Tampilkan ulang QR dari detail sesi
- **THEN** tampilkan link/QR yang sama dan jangkauan jaringan yang benar, tanpa mengubah isi galeri (foto berbingkai, LIVE berbingkai yang memang direkam jika tersedia, GIF tiga foto, dan original bernomor); jangan menambahkan token/kode capability ke log, audit, URL Admin, atau ekspor.

#### Scenario: Percobaan galeri lama belum selesai

- **WHEN** penyiapan galeri sebelumnya gagal atau belum mengembalikan konfirmasi
- **THEN** Admin tidak membuat atau mengunggah galeri. Tampilkan arahan ke retry resmi di booth jika sesi sendiri masih dapat dilanjutkan. Retry booth harus tetap memakai identitas operasi/hasil yang sama dalam sesi yang sama, tanpa galeri ganda atau QR sebelum server memberi konfirmasi.

#### Scenario: QR tidak siap, kedaluwarsa, atau sesi tidak berizin

- **WHEN** hasil belum pernah diterbitkan, sudah kedaluwarsa, link tidak cocok dengan sesi/host yang diizinkan, respons tidak dapat diverifikasi, atau akses operator ditolak
- **THEN** tampilkan alasan yang aman dan tidak ada QR HP palsu. Jangan menebak alamat dari ID atau memicu penerbitan baru. Jangan memberi akses tamu ke Admin, kamera, API tulis, daftar sesi atau berkas sesi lain.

### Requirement: Alat operasional muncul dengan konteks dan konfirmasi

Admin SHALL menautkan Recovery, Storage, dan Delivery Logs dari konteks yang relevan. Tindakan yang menghapus, mencetak, atau memaparkan hasil SHALL terpisah dan eksplisit.

#### Scenario: Operator memeriksa penyimpanan atau log dari detail

- **WHEN** operator melihat Storage atau log kirim dari sesi
- **THEN** cakupan jelas, aksi yang tidak tersedia tetap baca-saja, dan data rahasia tidak disertakan. Pembersihan menampilkan dampak dan meminta konfirmasi tanpa menyentuh sesi aktif; membuka dialog cetak ulang tidak dihitung sebagai cetak berhasil.
