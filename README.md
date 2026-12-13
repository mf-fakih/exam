# CBT — Computer Based Test

Aplikasi ujian online (STS/SAS/UH) untuk sekolah/pesantren: santri mengerjakan ujian di browser,
guru menyusun soal & mengoreksi, admin mengelola akun, jadwal, pemantauan, dan rekap nilai.
Dibangun ulang dari nol dengan mengacu pada tampilan & alur `cbt-exam.abudzarproject.com`
(lihat [docs/ANALYSIS.md](docs/ANALYSIS.md)).

| Lapisan | Teknologi |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, Zustand, Motion, Tailwind CSS 4, Flaticon UIcons, SheetJS |
| Backend | Node.js ≥ 22.13 (diuji di Node 24), Express 5, zod, helmet, express-rate-limit, multer |
| Database | SQLite (modul bawaan `node:sqlite`, mode WAL) |

Arsitektur, skema DB, daftar endpoint & model keamanan: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Menjalankan secara lokal

```powershell
npm install
```
```powershell
Copy-Item .env.example .env
```
```powershell
npm run db:seed
```
```powershell
npm run dev
```

Buka http://localhost:5173 (Vite, proxy ke API di http://127.0.0.1:3000).
`npm run dev` menjalankan API (`node --watch`) dan Vite bersamaan.

### Akun pengujian (dibuat oleh seed, hanya untuk lokal)

| Role | Username | Password |
|---|---|---|
| Super Admin | `superadmin` | `SuperAdmin123!` |
| Admin | `admin` | `Admin123!` |
| Guru | `guru.mtk` / `guru.bin` | `Guru123!` |
| Santri | `2026001` … `2026006` | `Santri123` |

Password seed bisa diubah lewat variabel `SEED_*` di `.env` sebelum `npm run db:seed`.
Seed juga membuat data master (tahun ajaran 2026/2027, kelas X A–XII A, 6 mapel), satu ujian
Matematika aktif hari ini untuk kelas X A (semua tipe soal), satu draft bersoal, dan satu draft kosong.

> Ujian mewajibkan **layar penuh**. Browser tertanam/embedded yang tidak mendukung Fullscreen API
> tidak bisa memulai ujian; untuk uji coba di lingkungan seperti itu set `VITE_ANTICHEAT=off`
> lalu restart Vite. Jangan matikan di produksi.

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | API + Vite (pengembangan) |
| `npm run build` | build frontend ke `dist/` |
| `npm start` | jalankan server produksi (API + menyajikan `dist/`) |
| `npm run db:migrate` | terapkan migrasi baru |
| `npm run db:seed` | isi data awal (hanya bila tabel `users` kosong) |
| `npm run db:reset` | **hapus** database + upload lalu seed ulang (ditolak di produksi) |
| `npm test` | tes end-to-end API (database sementara, 25 skenario) |

## Database & migrasi

- File database: `data/cbt.sqlite` (ubah dengan `DB_FILE`). Upload gambar: `data/uploads/`.
- Migrasi SQL ada di `server/migrations/NNN_nama.sql`, dijalankan otomatis saat server start
  (atau `npm run db:migrate`) dan dicatat di tabel `schema_migrations`. Tambahkan file baru dengan
  nomor berikutnya untuk perubahan skema — jangan ubah file yang sudah diterapkan.
- Backup: salin `data/cbt.sqlite` (beserta `-wal`/`-shm` bila server berjalan) atau gunakan
  `sqlite3 data/cbt.sqlite ".backup backup.sqlite"`.

## Environment variables

| Variabel | Default | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | `production` mengaktifkan cookie Secure, HSTS |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | alamat server API |
| `TRUST_PROXY` | `false` | jumlah proxy di depan server: `1` (nginx), `2` (Vercel → Railway/Render) |
| `DB_FILE` | `data/cbt.sqlite` | lokasi database |
| `UPLOAD_DIR` | `data/uploads` | lokasi file upload |
| `APP_TZ` | `Asia/Jakarta` | zona waktu jadwal ujian |
| `SESSION_TTL_HOURS` | `12` | umur sesi login |
| `COOKIE_SECURE` | otomatis | paksa flag Secure (`true`/`false`) |
| `ALLOWED_ORIGINS` | localhost:5173/3000 | origin yang boleh POST/PUT/DELETE — tambahkan domain produksi |
| `DEFAULT_PASSWORD_SANTRI` | `123` | password awal santri bila tidak diisi |
| `DEFAULT_PASSWORD_STAFF` | `GuruCBT2026!` | password awal staf (wajib diganti saat login) |
| `SEED_*_PASSWORD` | lihat `.env.example` | password akun seed |
| `VITE_APP_NAME` | `CBT PTP ABU DZAR` | nama aplikasi (footer, judul tab) — saat build |
| `VITE_ANTICHEAT` | `on` | `off` hanya untuk uji di browser tanpa fullscreen |

`.env` tidak di-commit (lihat `.gitignore`). Tidak ada secret yang dikirim ke frontend; hanya
variabel berawalan `VITE_` yang masuk ke bundle.

## Deploy produksi (ringkas)

