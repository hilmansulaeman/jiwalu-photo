# Kontrol Admin Jiwalu dari shadcn/ui

- Registry resmi [New York v4](https://ui.shadcn.com/docs/javascript), CLI **4.24.1**: `npx shadcn@latest add table dialog dropdown-menu native-select input textarea button calendar popover`. Dijalankan di proyek JSX sementara yang tidak memiliki akses ke berkas atau konfigurasi Jiwalu.
- `src/components/ui/admin-registry` memakai output resmi. Adaptasi JSX: `cn` lokal, `forwardRef` untuk React 18, pilihan container portal, label Bahasa Indonesia dan palet bertoken khusus Admin. Table resmi memakai adaptor `admin-dashboard-table.jsx` yang juga mempertahankan scroll lokal dan heading kolom native.
- Dependensi langsung dikunci: `radix-ui@1.9.1`, `react-day-picker@10.0.3`, `lucide-react@1.94.0`. Date-fns adalah dependensi transitif DayPicker. Tidak ada versi dependensi lama diperbarui. Tidak ada kode atau pengaturan CLI yang dituliskan melalui checkout.
- Kalender Admin menampilkan tanggal `dd/mm/yyyy`, menyimpan nilai tanggal ISO tanpa jam untuk filter, dan memakai batas waktu Asia/Jakarta saat membuat/menyunting Voucher. Pilihan tanggal tidak otomatis menerapkan filter Analitik. Input file, checkbox/radio, dan data tanggal di jalur pelanggan tetap native. Semua dialog tindakan destruktif yang dimigrasikan mulai di **Batal**; menu desktop dan baris tetap dalam izin yang sudah ada.
- Shell Sidebar-07 tetap. Akun desktop memakai Dropdown Menu resmi; di drawer ponsel, akun tetap mengarah langsung ke Profil agar opsi tidak berada di belakang dialog. Ini tidak mengaktifkan perangkat, penagihan, pencetakan, atau sinkronisasi baru.

| Primitif dari CLI | SHA-256 sumber resmi sebelum adaptasi |
| --- | --- |
| button | `6813ab504dfdfa134d60fbe4431bd7271d78fedfbe0b7c3f3dd139b708f8ffa3` |
| calendar | `133a80fddba0f5fc207a8b90e25a097a87d82328cd848aaa647dd617a4aa028e` |
| dialog | `f07fc8ee57d5b67f07b64de363042cc4b58e63be628b4a33d1a3c86a5d457646` |
| dropdown-menu | `492ee8820f61646590eb6aeb2f955e4ca7a12e0817f1890f7fff28a87ea5c847` |
| input | `eaee08a76927d4e707a3a088c64aa4eb16d5f5102fd8b61c60524f1db5638509` |
| native-select | `e7be759bb723584d412e37fec3e4a79c3b536753c2186e08e53c58574ff85b01` |
| popover | `7ad583f2ca688919b43858c1f4f670ee475573e8d3fdd50524610f67c7a754a8` |
| table | `9e6dd5a9dae800a535f701cecd6ecf33d6a17fe609ba2c687944a8bdadb794e9` |
| textarea | `3e51df2d798c97780e775b91ec28a1a8c30f12ebc47558130004a6549e894f51` |

### Pagination

`npx shadcn@latest add pagination` (CLI 4.24.1) dijalankan lagi di proyek JSX sementara tanpa akses berkas Jiwalu. Komponen [Pagination](https://ui.shadcn.com/docs/components/radix/pagination) resmi sebelum adaptasi: SHA-256 `2eae6f977a46dfa0958b557475d5642d7776793549b8d1d944f53b782e9173b5`. Tidak ada dependensi baru. Kotak nomor diganti dengan indikator halaman dan dua tombol navigasi yang sudah ada dalam versi *icons only*. Tombol native dipakai untuk mengganti halaman daftar, tidak memindahkan URL.

- Sesi & Galeri, Audit, dan Riwayat transaksi memakai rentang dari baris lokal yang cocok. Pembayaran dan Riwayat pengiriman menunggu halaman yang dikonfirmasi; klik navigasi tidak menerapkan teks filter yang belum dikirim. Metadata tidak lengkap tidak menampilkan total buatan.
- Footer berada di luar scroller horizontal tabel dan hilang bila tidak ada halaman lain. Pilihan ukuran tetap ada pada daftar yang sebelumnya memilikinya.
- Pemilih aset Bingkai Foto/GIF tidak lagi memotong daftar setelah sepuluh. Katalog lengkap yang tidak terpotong serta ringkasan Analitik tidak ditambahkan pager.

### Alert

Perintah `pnpm dlx shadcn@latest add alert` selesai dengan CLI **4.24.1** dalam proyek Vite + JSX sementara. [Registry resmi New York v4](https://ui.shadcn.com/r/styles/new-york-v4/alert.json) menghasilkan satu berkas `alert.jsx` (SHA-256 sebelum adaptasi: `155ac55725d049b75194ff789d3b5531f3b92fa6cc6c0c5c16ac01ffaf660c95`). Nilai `cn` diganti dengan utilitas lokal dan warna dasar memakai token Admin seperti kontrol lainnya. Tidak ada paket, lockfile, atau konfigurasi global yang diubah di Jiwalu.

Bingkai Foto menggunakan `Alert`, `AlertTitle`, dan `AlertDescription` untuk hasil aksi katalog maupun dialog. Notifikasi sukses dibaca secara sopan setelah konfirmasi, error diumumkan satu kali, dan salinan yang tetap terlihat setelah dialog ditutup tidak diumumkan ulang. Desain responsif, konfirmasi hapus, validasi bidang, dan pemulihan draft tetap berlaku.

### Kolom No.

Nomor menunjukkan posisi di daftar setelah filter dan urutan yang sedang ditampilkan. Sesi & Galeri (termasuk tampilan ponsel), Audit, Riwayat transaksi, Pembayaran, dan Riwayat pengiriman melanjutkan nomor antarhalaman. Tampilan daftar Bingkai Foto/GIF, Voucher, Tim, dan catatan penarikan Dompet mengikuti urutan masing-masing. Pada respons server parsial, nomor hanya dihitung bila halaman dan ukuran halaman dikonfirmasi; jika tidak, tampil **—** tanpa menebak posisi.

Kode/ID yang sudah dipakai operator tetap ada, termasuk Kode sesi di Galeri terbaru pada Analitik. Tidak ada ID internal baru, perubahan isi ekspor, atau penomoran pada kartu, grafik, dan tabel agregat.

Lisensi: shadcn/ui MIT. Pemberitahuan hak cipta upstream disimpan di [shadcn-dashboard-01.md](shadcn-dashboard-01.md#lisensi-upstream).
