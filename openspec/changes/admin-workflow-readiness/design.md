# Design

## Context

Baseline: rilis Admin v3 yang melayani kiosk lokal. Audit membuka 18 menu Owner dan empat rute langsung di Chromium terisolasi dengan data sintetis, sekaligus memeriksa source. Status menu terlihat tidak berarti setiap aksi lulus uji langsung. Contoh yang terbukti: Profil menampilkan sukses tanpa request simpan, Upload Tabel Voucher dan Newest tidak bekerja, dan buka kartu proyek hanya ke pengaturan. Tidak ada akun pelanggan, perangkat fisik, atau transaksi nyata pada audit.

Galeri Wi-Fi menggunakan link tamu berumur terbatas. Alamat yang dilaporkan server tidak menjamin akses dari HP; saat audit sebelumnya, antarmuka Wi-Fi Mac dan alamat galeri yang tersimpan sudah berbeda. Verifikasi aplikasi tidak mengubah konfigurasi itu.

## Goals / Non-Goals

**Goals:**
- Operator memahami booth mana yang aktif, apa yang sudah diuji, dan langkah berikutnya.
- Data simpan, hak akses, dan nominal pembayaran sesuai kenyataan; halaman bisnis lanjutan tidak mengganggu tugas harian.
- Dukungan sesi dari detail yang tepat, tanpa memperluas akses galeri, mengubah sesi aktif, atau menyentuh data di luar kebutuhan operator.

**Non-Goals:**
- Tidak mengubah pengalaman pengambilan foto/edit hasil, penghitungan slot, pembayaran, isi galeri, atau mesin pencetak dalam proyek ini kecuali menjaga kompatibilitas yang sudah ditetapkan.
- Tidak mengaktifkan jaringan baru, mengubah firewall, membuat tunnel, menambah vendor, membuat kunci/pembayaran produksi, membayar, mengirim pesan, mencetak otomatis, atau menguji kamera di latar.
- Tidak menambah sistem peran baru. Otomasi pembayaran, perintah pengiriman, dukungan offline sinkron dua arah, dan pemulihan berkas hilang tanpa sumber yang sah tetap pekerjaan terpisah.

## Decisions

1. **Sumber kebenaran satu per alur.** Setelan dan profil menunggu pengakuan server; cache tidak menjadi bukti sukses. Menyimpan setelan proyek tidak mengaktifkannya. Tindakan eksplisit **Aktifkan untuk sesi baru** menunjukkan proyek sebelumnya dan berikutnya, dan memakai lingkup booth yang sedang diatur. Setelah konfirmasi tersimpan satu kali, layar booth berikutnya mengambil snapshot baru. Sesi yang sudah mulai, dibayar, atau punya hasil tetap memakai konteks awal. Jika penyimpanan lingkup aktif belum didukung secara otoritatif, jangan menyimulasikan sukses hanya dengan mengubah browser.
2. **Dua kedalaman, bukan dua menu kembar.** Operasional menampilkan proyek aktif, demo/produksi yang telah diketahui, status penting, dan pintasan. Perangkat menampilkan langkah cek detail. Daftar kamera berarti terdeteksi, bukan lulus foto. Mode Mac gPhoto dan Windows EDSDK diberi nama tepat; tidak ada fallback kamera tanpa pilihan. Printer hanya lulus dengan bukti hasil fisik yang dikonfirmasi operator; membuka dialog cetak saja bukan bukti. Alamat Wi-Fi yang dilaporkan server berbeda dari keberhasilan scan HP. Pemilik memilih sendiri kapan menjalankan uji manual.
3. **Satu katalog pelanggan.** Admin memakai rekaman Frame Photo tersimpan, status aktif dan urutan dari server. Nama/urutan/preset berubah hanya setelah simpan, berlaku untuk katalog sesi baru. Navigasi filter membedakan list admin dan hasil cetak portabel; pratinjau harus memakai mesin efek yang sama dengan hasil. Fitur lama Filter, GIF dan Voucher tetap terlihat hanya jika perilakunya dapat dijelaskan dan didukung; merapikan tombol mati lebih baik daripada endpoint baru yang belum disepakati.
4. **Tampilkan ulang, bukan terbitkan ulang.** Sesi Bermasalah adalah bagian Sesi & Galeri, bukan tab baru berisi seluruh data. Operator yang memang berwenang dapat meminta kembali link/QR tamu yang sudah diterbitkan untuk satu sesi yang valid. Verifikasi sesi, izin dan masa aktif wajib di server; gagal tertutup bila link tidak tersedia, kedaluwarsa, atau host tamu salah lingkup. Jangan mengirim, mengunggah, menambah akses jaringan, atau memperpanjang masa berlaku. QR, tanda tangan capability, dan token tidak boleh bocor ke daftar, ekspor, audit, log, atau link admin. Tidak ada route file/admin/camera/API baru di listener tamu. Dukungan retest ponsel harus melalui operator dengan Wi-Fi yang diizinkan; bukan klaim dari hasil tes sintetis.
5. **Pemulihan kontekstual.** Bukakan detail berdasarkan kode sesi. Tampilkan alasan yang dapat dibuktikan: belum selesai, draft lokal tersedia, QR tidak dapat dibuka, atau kedaluwarsa. Jika tidak ada mekanisme lanjut yang sah, beri penghalang dan langkah operator yang benar. Jangan mengulang pembayaran, mengambil foto, menulis ke galeri, atau menebak QR dari ID. Storage berfokus pada kapasitas/masa simpan; Recovery menampilkan draft yang tersedia pada booth/browser bersangkutan; log pengiriman hanya jika kanal aktif dan benar-benar tercatat. Sediakan konfirmasi eksplisit dan gambaran dampak sebelum pembersihan atau tindakan tak mudah dibalik.
6. **Laporan yang bisa ditelusuri.** Pembayaran adalah rekaman pembayaran, Riwayat adalah kronologi kejadian terkait, dan Analitik hanya merangkum sumber yang terukur. Data simulasi, gratis, tertunda/gagal, serta nominal gateway yang belum direkonsiliasi tidak menjadi pendapatan nyata. Jumlah file bukan jumlah foto original atau cetak. Tanggal WIB dan masa berlaku berdasarkan server. Jika proyek tidak tercatat per transaksi/sesi, jangan tawarkan filter proyek seolah berfungsi. Penyimpanan/perangkat/konfigurasi yang tidak didukung ditampilkan apa adanya, bukan angka nol atau kontrol siap pakai.
7. **Akses dan privasi mengikuti server.** Owner/Staf ditampilkan sesuai izin aktual; menu disembunyikan tidak menggantikan pemeriksaan server. Jangan kirim token/PII ke log, UI umum, atau laporan yang tidak membutuhkannya. Pertahankan audit tindakan sensitif tanpa muatan rahasia. Privasi galerinya terang: siapa pun yang sudah memegang link tamu yang masih berlaku dapat membuka hasil sesuai batas jaringan yang sudah disetujui.

