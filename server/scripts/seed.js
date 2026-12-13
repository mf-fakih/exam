/**
 * Initial data for a fresh database: master data, one account per role and a sample exam.
 * Runs only when the users table is empty, so it never overwrites real data.
 */
import { db, migrate, q, tx } from '../db.js';
import { hashPassword } from '../lib/password.js';
import { todayLocal } from '../lib/time.js';

migrate();

if (q.get('SELECT COUNT(*) AS n FROM users').n > 0) {
  console.log('[seed] users already exist — skipping (use `npm run db:reset` for a clean database).');
  process.exit(0);
}

const accounts = {
  superadmin: process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin123!',
  admin: process.env.SEED_ADMIN_PASSWORD || 'Admin123!',
  guru: process.env.SEED_GURU_PASSWORD || 'Guru123!',
  santri: process.env.SEED_SANTRI_PASSWORD || 'Santri123',
};
// Never create accounts with the publicly documented default passwords on a production server.
if (process.env.NODE_ENV === 'production') {
  const missing = ['SEED_SUPERADMIN_PASSWORD', 'SEED_ADMIN_PASSWORD', 'SEED_GURU_PASSWORD', 'SEED_SANTRI_PASSWORD']
    .filter((k) => !process.env[k] || process.env[k].length < 8);
  if (missing.length) {
    console.error(`[seed] production: set ${missing.join(', ')} (min. 8 karakter) sebelum seed pertama.`);
    process.exit(1);
  }
}
const hashes = Object.fromEntries(await Promise.all(Object.entries(accounts).map(async ([k, v]) => [k, await hashPassword(v)])));

function addUser({ username, email, nama, panggilan, roles, hash }) {
  const info = q.run(
    `INSERT INTO users (username, email, password_hash, nama_lengkap, nama_panggilan, role, primary_role)
     VALUES (?, ?, ?, ?, ?, ?, ?)`, username, email, hash, nama, panggilan ?? null, roles[0], roles[0]);
  const id = Number(info.lastInsertRowid);
  for (const r of roles) q.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', id, r);
  return id;
}

