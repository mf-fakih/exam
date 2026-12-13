import { q, tx } from '../db.js';
import { fail } from './http.js';
import { isManager } from './auth.js';
import { examWindow, sqlNow, sqlToMs } from './time.js';

/** Grace period (seconds) after the deadline during which answers are still accepted (network lag). */
export const GRACE_SECONDS = 90;

const EXAM_SELECT = `
  SELECT e.*, s.name AS mapel, s.kode AS kode,
         t.user_id AS pengampu_user_id, tu.nama_lengkap AS nama_pengampu,
         sem.name AS semester_name
    FROM exams e
    JOIN subjects s ON s.id = e.subject_id
    LEFT JOIN teachers t ON t.id = e.teacher_id
    LEFT JOIN users tu ON tu.id = t.user_id
    LEFT JOIN semesters sem ON sem.id = e.semester_id`;

export function getExam(id, { includeDeleted = false } = {}) {
  const exam = q.get(`${EXAM_SELECT} WHERE e.id = ?`, id);
  if (!exam || (!includeDeleted && exam.deleted_at)) return null;
  return exam;
}

export function examClasses(examId) {
  return q.all(
    `SELECT c.id, c.name FROM exam_classes ec JOIN classes c ON c.id = ec.class_id
      WHERE ec.exam_id = ? ORDER BY c.name`, examId);
}

export function teacherSubjectIds(teacherId) {
  if (!teacherId) return [];
  return q.all('SELECT subject_id FROM teacher_subjects WHERE teacher_id = ?', teacherId).map((r) => r.subject_id);
}

/** Can this staff user manage the exam? Admins: all. Guru: pengampu, creator, or teaches the subject. */
export function canAccessExam(user, exam) {
  if (!exam) return false;
  if (isManager(user.role)) return true;
  if (user.role !== 'guru') return false;
  if (exam.teacher_id && exam.teacher_id === user.teacher_id) return true;
  if (exam.created_by === user.id) return true;
  return teacherSubjectIds(user.teacher_id).includes(exam.subject_id);
}

export function requireExamAccess(user, examId, opts) {
  const exam = getExam(examId, opts);
  if (!exam) throw fail(404, 'Ujian tidak ditemukan.');
  if (!canAccessExam(user, exam)) throw fail(403, 'Anda tidak memiliki akses ke ujian ini.');
  return exam;
}

/** SQL fragment + params restricting exams (alias e) to those a staff user may access. */
export function examScopeSql(user) {
  if (isManager(user.role)) return { sql: '1=1', params: [] };
  return {
    sql: `(e.teacher_id = ? OR e.created_by = ? OR e.subject_id IN (SELECT subject_id FROM teacher_subjects WHERE teacher_id = ?))`,
    params: [user.teacher_id ?? -1, user.id, user.teacher_id ?? -1],
  };
}