## Risks / Trade-offs

- Mengaktifkan proyek, mengedit template, atau memperbaiki profil berpotensi butuh perubahan server; tunggu kontrak dan uji dengan data sementara. Jika gagal, perilaku dan katalog lama tetap berlaku. Jangan migrasi data lama di tempat tanpa uji kompatibilitas dan rollback.
- Menu bisnis/asset lama dapat disembunyikan dengan penjelasan jika belum didukung. Link/bookmark lama tetap memberi arah atau informasi; jangan menyebabkan tindakan tersembunyi berjalan otomatis.
- Menampilkan kembali QR memperbesar peluang paparan jika dicampur ke tabel/ekspor; lakukan hanya dari detail yang berizin setelah tindakan jelas, jangan membuat link publik baru.
- Bedakan uji UI dan manual fisik. Pra-rilis: uji Owner/Staf, 320/390/500/768/1440 px, keyboard, kontrak gagal/berhasil/dobel, alur pelanggan yang sudah ada, dan galeri dengan fixture. Jika rilis frontend-only, siapkan aset/HTML rollback tanpa memaksa refresh tab. Bila ada perubahan server atau pengaruh ke booth aktif, butuh jendela idle dan persetujuan terpisah sebelum restart. Tidak ada perubahan jaringan otomatis untuk membuat pengecekan lulus.


## Rencana penerapan 2.2

- Lingkup penyimpanan: satu booth per instalasi/proses backend, seperti setelan global saat ini. Binding disimpan terpisah dan atomik di `BACKEND_DATA_DIR/booth-project.json`, tanpa mengubah tabel sesi, proyek, pembayaran, katalog atau data terdahulu. Instalasi tanpa binding tidak dimigrasikan diam-diam; Owner dapat memilih proyek atau Setelan umum secara eksplisit. Bukan pengelolaan banyak booth dalam satu backend.
- Konfirmasi membawa revisi terakhir. Tab yang kalah atau status tidak terkonfirmasi memuat ulang sebelum menawarkan konfirmasi berikutnya; tidak ada perubahan optimistis ke cache browser. Owner saja menulis. Mengedit proyek tidak mengaktifkannya dan proyek aktif harus diganti sebelum dihapus.
- Mulai Foto dengan binding terkelola mengambil konteks kamera, timer, dan katalog bersama Frame Photo sebelum pelanggan membayar. Satu sesi di tab memakai konteks tersebut, termasuk saat pelanggan baru akan membayar, kembali memilih frame, atau melakukan retake. Tidak ada perubahan harga, pembayaran, fitur lanjut sesi setelah refresh atau atribusi proyek pada riwayat. Katalog Frame Photo belum merupakan katalog per-proyek.
- Paket rilis frontend dan backend harus cocok. Pertahankan binary/HTML lama dan aset bertanda hash untuk rollback; format data baru bersifat tambahan dan binary lama mengabaikannya. Jangan ubah alamat galeri atau bind Wi-Fi pada tahap ini. Jika alamat yang sebelumnya disetujui sudah tidak aktif, bahas pemulihan jaringan terpisah. Restart hanya setelah konfirmasi jendela idle.