tx(() => {
  // Master data
  const yearId = Number(q.run("INSERT INTO academic_years (name, is_active) VALUES ('2026/2027', 1)").lastInsertRowid);
  q.run("INSERT INTO semesters (academic_year_id, name, is_active) VALUES (?, 'Ganjil', 1)", yearId);
  q.run("INSERT INTO semesters (academic_year_id, name, is_active) VALUES (?, 'Genap', 0)", yearId);

  const cls = {};
  for (const [tingkat, name] of [['10', 'X A'], ['10', 'X B'], ['11', 'XI A'], ['12', 'XII A']]) {
    cls[name] = Number(q.run('INSERT INTO classes (tingkat, name) VALUES (?, ?)', tingkat, name).lastInsertRowid);
  }
  const sub = {};
  for (const [kode, name] of [['MTK', 'Matematika'], ['BIN', 'Bahasa Indonesia'], ['BAR', 'Bahasa Arab'], ['IT', 'Informatika'], ['FIS', 'Fisika'], ['KIM', 'Kimia']]) {
    sub[kode] = Number(q.run('INSERT INTO subjects (kode, name) VALUES (?, ?)', kode, name).lastInsertRowid);
  }

  // Accounts (one per role)
  addUser({ username: 'superadmin', email: 'superadmin@cbt.local', nama: 'Super Administrator', panggilan: 'Super Admin', roles: ['super_admin'], hash: hashes.superadmin });
  addUser({ username: 'admin', email: 'admin@cbt.local', nama: 'Admin Kurikulum', panggilan: 'Admin', roles: ['admin'], hash: hashes.admin });

  const guruUser = addUser({ username: 'guru.mtk', email: 'guru.mtk@cbt.local', nama: 'Ahmad Ridwan, S.Pd', panggilan: 'Ustadz Ridwan', roles: ['guru'], hash: hashes.guru });
  const guruId = Number(q.run("INSERT INTO teachers (user_id, nip) VALUES (?, '198501012010011001')", guruUser).lastInsertRowid);
  q.run('INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)', guruId, sub.MTK);
  q.run('INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)', guruId, sub.FIS);

  const guru2User = addUser({ username: 'guru.bin', email: 'guru.bin@cbt.local', nama: 'Fatimah Azzahra, S.Pd', panggilan: 'Ustadzah Fatimah', roles: ['guru'], hash: hashes.guru });
  const guru2Id = Number(q.run('INSERT INTO teachers (user_id) VALUES (?)', guru2User).lastInsertRowid);
  q.run('INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)', guru2Id, sub.BIN);
  q.run('INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)', guru2Id, sub.BAR);

  const santriList = [
    ['2026001', 'Muhammad Akram', 'Akram', 'X A'], ['2026002', 'Abdullah Faqih', 'Faqih', 'X A'],
    ['2026003', 'Umar Hasan', 'Umar', 'X A'], ['2026004', 'Yusuf Hakim', 'Yusuf', 'X A'],
    ['2026005', 'Bilal Rasyid', 'Bilal', 'X B'], ['2026006', 'Zaid Anshari', 'Zaid', 'XII A'],
  ];
  for (const [nis, nama, panggilan, kelas] of santriList) {
    const uid = addUser({ username: nis, email: null, nama, panggilan, roles: ['santri'], hash: hashes.santri });
    q.run('INSERT INTO students (user_id, nis, class_id) VALUES (?, ?, ?)', uid, nis, cls[kelas]);
  }

  // Sample exam: active today for X A, covering every question type.
  const semId = q.get('SELECT id FROM semesters WHERE is_active = 1').id;
  const examId = Number(q.run(
    `INSERT INTO exams (judul, subject_id, teacher_id, created_by, semester_id, tipe, tanggal, jam_mulai, jam_selesai, durasi, status)
     VALUES ('STS Matematika Kelas X A', ?, ?, ?, ?, 'STS', ?, '00:00', '23:59', 60, 'aktif')`,
    sub.MTK, guruId, guruUser, semId, todayLocal()).lastInsertRowid);
  q.run('INSERT INTO exam_classes (exam_id, class_id) VALUES (?, ?)', examId, cls['X A']);

  const questions = [
    { tipe: 'pg', pertanyaan: 'Hasil dari 12 + 8 × 2 adalah ...', opsi: ['28', '40', '20', '32'], benar: ['28'], poin: 20 },
    { tipe: 'pg', pertanyaan: 'Bentuk sederhana dari 2x + 3x − x adalah ...', opsi: ['4x', '5x', '6x', '3x'], benar: ['4x'], poin: 20 },
    { tipe: 'pg-kompleks', pertanyaan: 'Pilih semua pernyataan yang benar mengenai bilangan kuadrat:', opsi: ['5² = 25', '√81 = 9', 'Semua bilangan kuadrat bernilai negatif', '√100 = 10'], benar: ['5² = 25', '√81 = 9', '√100 = 10'], poin: 20 },
    { tipe: 'isian', pertanyaan: 'Nilai dari 50% × 200 adalah ...', kunci: '100;seratus', poin: 20 },
    { tipe: 'esai', pertanyaan: 'Jelaskan cara menghitung luas segitiga beserta contoh perhitungannya!', kunci: 'Luas = ½ × alas × tinggi. Contoh: alas 6 cm, tinggi 4 cm → 12 cm²', poin: 20 },
  ];
  questions.forEach((qu, i) => {
    const qid = Number(q.run('INSERT INTO questions (exam_id, urutan, tipe, pertanyaan, kunci_text, poin) VALUES (?, ?, ?, ?, ?, ?)',
      examId, i + 1, qu.tipe, qu.pertanyaan, qu.kunci ?? null, qu.poin).lastInsertRowid);
    (qu.opsi || []).forEach((o, j) => q.run('INSERT INTO question_options (question_id, urutan, teks_opsi, is_correct) VALUES (?, ?, ?, ?)', qid, j + 1, o, qu.benar.includes(o) ? 1 : 0));
  });

  // A draft exam with questions (waiting for activation) and one without questions.
  const draftId = Number(q.run(
    `INSERT INTO exams (judul, subject_id, teacher_id, created_by, semester_id, tipe, durasi, status)
     VALUES ('STS Bahasa Indonesia Kelas X A', ?, ?, ?, ?, 'STS', 60, 'draft')`, sub.BIN, guru2Id, guru2User, semId).lastInsertRowid);
  q.run('INSERT INTO exam_classes (exam_id, class_id) VALUES (?, ?)', draftId, cls['X A']);
  const q1 = Number(q.run("INSERT INTO questions (exam_id, urutan, tipe, pertanyaan, poin) VALUES (?, 1, 'pg', 'Ide pokok dalam sebuah paragraf biasanya terletak pada ...', 50)", draftId).lastInsertRowid);
  ['Kalimat utama', 'Kalimat penjelas', 'Kesimpulan', 'Judul'].forEach((o, j) => q.run('INSERT INTO question_options (question_id, urutan, teks_opsi, is_correct) VALUES (?, ?, ?, ?)', q1, j + 1, o, j === 0 ? 1 : 0));
  q.run("INSERT INTO questions (exam_id, urutan, tipe, pertanyaan, kunci_text, poin) VALUES (?, 2, 'isian', 'Bentuk kata baku dari \"management\" adalah ...', 'manajemen', 50)", draftId);

  const emptyId = Number(q.run(
    `INSERT INTO exams (judul, subject_id, teacher_id, created_by, semester_id, tipe, durasi, status)
     VALUES ('SAS Bahasa Arab Kelas XII A', ?, ?, ?, ?, 'SAS', 90, 'draft')`, sub.BAR, guru2Id, guru2User, semId).lastInsertRowid);
  q.run('INSERT INTO exam_classes (exam_id, class_id) VALUES (?, ?)', emptyId, cls['XII A']);
});

db.close();
console.log('[seed] done. Test accounts:');
console.log(`  super admin : superadmin / ${accounts.superadmin}`);
console.log(`  admin       : admin      / ${accounts.admin}`);
console.log(`  guru        : guru.mtk   / ${accounts.guru}   (also guru.bin)`);
console.log(`  santri      : 2026001    / ${accounts.santri}  (2026001–2026006)`);
