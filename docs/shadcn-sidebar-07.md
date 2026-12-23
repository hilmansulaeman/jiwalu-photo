# Sumber navigasi Admin: shadcn/ui sidebar-07

- Referensi resmi: [Sidebar Blocks](https://ui.shadcn.com/blocks/sidebar#sidebar-07), [registry new-york-v4](https://ui.shadcn.com/r/styles/new-york-v4/sidebar-07.json).
- `npx shadcn@latest add sidebar-07` berjalan dengan CLI **4.24.1** di proyek Vite + JSX sementara dan terisolasi. Registry menghasilkan 17 file dan mengubah CSS proyek sementara. Tidak ada dependensi baru, konfigurasi Tailwind global, atau CSS pelanggan yang disalin ke Jiwalu.
- Navigasi Admin mengikuti `SidebarProvider → Sidebar collapsible="icon" → SidebarHeader / SidebarContent / SidebarFooter / SidebarRail` dan konten utama `SidebarInset`. Gaya sidebar standar (bukan inset dekoratif), kelompok native yang bisa diciutkan, rel yang bisa diklik, header/trigger dan panel akun menggunakan rute/peran terverifikasi yang sudah ada. Dialog mobile tetap native; tidak perlu Radix tambahan. Lima primitif layout di `admin-sidebar.jsx` berasal dari berkas registry di bawah.
- Tidak mengimpor akun/tim Acme, tautan contoh, aksi proyek fiktif, Next.js atau TypeScript. Proyek tetap menuju pengaturan, bukan aktivasi proyek baru.

| Berkas hasil perintah | SHA-256 |
| --- | --- |
| `components/app-sidebar.jsx` | `26cb042fcdf183c1a8eec14dd091ded6bf42e1b67d4bf9a3e3e573e4844bb69e` |
| `components/ui/sidebar.jsx` | `bdc2bef94cd3ef5eaec315419cacb3c2f5025c59a5f8f72703a47c7f596245ab` |
| `components/nav-main.jsx` | `865b0dca9b944d177758128bbd408e74bcdbe93691b531da9f0336db46e9f793` |
| `components/nav-projects.jsx` | `77f4c04cace6952ee17054973c6e1658b7fe37b3494f8df8f1388c01ba8fb9ce` |
| `components/nav-user.jsx` | `2dcdfe53c6498e1928f8e74106cc1afa168568e2d8a14b53ef8403fcc24c3c17` |
| `components/team-switcher.jsx` | `a846335eac13bc2d2d80fc4451d330a9ec97e70b9ce2d79bb0fc1f53502f960f` |
| `hooks/use-mobile.js` | `adbb0dd2da0928091f8894de028f0ed7d36614f41c26c26a9e8863eed36b65d8` |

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
