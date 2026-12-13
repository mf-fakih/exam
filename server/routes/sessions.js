import { Router } from 'express';
import { z } from 'zod';
import { q, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { isStaff, requireAuth, requireRole, requireStaff, revokeUserSessions } from '../lib/auth.js';
import {
  GRACE_SECONDS, examEnded, examScopeSql, finalizeSession, getExam, gradeSession, isPraktek,
  remainingSeconds, requireExamAccess, studentCanSeeExam, sweepExpiredSessions,
} from '../lib/exams.js';
import { fail, handle, ok, parse, zId } from '../lib/http.js';
import { examWindow, sqlNow, sqlToMs } from '../lib/time.js';

const r = Router();
const requireSantri = requireRole('santri');

function ownSession(user, sessionId) {
  const s = q.get('SELECT * FROM exam_sessions WHERE id = ?', sessionId);
  if (!s || s.student_id !== user.student_id) throw fail(404, 'Sesi ujian tidak ditemukan.');
  return s;
}

function savedAnswers(sessionId) {
  const out = {};
  for (const a of q.all('SELECT question_id, selected_option_ids, answer_text FROM answers WHERE session_id = ?', sessionId)) {
    out[a.question_id] = { selected_option_ids: JSON.parse(a.selected_option_ids || '[]'), answer_text: a.answer_text };
  }
  return out;
}

/* ───────────── student flow ───────────── */

r.post('/sessions/start', requireAuth, requireSantri, handle((req, res) => {
  const { exam_id } = parse(z.object({ exam_id: zId }), req.body);
  const user = req.user;
  if (user.status === 'suspended') throw fail(403, 'Akun Anda sedang ditangguhkan.', { suspended: true });
  const exam = getExam(exam_id);
  if (!studentCanSeeExam(user, exam) || exam.status !== 'aktif') throw fail(403, 'Ujian tidak tersedia untuk Anda.');

  const now = Date.now();
  const w = examWindow(exam);
  const result = tx(() => {
    let s = q.get('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?', exam.id, user.student_id);
    if (s && s.status !== 'in_progress') throw fail(409, 'Anda sudah mengumpulkan ujian ini.');

    if (!s) {
      if (w && now < w.start) throw fail(409, 'Ujian belum dimulai.');
      if (w && now > w.end) throw fail(409, 'Waktu ujian sudah berakhir.');
      const deadline = Math.min(now + exam.durasi * 60_000, w ? w.end : Infinity);
      const info = q.run(
        "INSERT INTO exam_sessions (exam_id, student_id, status, started_at, deadline_at) VALUES (?, ?, 'in_progress', ?, ?)",
        exam.id, user.student_id, sqlNow(now), sqlNow(deadline));
      s = q.get('SELECT * FROM exam_sessions WHERE id = ?', Number(info.lastInsertRowid));
    } else if (!s.deadline_at) {
      // Reopened / late session: the clock starts now.
      const minutes = s.pending_minutes ?? exam.durasi;
      q.run('UPDATE exam_sessions SET deadline_at = ?, started_at = COALESCE(started_at, ?), pending_minutes = NULL WHERE id = ?',
        sqlNow(now + minutes * 60_000), sqlNow(now), s.id);
      s = q.get('SELECT * FROM exam_sessions WHERE id = ?', s.id);
    } else if (sqlToMs(s.deadline_at) + GRACE_SECONDS * 1000 < now) {
      finalizeSession(s.id);
      throw fail(409, 'Waktu ujian sudah habis. Jawaban Anda sudah dikumpulkan otomatis.');
    }
    return s;
  });

  ok(res, {
    session_id: result.id,
    status: result.status,
    remaining_seconds: remainingSeconds(result, now),
    saved_answers: savedAnswers(result.id),
  }, 'Sesi ujian dimulai.');
}));

const answerSchema = z.object({
  question_id: zId,
  selected_option_ids: z.array(zId).max(10).nullable().optional(),
  answer_text: z.string().max(20000).nullable().optional(),
});

function storeAnswer(session, a) {
  const qu = q.get('SELECT id, tipe FROM questions WHERE id = ? AND exam_id = ?', a.question_id, session.exam_id);
  if (!qu) throw fail(422, 'Soal tidak ditemukan pada ujian ini.');
  let selected = null, text = null;
  if (qu.tipe === 'pg' || qu.tipe === 'pg-kompleks') {
    const valid = new Set(q.all('SELECT id FROM question_options WHERE question_id = ?', qu.id).map((o) => o.id));
    selected = [...new Set(a.selected_option_ids || [])].filter((id) => valid.has(id));
    if (qu.tipe === 'pg') selected = selected.slice(0, 1);
  } else {
    text = String(a.answer_text ?? '');
  }
  q.run(
    `INSERT INTO answers (session_id, question_id, selected_option_ids, answer_text, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(session_id, question_id) DO UPDATE SET selected_option_ids = excluded.selected_option_ids,
       answer_text = excluded.answer_text, updated_at = excluded.updated_at`,
    session.id, qu.id, selected ? JSON.stringify(selected) : null, text);
}

function assertWritable(session) {
  if (session.status !== 'in_progress') throw fail(409, 'Ujian sudah dikumpulkan.');
  if (session.deadline_at && sqlToMs(session.deadline_at) + GRACE_SECONDS * 1000 < Date.now()) throw fail(409, 'Waktu ujian sudah habis.');
}

r.post('/sessions/save_answer', requireAuth, requireSantri, handle((req, res) => {
  const body = parse(answerSchema.extend({ session_id: zId }), req.body);
  const session = ownSession(req.user, body.session_id);
  assertWritable(session);
  storeAnswer(session, body);
  ok(res, { remaining_seconds: remainingSeconds(session) }, 'Jawaban tersimpan.');
}));

r.get('/sessions/time', requireAuth, requireSantri, handle((req, res) => {
  const session = ownSession(req.user, parse(zId, req.query.session_id));
  ok(res, { status: session.status, remaining_seconds: remainingSeconds(session) });
}));

r.post('/sessions/submit', requireAuth, requireSantri, handle((req, res) => {
  const body = parse(z.object({ session_id: zId, answers: z.array(answerSchema).max(300).default([]) }), req.body);
  const session = ownSession(req.user, body.session_id);
  if (session.status !== 'in_progress') return ok(res, { status: session.status }, 'Ujian sudah dikumpulkan.');
  const lateMs = session.deadline_at ? Date.now() - sqlToMs(session.deadline_at) : 0;
  tx(() => {
    // After the grace period late answers are ignored, but the session is still closed.
    if (lateMs <= GRACE_SECONDS * 1000) body.answers.forEach((a) => storeAnswer(session, a));
    finalizeSession(session.id);
  });
  ok(res, { status: 'submitted' }, 'Jawaban berhasil dikumpulkan.');
}));

r.post('/sessions/suspend_and_submit', requireAuth, requireSantri, handle((req, res) => {
  const body = parse(z.object({
    session_id: zId,
    violation_type: z.string().trim().min(1).max(60).regex(/^[A-Z0-9_]+$/, 'kode pelanggaran tidak valid'),
    description: z.string().trim().max(500).optional().default(''),
  }), req.body);
  const session = ownSession(req.user, body.session_id);
  if (session.status !== 'in_progress') return ok(res, { suspended: req.user.status === 'suspended' }, 'Ujian sudah dikumpulkan.');
  tx(() => {
    q.run('INSERT INTO violations (user_id, exam_id, session_id, violation_type, description) VALUES (?, ?, ?, ?, ?)',
      req.user.id, session.exam_id, session.id, body.violation_type, body.description || body.violation_type);
    finalizeSession(session.id);
    q.run("UPDATE users SET status = 'suspended', updated_at = datetime('now') WHERE id = ?", req.user.id);
  });
  revokeUserSessions(req.user.id, req);
  ok(res, { suspended: true }, 'Ujian dihentikan karena pelanggaran.');
}));

/* ───────────── results ───────────── */

const RESULT_SELECT = `
  SELECT es.id AS session_id, es.exam_id, es.student_id, es.status AS session_status, es.submitted_at,
         es.poin_pilgan, es.poin_essai, es.poin_praktek, es.total_poin, es.max_poin, es.nilai,
         es.jumlah_benar, es.jumlah_salah, es.jumlah_kosong,
         e.judul, e.tipe, e.tanggal, e.kkm, sub.name AS mapel, sub.kode, sem.name AS semester,
         u.nama_lengkap AS nama_santri, st.nis, c.name AS kelas
    FROM exam_sessions es
    JOIN exams e ON e.id = es.exam_id
    JOIN subjects sub ON sub.id = e.subject_id
    LEFT JOIN semesters sem ON sem.id = e.semester_id
    JOIN students st ON st.id = es.student_id
    JOIN users u ON u.id = st.user_id
    LEFT JOIN classes c ON c.id = st.class_id`;

r.get('/sessions/results', requireAuth, handle((req, res) => {
  const user = req.user;
  sweepExpiredSessions();

  if (user.role === 'santri') {
    if (req.query.session_id) throw fail(403, 'Rincian jawaban hanya dapat dilihat oleh guru.');
    const rows = q.all(`${RESULT_SELECT} WHERE es.student_id = ? AND es.status <> 'in_progress' AND e.deleted_at IS NULL ORDER BY es.submitted_at DESC`, user.student_id ?? -1);
    return ok(res, rows.map((r0) => ({ session_id: r0.session_id, exam_id: r0.exam_id, judul: r0.judul, mapel: r0.mapel, tipe: r0.tipe, submitted_at: r0.submitted_at })));
  }
  if (!isStaff(user.role)) throw fail(403, 'Akses ditolak.');

  if (req.query.session_id) {
    const sid = parse(zId, req.query.session_id);
    const s = q.get(`${RESULT_SELECT} WHERE es.id = ?`, sid);
    if (!s) throw fail(404, 'Sesi tidak ditemukan.');
    requireExamAccess(user, s.exam_id, { includeDeleted: true });
    const answers = q.all(
      `SELECT qu.id AS question_id, qu.tipe, qu.pertanyaan, qu.gambar, qu.poin AS max_poin, qu.kunci_text,
              a.selected_option_ids, a.answer_text, a.is_correct, a.poin_diperoleh
         FROM questions qu LEFT JOIN answers a ON a.question_id = qu.id AND a.session_id = ?
        WHERE qu.exam_id = ? ORDER BY qu.urutan`, sid, s.exam_id).map((a) => ({
      ...a,
      selected_option_ids: JSON.parse(a.selected_option_ids || '[]'),
      options: q.all('SELECT id, teks_opsi, is_correct FROM question_options WHERE question_id = ? ORDER BY urutan', a.question_id),
    }));
    return ok(res, { summary: s, answers });
  }

  const scope = examScopeSql(user);
  const where = ["es.status <> 'in_progress'", 'e.deleted_at IS NULL', scope.sql];
  const params = [...scope.params];
  if (req.query.exam_id) { where.push('es.exam_id = ?'); params.push(parse(zId, req.query.exam_id)); }
  if (req.query.student_id) { where.push('es.student_id = ?'); params.push(parse(zId, req.query.student_id)); }
  ok(res, q.all(`${RESULT_SELECT} WHERE ${where.join(' AND ')} ORDER BY u.nama_lengkap COLLATE NOCASE`, ...params));
}));

function clampGrade(questionId, value) {
  const qu = q.get('SELECT poin FROM questions WHERE id = ?', questionId);
  if (!qu) throw fail(422, 'Soal tidak ditemukan.');
  return Math.max(0, Math.min(qu.poin, Number(value) || 0));
}

function setGrade(sessionId, questionId, poin, graderId) {
  const qu = q.get('SELECT poin FROM questions WHERE id = ?', questionId);
  const isCorrect = poin >= qu.poin && qu.poin > 0 ? 1 : 0;
  q.run(
    `INSERT INTO answers (session_id, question_id, is_correct, poin_diperoleh, graded_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(session_id, question_id) DO UPDATE SET is_correct = excluded.is_correct,
       poin_diperoleh = excluded.poin_diperoleh, graded_by = excluded.graded_by`,
    sessionId, questionId, isCorrect, poin, graderId);
}

r.put('/sessions/results', requireAuth, requireStaff, handle((req, res) => {
  const body = parse(z.object({
    session_id: zId,
    grades: z.array(z.object({ question_id: zId, poin_diperoleh: z.coerce.number().min(0).max(1000) })).max(300),
  }), req.body);
  const s = q.get('SELECT * FROM exam_sessions WHERE id = ?', body.session_id);
  if (!s) throw fail(404, 'Sesi tidak ditemukan.');
  if (s.status === 'in_progress') throw fail(409, 'Santri masih mengerjakan ujian ini.');
  const exam = requireExamAccess(req.user, s.exam_id, { includeDeleted: true });
  tx(() => {
    for (const g of body.grades) {
      if (!q.get('SELECT 1 FROM questions WHERE id = ? AND exam_id = ?', g.question_id, s.exam_id)) continue;
      setGrade(s.id, g.question_id, clampGrade(g.question_id, g.poin_diperoleh), req.user.id);
    }
    gradeSession(s.id);
  });
  audit(req, 'grade_update', `Mengoreksi nilai ujian ${exam.judul} (sesi #${s.id}).`);
  ok(res, null, 'Nilai disimpan.');
}));

/* ───────────── grading per question ───────────── */

r.get('/sessions/grading', requireAuth, requireStaff, handle((req, res) => {
  const examId = parse(zId, req.query.exam_id);
  const exam = requireExamAccess(req.user, examId);
  sweepExpiredSessions();
  const sessions = q.all(
    `SELECT es.id AS session_id, u.nama_lengkap AS nama, st.nis, c.name AS kelas
       FROM exam_sessions es JOIN students st ON st.id = es.student_id JOIN users u ON u.id = st.user_id
       LEFT JOIN classes c ON c.id = st.class_id
      WHERE es.exam_id = ? AND es.status <> 'in_progress' ORDER BY c.name, u.nama_lengkap COLLATE NOCASE`, examId);
  const soal = q.all("SELECT * FROM questions WHERE exam_id = ? AND tipe IN ('isian','esai') ORDER BY urutan", examId).map((qu) => {
    const jawaban = sessions.map((s) => {
      const a = q.get('SELECT answer_text, poin_diperoleh FROM answers WHERE session_id = ? AND question_id = ?', s.session_id, qu.id);
      const terjawab = String(a?.answer_text ?? '').trim() !== '';
      return {
        session_id: s.session_id, nama: s.nama, nis: s.nis, kelas: s.kelas,
        jawaban: a?.answer_text ?? '', terjawab,
        poin: a?.poin_diperoleh ?? null,
        dinilai: a?.poin_diperoleh !== null && a?.poin_diperoleh !== undefined,
      };
    });
    return {
      id: qu.id, urutan: qu.urutan, tipe: qu.tipe, pertanyaan: qu.pertanyaan, gambar: qu.gambar,
      kunci: qu.kunci_text, max_poin: qu.poin,
      manual: qu.tipe === 'esai' || !String(qu.kunci_text ?? '').trim(),
      belum_dinilai: jawaban.filter((j) => !j.dinilai).length,
      jawaban,
    };
  });
  ok(res, { exam: { id: exam.id, judul: exam.judul, mapel: exam.mapel, tipe: exam.tipe, praktek: isPraktek(exam) }, soal });
}));

r.post('/sessions/grading', requireAuth, requireStaff, handle((req, res) => {
  const body = parse(z.object({
    exam_id: zId, question_id: zId,
    grades: z.array(z.object({ session_id: zId, poin: z.coerce.number().min(0).max(1000) })).max(2000),
  }), req.body);
  const exam = requireExamAccess(req.user, body.exam_id);
  if (!q.get('SELECT 1 FROM questions WHERE id = ? AND exam_id = ?', body.question_id, exam.id)) throw fail(404, 'Soal tidak ditemukan.');
  tx(() => {
    for (const g of body.grades) {
      const s = q.get("SELECT id FROM exam_sessions WHERE id = ? AND exam_id = ? AND status <> 'in_progress'", g.session_id, exam.id);
      if (!s) continue;
      setGrade(s.id, body.question_id, clampGrade(body.question_id, g.poin), req.user.id);
      gradeSession(s.id);
    }
  });
  audit(req, 'grade_update', `Mengoreksi ${body.grades.length} jawaban ujian ${exam.judul}.`);
  ok(res, null, 'Nilai disimpan.');
}));

/* ───────────── praktek (IT) ───────────── */

function praktekPeserta(examId) {
  return q.all(`${RESULT_SELECT} WHERE es.exam_id = ? AND es.status <> 'in_progress' ORDER BY c.name, u.nama_lengkap COLLATE NOCASE`, examId);
}

r.get('/sessions/praktek', requireAuth, requireStaff, handle((req, res) => {
  const exam = requireExamAccess(req.user, parse(zId, req.query.exam_id));
  if (!isPraktek(exam)) throw fail(422, 'Ujian ini tidak memiliki nilai praktek.');
  ok(res, { poin_praktek_maks: exam.poin_praktek_maks, peserta: praktekPeserta(exam.id) });
}));

r.put('/sessions/praktek', requireAuth, requireStaff, handle((req, res) => {
  const body = parse(z.object({
    exam_id: zId,
    poin_praktek_maks: z.coerce.number().min(0).max(1000),
    nilai: z.array(z.object({ session_id: zId, poin_praktek: z.coerce.number().min(0).max(1000).nullable() })).max(2000),
  }), req.body);
  const exam = requireExamAccess(req.user, body.exam_id);
  if (!isPraktek(exam)) throw fail(422, 'Ujian ini tidak memiliki nilai praktek.');
  tx(() => {
    q.run('UPDATE exams SET poin_praktek_maks = ? WHERE id = ?', body.poin_praktek_maks, exam.id);
    for (const n of body.nilai) {
      if (n.poin_praktek !== null && n.poin_praktek > body.poin_praktek_maks) throw fail(422, `Nilai praktek maksimal ${body.poin_praktek_maks}.`);
      q.run('UPDATE exam_sessions SET poin_praktek = ? WHERE id = ? AND exam_id = ?', n.poin_praktek, n.session_id, exam.id);
    }
    for (const s of q.all("SELECT id FROM exam_sessions WHERE exam_id = ? AND status <> 'in_progress'", exam.id)) gradeSession(s.id);
  });
  audit(req, 'grade_update', `Menyimpan nilai praktek ujian ${exam.judul}.`);
  ok(res, { peserta: praktekPeserta(exam.id) }, 'Nilai praktek disimpan.');
}));

export { examEnded };
export default r;
