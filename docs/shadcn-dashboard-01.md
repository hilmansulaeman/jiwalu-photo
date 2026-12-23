# Dashboard Admin: sumber shadcn/ui dashboard-01

- Referensi resmi: [dashboard-01](https://ui.shadcn.com/blocks/dashboard) dan [registry new-york-v4](https://ui.shadcn.com/r/styles/new-york-v4/dashboard-01.json).
- Perintah resmi yang berhasil dijalankan: `npx shadcn@latest add dashboard-01` menggunakan CLI **4.24.1**, dalam proyek Vite/JSX sementara dengan konfigurasi kosong dan tanpa data atau konfigurasi Jiwalu. Registry menghasilkan 33 file dan mengubah CSS di workspace sementara.
- Yang diadopsi di Jiwalu: pola `SidebarProvider` → `AppSidebar` inset → `SidebarInset` dengan `SiteHeader`, trigger, navigasi berkelompok dan panel akun. Primitif `SidebarHeader`, `SidebarFooter`, `SidebarGroup`, `SidebarMenu` dan `SidebarMenuItem` diambil dari hasil registry; provider, menu, sidebar dan header diadaptasi ke React/JSX, Tailwind v4, utilitas lokal dan dialog native. CSS bersifat khusus Admin; tidak mengganti token atau halaman pelanggan.
- Yang tidak diadopsi: merek dan data contoh, chart, kartu metrik, sample table, tombol eksternal/GitHub dan notifikasi palsu, Next/TS, perubahan CSS global registry, atau dependensi demo dan Radix. Tidak ada paket baru ditambahkan ke repo Jiwalu. Peran, rute, data dan alur Admin tetap berasal dari aplikasi.
- Sidik jari SHA-256 hasil registry sebelum adaptasi:

| File sumber | SHA-256 |
| --- | --- |
| `components/ui/sidebar.jsx` | `be6619baba0993dd76996a91c35d7745ef7a173f2d149f37aa5ee4537901b373` |
| `components/app-sidebar.jsx` | `90e0dbe9ffef5deb628d9569fe8650a363c4d5646b9ee4e044789d1370af94da` |
| `components/site-header.jsx` | `0f8fcba03df5ab71874390902cb6366a13c77c538a29ade755a013433be3b871` |
| `components/nav-main.jsx` | `0bb34cebea63441e0095ce18a4dedd2e59ab99fceba9cbd1decd366fce01653f` |
| `components/nav-user.jsx` | `debf85a04cf61abf6ddc90654a99da5471b402b0bc07521be7597fbd420c50bd` |
| `hooks/use-mobile.js` | `adbb0dd2da0928091f8894de028f0ed7d36614f41c26c26a9e8863eed36b65d8` |

## Adaptasi dashboard Jiwalu

Navigasi terkini tetap [sidebar-07](shadcn-sidebar-07.md) sesuai pilihan pengguna. Isi Operasional dan Analitik mengadopsi struktur `SectionCards → panel grafik → tabel` dari `dashboard-01`, termasuk kelompok kartu dengan container query dan markup `Card`/`Table` dari registry. Dalam tata letak Jiwalu, satu Card kesiapan menggantikan kartu per status dan tabel yang mengulangnya; proyek dan pintasan terpisah. Operasional tidak meminta data sesi atau pembayaran. Analitik menempatkan dua angka nyata di Card grafik dan menaruh tabel galeri terbaru di sebelahnya pada desktop. Grafik memakai data periode WIB yang sama dengan tabel dan pembayaran tetap bagian sekunder. SVG setempat mengganti Recharts; tidak melewati batas izin atau menambah dependensi. Merek, metrik, chart, tabel contoh, dan tautan GitHub tidak diimpor.

| File registry yang diadaptasi | SHA-256 |
| --- | --- |
| `components/ui/card.jsx` | `00cf847f681ab247575eff290b15ab666ef478c496ca776a81b3df85940ed529` |
| `components/ui/table.jsx` | `9e6dd5a9dae800a535f701cecd6ecf33d6a17fe609ba2c687944a8bdadb794e9` |
| `components/section-cards.jsx` | `7b0ebe0ce2770efc5b4d8a60687672de663b18bb138a0edd29f11e899969709a` |
| `components/chart-area-interactive.jsx` (hierarki visual) | `6c32c139ebafc16fe139bd61dbecd4f6f2ddd9fa04d2527729ca969beec9b25e` |

## Lisensi upstream

MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