export function questionCounts(examId) {
  const r = q.get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN tipe IN ('pg','pg-kompleks') THEN 1 ELSE 0 END) AS pg,
            SUM(CASE WHEN tipe IN ('isian','esai') THEN 1 ELSE 0 END) AS esai,
            COALESCE(SUM(poin), 0) AS poin
       FROM questions WHERE exam_id = ?`, examId);
  return { total: r.total || 0, pg: r.pg || 0, esai: r.esai || 0, poin: r.poin || 0 };
}

export function timing(exam, now = Date.now()) {
  const w = examWindow(exam);
  if (!w) return { detik_menuju_mulai: null, detik_menuju_selesai: null };
  return {
    detik_menuju_mulai: Math.round((w.start - now) / 1000),
    detik_menuju_selesai: Math.round((w.end - now) / 1000),
  };
}

/** Exam is "over" when closed manually or its schedule has passed. */
export function examEnded(exam, now = Date.now()) {
  if (exam.status === 'selesai') return true;
  const w = examWindow(exam);
  return !!w && now > w.end;
}

export const isPraktek = (exam) => String(exam.kode || '').trim().toUpperCase() === 'IT';

/** Base fields shared by the staff and student exam listings. */
export function decorateExam(exam, now = Date.now()) {
  const classes = examClasses(exam.id);
  const counts = questionCounts(exam.id);
  return {
    id: exam.id,
    judul: exam.judul,
    mapel: exam.mapel,
    kode: exam.kode,
    subject_id: exam.subject_id,
    tipe: exam.tipe,
    kelas: classes.map((c) => c.name).join(', '),
    class_ids: classes.map((c) => c.id),
    tanggal: exam.tanggal,
    jam_mulai: exam.jam_mulai,
    jam_selesai: exam.jam_selesai,
    durasi: exam.durasi,
    kkm: exam.kkm,
    status: exam.status,
    semester: exam.semester_name === 'Genap' ? 2 : 1,
    total_soal: counts.total,
    jumlah_soal: counts.total,
    jumlah_pg: counts.pg,
    jumlah_esai: counts.esai,
    poin_praktek_maks: exam.poin_praktek_maks,
    praktek: isPraktek(exam),
    ...timing(exam, now),
  };
}

/* ───────────────────────── Sessions & grading ───────────────────────── */

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

function parseIds(json) {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : [];
  } catch {
    return [];
  }
}

export function isAnswered(question, answer) {
  if (!answer) return false;
  if (question.tipe === 'pg' || question.tipe === 'pg-kompleks') return parseIds(answer.selected_option_ids).length > 0;
  return String(answer.answer_text ?? '').trim() !== '';
}

/**
 * (Re)grade a session. Objective questions are scored automatically unless a teacher already
 * overrode them (graded_by set). Essays stay NULL until graded. Updates totals on the session row.
 */
export function gradeSession(sessionId) {
  return tx(() => {
    const session = q.get('SELECT * FROM exam_sessions WHERE id = ?', sessionId);
    if (!session) return null;
    const exam = getExam(session.exam_id, { includeDeleted: true });
    const questions = q.all('SELECT * FROM questions WHERE exam_id = ? ORDER BY urutan', session.exam_id);
    let poinPilgan = 0, poinEssai = 0, maxPoin = 0, benar = 0, salah = 0, kosong = 0, pending = false;

    for (const qu of questions) {
      maxPoin += qu.poin;
      let ans = q.get('SELECT * FROM answers WHERE session_id = ? AND question_id = ?', sessionId, qu.id);
      const answered = isAnswered(qu, ans);
      let isCorrect = ans?.is_correct ?? null;
      let poin = ans?.poin_diperoleh ?? null;
      const manual = !!ans?.graded_by;

      if (!answered) {
        isCorrect = 0; poin = manual ? poin ?? 0 : 0;
      } else if (!manual) {
        if (qu.tipe === 'pg' || qu.tipe === 'pg-kompleks') {
          const correct = q.all('SELECT id FROM question_options WHERE question_id = ? AND is_correct = 1', qu.id).map((r) => r.id).sort();
          const chosen = [...new Set(parseIds(ans.selected_option_ids))].sort();
          isCorrect = correct.length > 0 && correct.length === chosen.length && correct.every((v, i) => v === chosen[i]) ? 1 : 0;
          poin = isCorrect ? qu.poin : 0;
        } else if (qu.tipe === 'isian' && String(qu.kunci_text ?? '').trim() !== '') {
          const keys = String(qu.kunci_text).split(';').map(norm).filter(Boolean);
          isCorrect = keys.includes(norm(ans.answer_text)) ? 1 : 0;
          poin = isCorrect ? qu.poin : 0;
        } else {
          isCorrect = null; poin = null; // needs manual grading
        }
      }

      if (ans) {
        q.run('UPDATE answers SET is_correct = ?, poin_diperoleh = ? WHERE id = ?', isCorrect, poin, ans.id);
      } else {
        q.run('INSERT INTO answers (session_id, question_id, is_correct, poin_diperoleh) VALUES (?, ?, 0, 0)', sessionId, qu.id);
      }

      if (poin === null) pending = true;
      const p = Number(poin) || 0;
      if (qu.tipe === 'pg' || qu.tipe === 'pg-kompleks') poinPilgan += p; else poinEssai += p;
      if (!answered) kosong++;
      else if (isCorrect === 1) benar++;
      else if (isCorrect === 0) salah++;
    }

    const praktekMax = exam && isPraktek(exam) ? Number(exam.poin_praktek_maks) || 0 : 0;
    maxPoin += praktekMax;
    const praktek = praktekMax > 0 ? Number(session.poin_praktek) || 0 : 0;
    const total = poinPilgan + poinEssai + praktek;
    const nilai = maxPoin > 0 ? Math.round((total / maxPoin) * 10000) / 100 : 0;
    const status = session.status === 'in_progress' ? 'in_progress' : pending ? 'submitted' : 'graded';

    q.run(
      `UPDATE exam_sessions SET poin_pilgan = ?, poin_essai = ?, total_poin = ?, max_poin = ?, nilai = ?,
              jumlah_benar = ?, jumlah_salah = ?, jumlah_kosong = ?, status = ? WHERE id = ?`,
      poinPilgan, poinEssai, total, maxPoin, nilai, benar, salah, kosong, status, sessionId,
    );
    return q.get('SELECT * FROM exam_sessions WHERE id = ?', sessionId);
  });
}

/** Mark an in-progress session as submitted and grade it. Idempotent. */
export function finalizeSession(sessionId) {
  return tx(() => {
    const s = q.get('SELECT * FROM exam_sessions WHERE id = ?', sessionId);
    if (!s) return null;
    if (s.status === 'in_progress') {
      q.run("UPDATE exam_sessions SET status = 'submitted', submitted_at = ?, pending_minutes = NULL WHERE id = ?", sqlNow(), sessionId);
    }
    return gradeSession(sessionId);
  });
}

/** Auto-submit sessions whose deadline (plus grace) has passed. Cheap; called from hot endpoints. */
export function sweepExpiredSessions() {
  const cutoff = sqlNow(Date.now() - GRACE_SECONDS * 1000);
  const expired = q.all("SELECT id FROM exam_sessions WHERE status = 'in_progress' AND deadline_at IS NOT NULL AND deadline_at < ?", cutoff);
  for (const { id } of expired) finalizeSession(id);
  return expired.length;
}

export function remainingSeconds(session, now = Date.now()) {
  if (!session?.deadline_at) return null;
  return Math.max(0, Math.round((sqlToMs(session.deadline_at) - now) / 1000));
}

/** Number of answers that still need manual grading for an exam. */
export function perluKoreksi(examId) {
  return q.get(
    `SELECT COUNT(*) AS n FROM answers a JOIN exam_sessions s ON s.id = a.session_id
      WHERE s.exam_id = ? AND s.status <> 'in_progress' AND a.poin_diperoleh IS NULL`, examId).n;
}

export function jumlahPeserta(examId) {
  return q.get('SELECT COUNT(*) AS n FROM exam_sessions WHERE exam_id = ?', examId).n;
}

/** Student-side visibility: exam is published (aktif/selesai), not deleted and targets the student's class. */
export function studentCanSeeExam(user, exam) {
  if (!exam || exam.deleted_at || exam.status === 'draft' || !user.class_id) return false;
  return !!q.get('SELECT 1 FROM exam_classes WHERE exam_id = ? AND class_id = ?', exam.id, user.class_id);
}