Arsitektur: **frontend di Vercel**, **backend + database di Railway atau Render** (butuh disk
permanen untuk SQLite & upload). Vercel meneruskan `/cbt-api/*` dan `/uploads/*` ke backend
(lihat `vercel.json`), sehingga browser tetap satu domain dan cookie login berfungsi.

### 1. Backend di Railway (`railway.json` sudah disiapkan)

1. New Project → Deploy from GitHub repo → pilih repo ini.
2. Tambahkan **Volume** ke service, mount path `/data`.
3. Variables:

   | Variabel | Nilai |
   |---|---|
   | `NODE_ENV` | `production` |
   | `TRUST_PROXY` | `2` |
   | `DB_FILE` | `/data/cbt.sqlite` |
   | `UPLOAD_DIR` | `/data/uploads` |
   | `ALLOWED_ORIGINS` | `https://<nama-proyek>.vercel.app` (domain Vercel Anda, pisahkan koma bila lebih dari satu) |
   | `SEED_SUPERADMIN_PASSWORD`, `SEED_ADMIN_PASSWORD`, `SEED_GURU_PASSWORD`, `SEED_SANTRI_PASSWORD` | password kuat (min. 8 karakter) |
   | `DEFAULT_PASSWORD_SANTRI`, `DEFAULT_PASSWORD_STAFF` | password awal untuk akun baru |

4. Settings → Networking → **Generate Domain**. Cek `https://<domain-railway>/cbt-api/health`.

Start command (`npm run db:seed && npm start`) menjalankan migrasi; seed hanya mengisi data
sekali saat database masih kosong dan **menolak** berjalan di produksi tanpa `SEED_*_PASSWORD`.

**Render** sebagai alternatif: gunakan Blueprint `render.yaml` (disk permanen butuh paket berbayar),
lalu isi variabel yang bertanda `sync: false` di dashboard.

### 2. Frontend di Vercel

1. Edit `vercel.json`: ganti kedua `https://GANTI-DENGAN-URL-BACKEND` dengan domain backend
   (mis. `https://cbt-api-production.up.railway.app`), commit & push.
2. Di Vercel: Settings → Build & Deployment, biarkan override kosong (konfigurasi dibaca dari
   `vercel.json`: build `npm run build`, output `dist`). Opsional: env `VITE_APP_NAME`.
3. Tambahkan domain Vercel tersebut ke `ALLOWED_ORIGINS` di backend (domain preview Vercel juga,
   bila ingin login di deployment preview).

### Server sendiri (VPS)

`npm ci && npm run build`, set variabel seperti di atas (`TRUST_PROXY=1` di belakang nginx/Caddy),
lalu `npm run db:seed && npm start` di belakang HTTPS — server juga menyajikan `dist/` sendiri.

## Fitur yang direplikasi

Login/logout, lupa password (permintaan ke admin), ganti password wajib, multi-role & ganti role,
foto profil · Dashboard santri & admin · Semua Ujian · Ruang ujian (PG, PG kompleks, isian, esai,
keyboard Arab, timer server, autosave, cadangan offline, layar penuh & anti-curang dengan suspend
otomatis) · Hasil + animasi · Daftar Ujian (buat, impor Excel, aktivasi/jadwal, duplikat, reset,
pengampu, ekspor nilai, hapus & pulihkan) · Editor soal (autosave, gambar, preview, tab jawaban,
nilai praktek IT) · Koreksi per soal · Pantau ujian (tambah waktu, buka lagi, susulan, aktifkan
santri, aksi massal) · Daftar Nilai + ekspor · Santri & Guru (rekap grafik, pelanggaran, impor) ·
Akun & Role (CRUD, reset password, aksi massal, matriks hak akses) · Data Master · Log Aktivitas.

## Perbedaan & keterbatasan yang diketahui

- **Backend PHP → Node.js + SQLite.** Referensi memakai PHP 8.5 (database tidak terlihat dari
  publik); PHP/MySQL tidak tersedia di lingkungan ini. Kontrak API dipertahankan (tanpa akhiran
  `.php`). Untuk beban ratusan peserta serentak di satu server, SQLite (WAL) memadai; untuk skala
  lebih besar migrasikan skema ke MySQL/PostgreSQL.
- **Deteksi tamper ekstensi** dibuat lebih lunak daripada referensi (referensi mengosongkan seluruh
  halaman; di sini dicatat sebagai pelanggaran). Semua deteksi sisi browser tetap bisa diakali oleh
  pengguna mahir — server tetap menegakkan batas waktu, kepemilikan sesi, dan suspend.
- **Penilaian otomatis isian** mencocokkan jawaban (tanpa beda huruf besar/spasi) dengan kunci
  yang dipisah `;`; guru dapat mengubahnya di halaman Koreksi.
- **Tampilan** direplikasi dari kode komponen publik referensi; isi halaman pasca-login referensi
  tidak bisa dilihat langsung sehingga detail kecil (mis. ilustrasi ikon edit foto) bisa berbeda.
- Hasil detail per soal hanya untuk guru/admin; santri hanya melihat status "Ujian Selesai"
  (sama seperti referensi).
- Fitur email/notifikasi tidak ada di referensi dan tidak dibuat; reset password dilakukan admin.
