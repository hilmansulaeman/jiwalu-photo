# Jiwalu Photo

Photobooth mandiri untuk sesi foto, pembayaran, galeri, dan pengelolaan booth.

## Peta folder

| Folder | Isi |
| --- | --- |
| `src/` | Frontend React: layar booth, galeri, admin, dan konfigurasi kamera |
| `public/` | Aset statis yang ikut build, termasuk resource DeepAR |
| `backend/` | API Go, penyimpanan, migrasi PostgreSQL, dan penghubung kamera |
| `src-tauri/` | Pembungkus desktop untuk frontend |
| `photobooth-ui/canon-bridge/` | Bridge kamera Canon EDSDK opsional, khusus Windows |
| `tests/`, `.github/workflows/` | Tes frontend dan otomasi CI/deploy |
| `docs/` | Panduan pengembangan, kiosk, dan deployment |

`node_modules/`, `dist/`, dan `src-tauri/target/` adalah hasil instalasi/build, bukan sumber yang perlu diedit. Jangan masukkan konfigurasi lokal, database, atau foto sesi ke Git atau ke direktori publik.

## Pengembangan lokal di Mac

Gunakan Node.js 22 (seperti CI) dan Go 1.25 (`backend/go.mod`). Jalankan dari root repo. Untuk checkout baru, pasang dependensi dengan `npm ci`.

Sebelum menyalakan backend, pastikan konfigurasi menunjuk data pengembangan, bukan layanan produksi. Tanpa `DATABASE_URL`, backend memakai penyimpanan JSON lokal. Jangan menimpa konfigurasi yang sudah ada.

Terminal 1, API Go:

```sh
npm run backend:dev
```

Default API: `http://127.0.0.1:8787`. Terminal 2, frontend yang hanya dibuka di Mac ini:

```sh
VITE_BACKEND_API_URL=http://127.0.0.1:8787 ./node_modules/.bin/vite --host 127.0.0.1
```

Buka `http://127.0.0.1:5173`. Jika browser masih memakai URL backend lama, periksa pengaturan backend di Device Setup. `npm run dev` juga tersedia, tetapi memakai `--host` untuk akses dari jaringan lokal.

## Kiosk dan deployment

- Untuk membuka frontend dan API dari alamat yang sama, hentikan server dev yang memakai port backend, lalu pakai `npm run kiosk:start`. Perintah ini membuat `dist/` dan menjalankan Go; buka `http://127.0.0.1:8787`.
- Lokasi repo di `htdocs` tidak menjadikannya aplikasi PHP. Jangan sajikan seluruh repo dari XAMPP. Gunakan Vite saat pengembangan; untuk deployment, sajikan hanya hasil build frontend dan jalankan API Go secara terpisah, atau gunakan mode kiosk.
- Go default-nya di **8787**; **8788** dipakai bridge Canon pada setup Windows.

Panduan: [Backend](backend/README.md) · [Setup kiosk Windows](docs/DEPLOYMENT.md) · [CI/CD](docs/CI_CD.md) · [Canon bridge](photobooth-ui/canon-bridge/README.md)
