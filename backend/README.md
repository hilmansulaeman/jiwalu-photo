# Urbanmenphoto Go Backend

Backend awal untuk API photobooth menggunakan Go standard library.

## Start

```bash
npm run backend:dev
```

Perintah tersebut menjalankan:

```bash
cd backend && go run ./cmd/api
```

Default API Go: port 8787. Port 8788 dipakai bridge Canon pada setup Windows, bukan API Go. Lihat juga [cara menjalankan frontend](../README.md#pengembangan-lokal-di-mac).

```text
http://localhost:8787
```

Swagger UI:

```text
http://localhost:8787/swagger
```

OpenAPI spec:

```text
http://localhost:8787/swagger/openapi.yaml
```

## Environment

Atur konfigurasi untuk lingkungan lokal sebelum menjalankan backend. Jangan menimpa konfigurasi yang sudah ada, commit nilai rahasia, atau memakai database produksi untuk percobaan lokal. Contoh berikut hanya panduan nama variabel.

```bash
BACKEND_PORT=8787
BACKEND_HOST=127.0.0.1
PUBLIC_BASE_URL=http://localhost:8787
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
ADMIN_TOKEN_TTL_HOURS=12
PAYMENT_WEBHOOK_SECRET=secret-webhook-key
MIDTRANS_ENVIRONMENT=sandbox
MIDTRANS_SERVER_KEY=SB-Mid-server-xxxx
MIDTRANS_CLIENT_KEY=SB-Mid-client-xxxx
MAX_BODY_BYTES=41943040
CLEANUP_INTERVAL_MINUTES=60
DATABASE_URL=
```

Frontend juga perlu client key untuk memuat Snap.js:

```bash
VITE_MIDTRANS_ENVIRONMENT=sandbox
VITE_MIDTRANS_CLIENT_KEY=SB-Mid-client-xxxx
```

Admin pertama tidak ditaruh di `.env`. Buat admin lewat CLI supaya password langsung disimpan sebagai hash di database/storage:

```bash
npm run backend:admin -- -email admin@urbanmenphoto.com -role owner
```

Jika admin sudah ada dan password/role perlu direset:

```bash
npm run backend:admin -- -email admin@urbanmenphoto.com -role owner -force
```

Command tersebut akan meminta password di terminal. Setelah login sebagai owner, akun admin tambahan bisa dikelola lewat `GET/POST/PATCH/DELETE /api/admin/users`.

Login admin:

```http
POST /api/admin/auth/login
content-type: application/json

{
  "email": "admin@urbanmenphoto.com",
  "password": "change-this-strong-password"
}
```

Lalu kirim token dari response sebagai header:

```text
authorization: Bearer <admin-token>
```

Webhook payment bisa dikunci dengan:

```bash
export PAYMENT_WEBHOOK_SECRET=dev-webhook-secret
```

Lalu payment gateway/backend caller harus mengirim:

```text
x-webhook-secret: dev-webhook-secret
```

Konfirmasi dari browser hanya membaca status pembayaran yang tersimpan. Pembayaran riil tetap menunggu notifikasi gateway yang lolos autentikasi. Simulasi harus diaktifkan secara sengaja dengan `ALLOW_PAYMENT_SIMULATION=true` pada backend nonproduksi; mode produksi menolaknya. Kredensial gateway dikonfigurasi lewat pengaturan deployment, bukan dari halaman admin. Wallet dan pengajuan pencairan belum didukung oleh penyimpanan PostgreSQL.

Untuk Midtrans Snap, isi `MIDTRANS_SERVER_KEY` di backend dan `VITE_MIDTRANS_CLIENT_KEY` di frontend. Pasang notification URL di dashboard Midtrans:

```text
http://localhost:8787/api/payments/midtrans/webhook
```

Saat production, ganti `PUBLIC_BASE_URL` dan notification URL ke domain publik backend, lalu set:

```bash
MIDTRANS_ENVIRONMENT=production
VITE_MIDTRANS_ENVIRONMENT=production
```

Proteksi dasar yang sudah aktif:

- Rate limit per IP untuk login admin, create payment, payment webhook, dan send link.
- Limit request body lewat `MAX_BODY_BYTES`.
- Validasi email, phone, channel, provider, currency, amount, status payment, dan upload foto.
- Upload/finalisasi foto statis hanya menerima data URL `image/jpeg`, `image/png`, atau `image/webp`, maksimal 16 foto mentah dan 8 MB per image setelah decode.
- Hasil bergerak customer disimpan sebagai `animatedImage` dan menerima data URL `image/gif`, `image/jpeg`, `image/png`, atau `image/webp`.
- Admin route wajib memakai bearer token hasil login email/password.
- Customer session route sensitif wajib memakai `x-session-token` dari response `POST /api/sessions`.
- Jika `ALLOWED_ORIGINS` diisi, hanya origin di daftar tersebut yang diizinkan. Untuk kiosk Tauri v2, tambahkan origin yang dipakai: `http://tauri.localhost` (Windows) atau `tauri://localhost` (macOS/Linux). Tanpa daftar kustom, default hanya mengizinkan origin kiosk tersebut dan server dev HTTP di loopback dengan port.
- Security headers aktif.
- Admin token disimpan sebagai SHA-256 hash, bukan token mentah.
- Customer session token disimpan sebagai SHA-256 hash, bukan token mentah.
- Audit log admin, customer session, customer payment, dan payment webhook tersimpan.
- Login lockout setelah gagal berulang.
- Retention session/gallery fixed 7 hari. Setelah expired, API gallery dan file `/files/sessions/...` tidak bisa diakses lagi.
- Cleanup otomatis menghapus session/file expired sesuai `CLEANUP_INTERVAL_MINUTES` (`0` untuk disable).

## Katalog Bingkai Foto

Daftar Admin (`GET /api/admin/frames`) mencakup semua bingkai dengan urutan tersimpan. Owner dapat menyimpan nama/status dengan `PATCH /api/admin/frames/:id` (`name` dan/atau `active`) tanpa menulis ulang aset dan geometri. `PUT /api/admin/frames/order` menerima `frameIds` dan `expectedFrameIds` sebagai daftar lengkap termasuk yang nonaktif. Perubahan urutan dari tab lain, pembuatan, atau penghapusan menghasilkan 409; muat ulang sebelum mencoba lagi. Kedua operasi mengembalikan daftar/baris yang sudah diakui penyimpanan.

Daftar pelanggan berisi bingkai aktif dalam urutan yang sama, dan dibekukan saat **Mulai Foto** sebelum pembayaran, termasuk pada booth yang belum mengaktifkan proyek. Pengaturan/proyek dan aset GIF tetap terpisah. Bingkai baru muncul di depan seperti sebelumnya; urutan relatif lama tetap tersimpan. Migrasi PostgreSQL 006 hanya menambah kolom nullable; kode lama masih dapat membaca datanya (dengan pengurutan lama), dan tidak perlu menghapus kolom untuk rollback. Penyimpanan JSON memakai urutan array yang kompatibel dengan kode lama.

## PostgreSQL

Backend otomatis memakai PostgreSQL jika `DATABASE_URL` terisi. Semua query PostgreSQL memakai parameter `$1`, `$2`, dan seterusnya.

Jalankan database lokal:

```bash
cd backend
docker compose up -d
```

Isi `.env`:

```bash
DATABASE_URL=postgres://urbanmen:urbanmen_dev_password@localhost:5432/urbanmenphoto?sslmode=disable
```

Lalu jalankan backend:

```bash
go run ./cmd/api
```

Startup PostgreSQL menjalankan SQL bawaan dari [folder migrations](migrations/) secara berurutan (001–006). Migrasi dan catatannya ditulis dalam satu transaksi; restart melewati migrasi yang sudah tercatat. Untuk database lama yang pernah dimigrasikan manual, SQL yang sudah ada akan diperiksa kembali saat pertama memakai versi ini. Sebelum memakai versi baru dengan database produksi, buat cadangan dan uji pada salinan terlebih dahulu.

## Canon EOS 1200D via USB di Mac

Dengan gPhoto2 Homebrew tersedia, jalankan backend kiosk **lokal saja** dengan `BOOTH_CAMERA_PROVIDER=gphoto2`, `BACKEND_HOST=127.0.0.1`, dan `PUBLIC_BASE_URL=http://127.0.0.1:<port>` sesuai port backend. Default tetap CanonBridge (Windows), dan mode Webcams tetap terpisah. Pilih **Canon EOS 1200D (USB Mac)** di Device Setup. Sambungkan hanya satu kamera PTP dan atur format JPEG pada kamera. Live preview USB berkelanjutan dimulai setelah pelanggan masuk sesi sah dan memilih Canon, atau setelah owner menekan **Mulai live preview** di pengaturan kiosk Admin. Device Setup hanya mendaftar kamera. Satu sesi gPhoto mengalirkan frame sensor JPEG dalam memori (bukan pengambilan foto atau rekam video ke kartu). Sesi diotorisasi ulang setelah maksimal sepuluh menit, hanya jika tampilan masih aktif. Di booth Canon USB, tombol **Foto** (lensa pada AF) menutup sementara live, meminta autofocus, lalu menyimpan satu JPEG sensor baru jika perintah diterima dan frame baru berhasil tampil. Canon tidak mengonfirmasi fokus terkunci; cek ketajaman pada hasil. Saat live aktif, booth menilai detail area tengah secara lokal dan dapat meminta fokus ketika tampilan baru sudah stabil atau menjadi buram. Pemeriksaan otomatis tidak mengambil atau menyimpan foto, berhenti jika tab tidak aktif, dan tidak meminta fokus terus-menerus. Jika frame yang sedang tampil cukup jelas setelah permintaan fokus terakhir, Foto dapat langsung menyimpan frame itu. Jika gagal tidak ada pose baru. **Foto tanpa AF** menyimpan JPEG live yang sedang tampil tanpa menggerakkan fokus. Kedua opsi tidak memakai shutter dan resolusinya lebih rendah dari foto DSLR. Live berhenti jika pengguna menekan Stop, menyembunyikan tab, keluar, atau koneksi terputus. Kembali ke tab tidak menyalakan kamera lagi. Uji shutter asli tetap terpisah di Admin dan tidak mencoba ulang otomatis jika kamera sibuk.

Tombol foto hanya untuk owner yang sudah login atau sesi booth aktif yang sudah dibayar/simulasi, dan hanya dari halaman kiosk pada origin loopback yang sama. Foto tes dikirim langsung ke browser, bukan disimpan di server atau diunggah ke Supabase. gPhoto menggunakan `--keep` untuk mempertahankan salinan di kamera bila ada.

## Endpoints

```text
GET /health
GET /swagger
GET /swagger/openapi.yaml
GET /api/galleries/:sessionId
POST /api/sessions
GET /api/sessions/:id
PATCH /api/sessions/:id
POST /api/sessions/:id/finalize
POST /api/sessions/:id/send-link
POST /api/sessions/:id/expire
POST /api/payments
GET /api/payments/:id
POST /api/payments/:id/webhook
POST /api/payments/midtrans/webhook
GET /api/frames
GET /api/admin/sessions
GET /api/admin/sessions/:id
GET /api/admin/stats
DELETE /api/admin/sessions/:id
POST /api/admin/auth/login
POST /api/admin/auth/logout
GET /api/admin/auth/me
GET /api/admin/users
POST /api/admin/users
PATCH /api/admin/users/:id
DELETE /api/admin/users/:id
GET /api/admin/messages
GET /api/admin/payments
GET /api/admin/payment-logs
GET /api/admin/transactions
GET /api/admin/audit-logs
POST /api/admin/cleanup
GET /api/admin/frames
POST /api/admin/frames
PUT /api/admin/frames/:id
DELETE /api/admin/frames/:id
```

`POST /api/sessions` mengembalikan `customerToken` satu kali. Kirim token tersebut sebagai header:

```text
x-session-token: <customer-token>
```

Header ini wajib untuk `GET/PATCH /api/sessions/:id`, `POST /api/sessions/:id/finalize`, `POST /api/sessions/:id/send-link`, `POST /api/sessions/:id/expire`, dan `POST /api/payments`.

## Data Lokal

Metadata sesi sementara:

```text
backend/data/db.json
```

File foto sementara:

```text
backend/storage/sessions/:sessionId
```

Jika `DATABASE_URL` kosong, backend memakai JSON lokal; jika nilainya diisi, backend memilih PostgreSQL. Implementasinya ada di [app/store](app/store/). Untuk deploy, ikuti [panduan kiosk](../docs/DEPLOYMENT.md) dan simpan data runtime di luar direktori yang disajikan ke web.
