# CI/CD

Panduan ini mengikuti workflow yang ada di repo. Deployment dari dashboard atau integrasi Git di luar GitHub Actions bisa mempunyai konfigurasi berbeda.

| Workflow | Kapan jalan | Hasil |
| --- | --- | --- |
| [CI](../.github/workflows/ci.yml) | Pull request dan push ke `dev`, `staging`, atau `main` | Node.js 22 memasang dependensi, menjalankan Vitest, dan membuat build frontend. Job backend memakai versi Go dari `backend/go.mod` dan menjalankan `go test ./...`. |
| [Deploy](../.github/workflows/deploy.yml) | Push ke `main` atau dijalankan manual | Membuat `dist/` lalu mengirim hanya frontend ke proyek Cloudflare Pages `jiwalu-photo-frontend` pada branch `main`. |

Deploy Pages memerlukan `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID` di GitHub Actions. Simpan nilainya sebagai secrets, bukan di repo.

Workflow deploy ini tidak menerbitkan API Go. Atur URL API publik frontend (`VITE_BACKEND_API_URL`) jika deployment membutuhkan URL eksplisit. Kelola database, pembayaran, dan konfigurasi privat hanya di lingkungan backend yang dituju. Lihat [panduan backend](../backend/README.md) dan [deploy kiosk](DEPLOYMENT.md) untuk alur terpisah.
