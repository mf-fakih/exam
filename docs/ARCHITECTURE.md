# Arsitektur

## Struktur folder

```
├── index.html, vite.config.js      # entry & konfigurasi Vite (proxy /cbt-api, /uploads → :3000)
├── public/favicon.svg
├── src/                            # Frontend React
│   ├── main.jsx, router.jsx        # router (halaman admin di-lazy-load)
│   ├── index.css                   # Tailwind v4 + token desain + ikon Flaticon
│   ├── lib/                        # api.js (fetch wrapper), anticheat.js, format.js, roles.js, cn.js
│   ├── store/useStore.js           # Zustand: sesi user, popup ujian, preview
│   ├── components/                 # ui.jsx (Card/Badge/Button/…), AppLayout (sidebar), Shell (guard,
│   │                               # transisi), ExamCard, ArabicKeyboard, ImportSantriDialog
│   └── pages/                      # AuthPages, ExamPage, HasilPage, student/*, admin/*
├── server/                         # Backend Express
│   ├── index.js                    # app: helmet/CSP, rate limit, CSRF, router, static
│   ├── config.js, db.js            # env & koneksi SQLite (+ migrasi, helper transaksi)
│   ├── migrations/001_init.sql     # skema database
│   ├── lib/                        # auth (sesi, RBAC), password (scrypt), exams (akses, penilaian),
│   │                               # http (envelope, validasi zod, error), time (zona waktu), upload, audit
│   ├── routes/                     # auth, academic, users, exams, sessions, monitor, admin
│   ├── scripts/                    # migrate, seed, reset
│   └── tests/api.test.js           # tes end-to-end API (node:test)
└── data/                           # (dibuat otomatis) cbt.sqlite + uploads/ — tidak di-commit
```

## Database (SQLite)

```
users ─┬─< user_roles                       (multi-role)
       ├─< auth_sessions                    (token di-hash SHA-256)
       ├── students ──> classes             (nis, nisn, kelas)
       ├── teachers ─< teacher_subjects >── subjects
       ├─< violations ──> exams, exam_sessions
       └─< audit_logs
academic_years ─< semesters
exams ──> subjects, teachers (pengampu), semesters, users (pembuat)
  ├─< exam_classes >── classes
  ├─< questions ─< question_options        (tipe: pg | pg-kompleks | isian | esai)
  └─< exam_sessions ──> students            (UNIQUE exam+student)
        └─< answers ──> questions           (UNIQUE session+question)
```

Kolom penting: `exams.status` (draft/aktif/selesai), `tanggal`+`jam_mulai`/`jam_selesai` (waktu lokal
`APP_TZ`), `durasi`; `exam_sessions.deadline_at` (UTC; NULL = waktu mulai saat santri masuk, dipakai
untuk "buka lagi"/"susulan"), `pending_minutes`, `tambahan_menit`, ringkasan nilai
(`poin_pilgan`, `poin_essai`, `poin_praktek`, `total_poin`, `max_poin`, `nilai`, benar/salah/kosong);
`answers.poin_diperoleh` NULL = belum dikoreksi, `graded_by` ≠ NULL = nilai manual (tidak ditimpa
penilaian otomatis). Semua tabel memakai FK + `ON DELETE`, CHECK constraint, dan index pada kolom
pencarian. Migrasi dicatat di `schema_migrations`.

## API (`/cbt-api`, respons `{ success, message, data }`)

| Endpoint | Metode | Akses |
|---|---|---|
| `/auth/login`, `/auth/logout`, `/auth/me`, `/auth/change_password`, `/auth/switch_role`, `/auth/forgot_password`, `/auth/offline` | POST/GET | publik / login |
| `/academic/master` | GET (staf) · POST/PUT/DELETE (admin) | mapel, kelas, tahun ajaran, semester |
| `/users/manage` | GET · POST · PUT (aksi) · DELETE | admin (guru: GET santri, unsuspend ditolak) |
| `/users/import` (dry run), `/users/violations`, `/users/upload_avatar` | POST/GET | admin / staf / semua |
| `/exams/manage` | GET (role-aware) · POST (buat/duplicate/reset/restore) · PUT (setelan/aktivasi/pengampu) · DELETE (soft) | staf; aktivasi = super admin |
| `/exams/questions` | GET (santri tanpa kunci) · POST (ganti semua soal, terkunci bila ada peserta) | santri/staf |
| `/exams/upload_image`, `/exams/monitor` (GET, POST add_time/reopen/open_late) | | staf |
| `/sessions/start`, `/save_answer`, `/submit`, `/suspend_and_submit`, `/time` | | santri (milik sendiri) |
| `/sessions/results` (GET/PUT), `/sessions/grading`, `/sessions/praktek` | | staf (santri: ringkasan sendiri) |
| `/admin/summary`, `/audit/list` | GET | staf / super admin |

## Alur autentikasi & otorisasi

1. Login → verifikasi scrypt (timing-safe, dummy verify bila user tidak ada) → token acak 256-bit di
   cookie `cbt_session` (HttpOnly, SameSite=Lax, Secure di produksi); hanya hash token yang disimpan.
2. Setiap request: `sessionMiddleware` memuat user + role + profil; `requireAuth`, `requireRole`,
   `requireStaff`, `requireManager` memeriksa **role aktif** di server.
3. Akses ujian untuk guru: pengampu, pembuat, atau pengampu mapel tsb. Santri hanya melihat ujian
   aktif/selesai di kelasnya dan hanya sesi miliknya.
4. `must_change_password` memblokir semua endpoint selain `/auth/*` sampai password diganti.

## Keamanan

- Query selalu parameterized (`node:sqlite` prepared statements); nama tabel/kolom dari whitelist.
- Validasi input server dengan **zod** di semua endpoint; batas panjang & jumlah item.
- CSRF: cookie SameSite=Lax + cek `Origin`/`Referer` + hanya terima `application/json`/`multipart`.
- Helmet: CSP ketat (`script-src 'self'`), `frame-ancestors 'none'`, nosniff, HSTS (produksi).
- Rate limit: login 10 gagal/15 mnt per IP+akun, lupa password 5/15 mnt, API 600/mnt.
- Upload: tipe gambar dideteksi dari magic bytes, nama file acak, ukuran dibatasi, disajikan dengan
  CSP sandbox + nosniff.
- Error 500 tidak membocorkan detail; pesan aman dikirim lewat `ApiError`.
- Kunci jawaban tidak pernah dikirim ke santri; penilaian & batas waktu ditegakkan di server
  (jawaban setelah deadline + 90 dtk ditolak, sesi kadaluarsa otomatis dikumpulkan).
- Log aktivitas untuk login staf, perubahan user/role/password, ujian, soal, nilai, data master.
- Anti-curang di browser bersifat *deterrent* (seperti referensi); keputusan akhir tetap di server.
