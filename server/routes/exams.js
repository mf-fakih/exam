import { Router } from 'express';
import { z } from 'zod';
import { q, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { isManager, isStaff, requireAuth, requireStaff } from '../lib/auth.js';
import {
  canAccessExam, decorateExam, examScopeSql, getExam, jumlahPeserta, perluKoreksi, remainingSeconds,
  requireExamAccess, studentCanSeeExam, sweepExpiredSessions, teacherSubjectIds,
} from '../lib/exams.js';
import { fail, handle, ok, parse, zDate, zId, zTime } from '../lib/http.js';
import { examWindow } from '../lib/time.js';
import { imageUpload, saveImage } from '../lib/upload.js';

const r = Router();

/* ───────────── listing ───────────── */

function staffExamRow(exam) {
  return {
    ...decorateExam(exam),
    jumlah_peserta: jumlahPeserta(exam.id),
    perlu_koreksi: perluKoreksi(exam.id),
    pengampu_teacher_id: exam.teacher_id,
    nama_pengampu: exam.nama_pengampu,
    created_by: exam.created_by,
    deleted_at: exam.deleted_at,
  };
}

function studentExamRow(exam, user) {
  const base = decorateExam(exam);
  const session = q.get('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?', exam.id, user.student_id);
  const pelanggaran = q.get('SELECT COUNT(*) AS n FROM violations WHERE exam_id = ? AND user_id = ?', exam.id, user.id).n;
  // Students never receive answer keys or other students' data here.
  return {
    id: base.id, judul: base.judul, mapel: base.mapel, kode: base.kode, tipe: base.tipe, kelas: user.kelas,
    tanggal: base.tanggal, jam_mulai: base.jam_mulai, jam_selesai: base.jam_selesai, durasi: base.durasi,
    status: base.status, semester: base.semester,
    total_soal: base.total_soal, jumlah_pg: base.jumlah_pg, jumlah_esai: base.jumlah_esai,
    detik_menuju_mulai: base.detik_menuju_mulai, detik_menuju_selesai: base.detik_menuju_selesai,
    session_status: session?.status ?? null,
    sisa_detik: session ? remainingSeconds(session) : null,
    jumlah_pelanggaran: pelanggaran,
  };
}

r.get('/exams/manage', requireAuth, handle((req, res) => {
  const user = req.user;
  sweepExpiredSessions();
  if (user.role === 'santri') {
    if (!user.class_id) return ok(res, []);
    const exams = q.all(
      `SELECT e.id FROM exams e JOIN exam_classes ec ON ec.exam_id = e.id
        WHERE ec.class_id = ? AND e.deleted_at IS NULL AND e.status IN ('aktif','selesai')
        ORDER BY e.tanggal DESC, e.jam_mulai`, user.class_id);
    return ok(res, exams.map(({ id }) => studentExamRow(getExam(id), user)));
  }
  if (!isStaff(user.role)) throw fail(403, 'Akses ditolak.');
  const deleted = req.query.deleted === '1';
  if (deleted && !isManager(user.role)) throw fail(403, 'Hanya admin yang dapat melihat ujian terhapus.');
  const scope = examScopeSql(user);
  const ids = q.all(
    `SELECT e.id FROM exams e WHERE ${scope.sql} AND e.deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'}
      ORDER BY ${deleted ? 'e.deleted_at DESC' : 'e.tanggal IS NULL, e.tanggal DESC, e.jam_mulai, e.id DESC'}`, ...scope.params);
  ok(res, ids.map(({ id }) => staffExamRow(getExam(id, { includeDeleted: true }))));
}));

/* ───────────── create / duplicate / reset / restore ───────────── */

const createSchema = z.object({
  subject_id: zId,
  teacher_id: zId.optional(),
  class_ids: z.array(zId).max(30).default([]),
  tipe: z.enum(['STS', 'SAS', 'UH']).default('STS'),
  judul: z.string().trim().min(1).max(200),
  durasi: z.coerce.number().int().min(1).max(600).default(90),
  kkm: z.coerce.number().int().min(0).max(100).default(75),
});

function activeSemesterId() {
  return q.get('SELECT id FROM semesters WHERE is_active = 1 ORDER BY id DESC')?.id ?? null;
}

function setExamClasses(examId, classIds) {
  q.run('DELETE FROM exam_classes WHERE exam_id = ?', examId);
  for (const cid of [...new Set(classIds)]) {
    if (!q.get('SELECT 1 FROM classes WHERE id = ?', cid)) throw fail(422, 'Kelas tidak ditemukan.');
    q.run('INSERT INTO exam_classes (exam_id, class_id) VALUES (?, ?)', examId, cid);
  }
}

function resolveTeacher(user, teacherId) {
  if (user.role === 'guru') {
    if (!user.teacher_id) throw fail(422, 'Profil guru Anda belum lengkap. Hubungi admin.');
    return user.teacher_id; // guru always becomes the pengampu of their own exams
  }
  if (!teacherId) return null;
  if (!q.get('SELECT 1 FROM teachers WHERE id = ?', teacherId)) throw fail(422, 'Guru pengampu tidak ditemukan.');
  return teacherId;
}

function copyQuestions(fromExamId, toExamId) {
  const qs = q.all('SELECT * FROM questions WHERE exam_id = ? ORDER BY urutan', fromExamId);
  for (const qu of qs) {
    const info = q.run(
      'INSERT INTO questions (exam_id, urutan, tipe, pertanyaan, gambar, kunci_text, poin) VALUES (?, ?, ?, ?, ?, ?, ?)',
      toExamId, qu.urutan, qu.tipe, qu.pertanyaan, qu.gambar, qu.kunci_text, qu.poin);
    const newId = Number(info.lastInsertRowid);
    for (const o of q.all('SELECT * FROM question_options WHERE question_id = ? ORDER BY urutan', qu.id)) {
      q.run('INSERT INTO question_options (question_id, urutan, teks_opsi, is_correct) VALUES (?, ?, ?, ?)', newId, o.urutan, o.teks_opsi, o.is_correct);
    }
  }
  return qs.length;
}

r.post('/exams/manage', requireAuth, requireStaff, handle((req, res) => {
  const user = req.user;
  const action = req.body?.action;

  if (action === 'duplicate') {
    const body = parse(z.object({ id: zId, tipe: z.enum(['STS', 'SAS', 'UH']).optional(), class_ids: z.array(zId).max(30).optional() }), req.body);
    const src = requireExamAccess(user, body.id);
    const result = tx(() => {
      const info = q.run(
        `INSERT INTO exams (judul, subject_id, teacher_id, created_by, semester_id, tipe, durasi, kkm, status, poin_praktek_maks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
        src.judul, src.subject_id, src.teacher_id, user.id, activeSemesterId() ?? src.semester_id, body.tipe ?? src.tipe,
        src.durasi, src.kkm, src.poin_praktek_maks);
      const id = Number(info.lastInsertRowid);
      const classIds = body.class_ids?.length ? body.class_ids : q.all('SELECT class_id FROM exam_classes WHERE exam_id = ?', src.id).map((x) => x.class_id);
      setExamClasses(id, classIds);
      const jumlah = copyQuestions(src.id, id);
      // Keep the title consistent with the new type/class.
      const kelas = q.all('SELECT c.name FROM exam_classes ec JOIN classes c ON c.id = ec.class_id WHERE ec.exam_id = ?', id).map((x) => x.name).join(', ');
      q.run('UPDATE exams SET judul = ? WHERE id = ?', `${body.tipe ?? src.tipe} ${src.mapel}${kelas ? ` Kelas ${kelas}` : ''}`, id);
      return { id, jumlah_soal: jumlah };
    });
    audit(req, 'exam_create', `Menduplikat ujian ${src.judul} (${result.jumlah_soal} soal).`);
    return ok(res, result, 'Ujian diduplikat.', 201);
  }

  if (action === 'reset') {
    if (!isManager(user.role)) throw fail(403, 'Hanya admin yang dapat mereset ujian.');
    const body = parse(z.object({ id: zId, student_ids: z.array(zId).max(2000).optional() }), req.body);
    const exam = requireExamAccess(user, body.id);
    const result = tx(() => {
      const sessions = body.student_ids
        ? q.all(`SELECT id, student_id FROM exam_sessions WHERE exam_id = ? AND student_id IN (${body.student_ids.map(() => '?').join(',') || 'NULL'})`, exam.id, ...body.student_ids)
        : q.all('SELECT id, student_id FROM exam_sessions WHERE exam_id = ?', exam.id);
      const studentIds = new Set(sessions.map((s) => s.student_id));
      if (body.student_ids) body.student_ids.forEach((x) => studentIds.add(x));
      else q.all('SELECT DISTINCT s.id FROM violations v JOIN students s ON s.user_id = v.user_id WHERE v.exam_id = ?', exam.id).forEach((x) => studentIds.add(x.id));
      let reactivated = 0;
      for (const sid of studentIds) {
        const st = q.get('SELECT s.user_id, u.status FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?', sid);
        if (!st) continue;
        const hadViolation = q.get('SELECT 1 FROM violations WHERE exam_id = ? AND user_id = ?', exam.id, st.user_id);
        q.run('DELETE FROM violations WHERE exam_id = ? AND user_id = ?', exam.id, st.user_id);
        if (st.status === 'suspended' && hadViolation) {
          q.run("UPDATE users SET status = 'active' WHERE id = ?", st.user_id);
          reactivated++;
        }
      }
      for (const s of sessions) q.run('DELETE FROM exam_sessions WHERE id = ?', s.id);
      return { sesi_dihapus: sessions.length, santri_diaktifkan: reactivated };
    });
    audit(req, 'exam_update', `Mereset ujian ${exam.judul}: ${result.sesi_dihapus} pengerjaan dihapus.`);
    return ok(res, result, 'Ujian direset.');
  }

  if (action === 'restore') {
    if (!isManager(user.role)) throw fail(403, 'Hanya admin yang dapat memulihkan ujian.');
    const { id } = parse(z.object({ id: zId }), req.body);
    const exam = getExam(id, { includeDeleted: true });
    if (!exam) throw fail(404, 'Ujian tidak ditemukan.');
    q.run("UPDATE exams SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ?", id);
    audit(req, 'exam_update', `Memulihkan ujian ${exam.judul}.`);
    return ok(res, null, 'Ujian dipulihkan.');
  }

  if (action) throw fail(422, 'Aksi tidak dikenal.');

  const body = parse(createSchema, req.body);
  if (!q.get('SELECT 1 FROM subjects WHERE id = ?', body.subject_id)) throw fail(422, 'Mata pelajaran tidak ditemukan.');
  if (user.role === 'guru') {
    const mine = teacherSubjectIds(user.teacher_id);
    if (mine.length > 0 && !mine.includes(body.subject_id)) throw fail(403, 'Anda hanya dapat membuat ujian untuk mapel yang Anda ampu.');
  }
  const teacherId = resolveTeacher(user, body.teacher_id);
  const id = tx(() => {
    const info = q.run(
      `INSERT INTO exams (judul, subject_id, teacher_id, created_by, semester_id, tipe, durasi, kkm, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      body.judul, body.subject_id, teacherId, user.id, activeSemesterId(), body.tipe, body.durasi, body.kkm);
    const examId = Number(info.lastInsertRowid);
    setExamClasses(examId, body.class_ids);
    return examId;
  });
  audit(req, 'exam_create', `Membuat ujian ${body.judul}.`);
  ok(res, { id }, 'Ujian dibuat sebagai draft.', 201);
}));

/* ───────────── update (settings / activation / pengampu) ───────────── */

const updateSchema = z.object({
  id: zId,
  status: z.enum(['draft', 'aktif', 'selesai']).optional(),
  tanggal: zDate.optional(),
  jam_mulai: zTime.optional(),
  jam_selesai: zTime.optional(),
  teacher_id: zId.optional(),
  subject_id: zId.optional(),
  class_ids: z.array(zId).max(30).optional(),
  tipe: z.enum(['STS', 'SAS', 'UH']).optional(),
  judul: z.string().trim().max(200).optional(),
  durasi: z.coerce.number().int().min(1).max(600).optional(),
  kkm: z.coerce.number().int().min(0).max(100).optional(),
});

r.put('/exams/manage', requireAuth, requireStaff, handle((req, res) => {
  const user = req.user;
  const body = parse(updateSchema, req.body);
  const exam = requireExamAccess(user, body.id);
  const changes = [];

  tx(() => {
    if (body.status !== undefined || body.tanggal !== undefined || body.jam_mulai !== undefined || body.jam_selesai !== undefined) {
      if (user.role !== 'super_admin') throw fail(403, 'Aktivasi & jadwal ujian hanya dapat diatur Super Admin.');
      const next = {
        status: body.status ?? exam.status,
        tanggal: body.tanggal ?? exam.tanggal,
        jam_mulai: body.jam_mulai ?? exam.jam_mulai,
        jam_selesai: body.jam_selesai ?? exam.jam_selesai,
      };
      if (next.status === 'aktif') {
        if (!next.tanggal || !next.jam_mulai || !next.jam_selesai) throw fail(422, 'Tanggal dan sesi jam wajib diisi untuk mengaktifkan ujian.');
        if (next.jam_selesai <= next.jam_mulai) throw fail(422, 'Jam selesai harus setelah jam mulai.');
        if (q.get('SELECT COUNT(*) AS n FROM questions WHERE exam_id = ?', exam.id).n === 0) throw fail(422, 'Ujian belum memiliki soal.');
        if (q.get('SELECT COUNT(*) AS n FROM exam_classes WHERE exam_id = ?', exam.id).n === 0) throw fail(422, 'Ujian belum memiliki kelas tujuan.');
      }
      q.run("UPDATE exams SET status = ?, tanggal = ?, jam_mulai = ?, jam_selesai = ?, updated_at = datetime('now') WHERE id = ?",
        next.status, next.tanggal, next.jam_mulai, next.jam_selesai, exam.id);
      changes.push(`status ${next.status}, jadwal ${next.tanggal ?? '-'} ${next.jam_mulai ?? ''}-${next.jam_selesai ?? ''}`);
    }
    if (body.teacher_id !== undefined) {
      if (!isManager(user.role)) throw fail(403, 'Hanya admin yang dapat mengganti guru pengampu.');
      resolveTeacher(user, body.teacher_id);
      q.run("UPDATE exams SET teacher_id = ?, updated_at = datetime('now') WHERE id = ?", body.teacher_id, exam.id);
      changes.push('guru pengampu');
    }
    const settings = ['subject_id', 'tipe', 'judul', 'durasi', 'kkm'].filter((k) => body[k] !== undefined && body[k] !== '');
    if (settings.length) {
      if (body.subject_id && !q.get('SELECT 1 FROM subjects WHERE id = ?', body.subject_id)) throw fail(422, 'Mata pelajaran tidak ditemukan.');
      q.run(`UPDATE exams SET ${settings.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`,
        ...settings.map((k) => body[k]), exam.id);
      changes.push('pengaturan');
    }
    if (body.class_ids !== undefined) {
      setExamClasses(exam.id, body.class_ids);
      changes.push('kelas');
    }
  });
  audit(req, 'exam_update', `Mengubah ujian ${exam.judul}: ${changes.join('; ') || 'tanpa perubahan'}.`);
  ok(res, staffExamRow(getExam(exam.id)), 'Ujian diperbarui.');
}));

r.delete('/exams/manage', requireAuth, requireStaff, handle((req, res) => {
  const id = parse(zId, req.query.id);
  const exam = requireExamAccess(req.user, id);
  if (!isManager(req.user.role) && exam.teacher_id !== req.user.teacher_id && exam.created_by !== req.user.id) {
    throw fail(403, 'Anda hanya dapat menghapus ujian milik sendiri.');
  }
  q.run("UPDATE exams SET deleted_at = datetime('now') WHERE id = ?", id);
  audit(req, 'exam_delete', `Menghapus ujian ${exam.judul}.`);
  ok(res, null, 'Ujian dihapus.');
}));

/* ───────────── questions ───────────── */

function serializeQuestions(examId, { withKey }) {
  const qs = q.all('SELECT * FROM questions WHERE exam_id = ? ORDER BY urutan, id', examId);
  return qs.map((qu) => {
    const opts = q.all('SELECT id, teks_opsi, is_correct FROM question_options WHERE question_id = ? ORDER BY urutan, id', qu.id);
    const base = {
      id: qu.id,
      tipe: qu.tipe,
      pertanyaan: qu.pertanyaan,
      gambar: qu.gambar,
      poin: qu.poin,
      opsi: opts.map((o) => o.teks_opsi),
      opsi_ids: opts.map((o) => o.id),
    };
    if (!withKey) return base;
    let kunci = qu.kunci_text ?? '';
    if (qu.tipe === 'pg') kunci = opts.find((o) => o.is_correct)?.teks_opsi ?? '';
    if (qu.tipe === 'pg-kompleks') kunci = opts.filter((o) => o.is_correct).map((o) => o.teks_opsi);
    return { ...base, kunci };
  });
}

r.get('/exams/questions', requireAuth, handle((req, res) => {
  const examId = parse(zId, req.query.exam_id);
  const user = req.user;
  if (user.role === 'santri') {
    const exam = getExam(examId);
    if (!studentCanSeeExam(user, exam) || exam.status !== 'aktif') throw fail(403, 'Ujian tidak tersedia.');
    const session = q.get('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?', examId, user.student_id);
    const w = examWindow(exam);
    const now = Date.now();
    const scheduleOpen = !w || (now >= w.start && now <= w.end);
    if (!(session?.status === 'in_progress' || (!session && scheduleOpen))) throw fail(403, 'Ujian tidak sedang berlangsung untuk Anda.');
    return ok(res, serializeQuestions(examId, { withKey: false }));
  }
  if (!isStaff(user.role)) throw fail(403, 'Akses ditolak.');
  requireExamAccess(user, examId);
  ok(res, serializeQuestions(examId, { withKey: true }));
}));

const safeImageUrl = z.union([
  z.string().regex(/^\/uploads\/[a-z]+\/[a-f0-9]{24}\.(jpg|png|webp|gif)$/),
  z.string().url().max(500).refine((u) => /^https:\/\//i.test(u), 'gambar harus https'),
  z.literal(''),
  z.null(),
]).optional();

const questionSchema = z.object({
  tipe: z.enum(['pg', 'pg-kompleks', 'isian', 'esai']),
  pertanyaan: z.string().trim().min(1, 'pertanyaan kosong').max(5000),
  gambar: safeImageUrl,
  opsi: z.array(z.string().trim().max(1000)).max(10).default([]),
  kunci: z.union([z.string().max(5000), z.array(z.string().max(1000)).max(10)]).optional().default(''),
  poin: z.coerce.number().min(0).max(1000).default(1),
});

r.post('/exams/questions', requireAuth, requireStaff, handle((req, res) => {
  const { exam_id, questions } = parse(z.object({
    exam_id: zId,
    questions: z.array(questionSchema).max(300, 'maksimal 300 soal per ujian'),
  }), req.body);
  const exam = requireExamAccess(req.user, exam_id);
  if (jumlahPeserta(exam.id) > 0) throw fail(409, 'Soal terkunci: sudah ada santri yang mengerjakan ujian ini.');

  questions.forEach((qu, i) => {
    if (qu.tipe === 'pg' || qu.tipe === 'pg-kompleks') {
      const opsi = qu.opsi.filter((o) => o !== '');
      if (opsi.length < 2) throw fail(422, `Soal ${i + 1}: minimal 2 opsi jawaban.`);
      const keys = Array.isArray(qu.kunci) ? qu.kunci : [qu.kunci];
      if (!keys.some((k) => opsi.includes(String(k).trim()))) throw fail(422, `Soal ${i + 1}: tandai minimal satu jawaban benar.`);
    }
  });

  tx(() => {
    q.run('DELETE FROM questions WHERE exam_id = ?', exam.id);
    questions.forEach((qu, i) => {
      const isChoice = qu.tipe === 'pg' || qu.tipe === 'pg-kompleks';
      const kunciText = isChoice ? null : Array.isArray(qu.kunci) ? qu.kunci.join(';') : String(qu.kunci ?? '');
      const info = q.run(
        'INSERT INTO questions (exam_id, urutan, tipe, pertanyaan, gambar, kunci_text, poin) VALUES (?, ?, ?, ?, ?, ?, ?)',
        exam.id, i + 1, qu.tipe, qu.pertanyaan, qu.gambar || null, kunciText, qu.poin);
      if (!isChoice) return;
      const qid = Number(info.lastInsertRowid);
      const keys = (Array.isArray(qu.kunci) ? qu.kunci : [qu.kunci]).map((k) => String(k).trim());
      let marked = false;
      qu.opsi.filter((o) => o !== '').forEach((teks, j) => {
        let correct = keys.includes(teks);
        if (qu.tipe === 'pg') { correct = correct && !marked; marked ||= correct; }
        q.run('INSERT INTO question_options (question_id, urutan, teks_opsi, is_correct) VALUES (?, ?, ?, ?)', qid, j + 1, teks, correct ? 1 : 0);
      });
    });
  });
  audit(req, 'questions_save', `Menyimpan ${questions.length} soal untuk ujian ${exam.judul}.`);
  ok(res, { jumlah_soal: questions.length }, 'Soal tersimpan.');
}));

r.post('/exams/upload_image', requireAuth, requireStaff, imageUpload('image', 5), handle((req, res) => {
  ok(res, { url: saveImage(req.file, 'soal') }, 'Gambar diunggah.');
}));

export { canAccessExam };
export default r;
