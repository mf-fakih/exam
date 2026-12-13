# Analisis Website Referensi

Referensi: `https://cbt-exam.abudzarproject.com/` — dianalisis Desember 2026 hanya dari sisi publik
(HTML, bundle JavaScript/CSS publik, header HTTP). Tidak ada login, akses data privat, atau eksploitasi.

## 1. Teknologi yang terverifikasi

| Aspek | Temuan | Bukti |
|---|---|---|
| Frontend | **React 19** + **Vite** (SPA, code-splitting per halaman admin) | `jsx-runtime` chunk, `__vite__mapDeps`, `createRoot` |
| Routing | **React Router 7** (data router, `lazy`) | `window.__reactRouterVersion`, `createBrowserRouter` |
| State | **Zustand** | pola `create(set => …)` dengan `useSyncExternalStore` |
| Animasi | **Motion (Framer Motion)** | `layoutId`, `AnimatePresence`, spring/backInOut |
| Styling | **Tailwind CSS v4** + `tailwind-merge` | sintaks `bg-linear-180`, `color-mix(in oklab…)`, chunk `bundle-mjs` |
| Ikon | **Flaticon UIcons** (`fi-rr-*`, `fi-sr-*`, `fi-br-*`, `fi-rs-*`) | `@font-face uicons-*` |
| Font | **Zalando Sans** (Google Fonts) + **Cabinet Grotesk** (judul) | CSS `@import`, `.font-title` |
| Excel | **SheetJS (xlsx)** di sisi klien | chunk `xlsx-*.js` |
| Backend | **PHP 8.5** (`x-powered-by: PHP/8.5.13`), endpoint `/cbt-api/<modul>/<aksi>.php` | header HTTP & string di bundle |
| Sesi | Cookie `cbt_session` (HttpOnly, Secure) | header `Set-Cookie` |
| Format API | `{ success, message, data }` | klien API di bundle |
| Hosting | Hostinger (`platform: hostinger`, `server: hcdn`) | header HTTP |
| Database | **Tidak dapat diverifikasi** dari publik (kemungkinan MySQL/MariaDB di Hostinger) | — |

### Token desain (dari CSS referensi)
`--page #f3f3f3`, `--primary #fff`, `--ink #000`, `--th-blue #a0cbdf`, `--th-rose #dfa0b1`,
`--th-green #aad0bf`, `--th-yellow #eed39f`, `--th-purple #b6b2d5`, `--th-grey #5c5c5c`,
`--th-offgrey #d9d9d9`, `--th-gray #646464`; varian `-dark` = 20% hitam, `-darker` = 50% hitam (color-mix).

## 2. Halaman & fitur yang teridentifikasi (dari route & komponen bundle)

**Publik:** `/auth` (login email/username), `/lupa-password` (permintaan reset ke admin), `/change-password`, `/suspended`.

**Santri:** `/` dashboard (jam, sapaan, statistik total/selesai/pelanggaran, kartu "Ujian Hari ini"),
`/semua-ujian` (pencarian, filter STS/SAS, centang "Selesai"), `/ujian/:id` (ruang ujian), `/hasil`.

**Ruang ujian:** PG, PG kompleks, isian singkat, esai; navigasi nomor soal; grid "Lihat Semua Soal";
timer tersinkron server; autosave per jawaban + cadangan localStorage saat offline; keyboard Arab
virtual; wajib layar penuh; deteksi pindah tab/split screen/devtools/ekstensi/shortcut →
akun disuspend & jawaban dikirim; animasi pembuka & hitung mundur setelah submit.

**Admin/Guru (`/admin/*`):** Dashboard (aksi cepat, "Perlu Tindakan", statistik), Daftar Ujian
(registrasi/impor Excel, tahapan Soal→Aktivasi→Berlangsung→Koreksi→Nilai, aktivasi & jadwal oleh
Super Admin, duplikat, reset, guru pengampu, ekspor nilai Excel, ujian terhapus + pulihkan),
Edit Soal (Pertanyaan/Jawaban/Setelan, autosave, gambar, preview, nilai praktek IT), Koreksi per
Soal, Pantau Ujian (per kelas, refresh 10 dtk, tambah waktu, buka lagi, ujian susulan, aktifkan
santri), Daftar Nilai (tabel per mapel, ekspor), Santri & Guru (rekap grafik, riwayat pelanggaran,
impor santri), Akun & Role (multi-role, reset password, aksi massal, matriks hak akses),
Data Master (mapel, kelas, tahun ajaran, semester), Log Aktivitas (Super Admin).

**Role:** `super_admin`, `admin`, `guru`, `santri` — satu akun dapat memiliki beberapa role dan
berganti role aktif dari menu profil.

## 3. Yang tidak dapat diamati / disimpulkan

- Isi halaman setelah login tidak dilihat langsung (tidak ada akun). Struktur UI diambil dari kode
  komponen di bundle publik; data contoh berasal dari seed buatan sendiri.
- Skema database, aturan penilaian di server, dan detail logika PHP tidak terlihat — direkonstruksi
  dari kontrak API (nama field yang dikirim/diterima frontend).
- Halaman `/izzam` adalah playground komponen internal (bukan fitur) — tidak direplikasi.
- Data mock di bundle referensi (soal contoh) tidak dipakai sebagai data aplikasi.

## 4. Keputusan teknologi untuk rebuild

- **Frontend:** sama dengan referensi (React 19, Vite, React Router 7, Zustand, Motion, Tailwind v4,
  Flaticon UIcons, SheetJS).
- **Backend:** referensi memakai PHP 8.5, tetapi PHP dan MySQL tidak tersedia di mesin ini.
  Dipilih **Node.js (Express 5) + SQLite (`node:sqlite`)** — berjalan tanpa instalasi server DB,
  dengan **kontrak API yang sama** (path `/cbt-api/<modul>/<aksi>` tanpa akhiran `.php`, envelope
  `{success,message,data}`, cookie `cbt_session`). Skema SQL ditulis portabel sehingga mudah
  dipindahkan ke MySQL bila diperlukan.
