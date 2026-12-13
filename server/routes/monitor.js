import { Router } from 'express';
import { z } from 'zod';
import { q, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { isManager, requireAuth, requireStaff } from '../lib/auth.js';
import {
  examScopeSql, getExam, isAnswered, questionCounts, remainingSeconds, requireExamAccess, sweepExpiredSessions,
} from '../lib/exams.js';
import { fail, handle, ok, parse, zId } from '../lib/http.js';
import { addDays, examWindow, sqlNow, sqlToMs, todayLocal } from '../lib/time.js';

const r = Router();

/** Exams that belong on the monitor: activated, not deleted, scheduled within the last 7 days or later. */
function monitorExams(user, classId = null) {
  const scope = examScopeSql(user);
  const params = [...scope.params, addDays(todayLocal(), -7)];
  let sql = `SELECT e.id FROM exams e WHERE ${scope.sql} AND e.deleted_at IS NULL AND e.status IN ('aktif','selesai')
               AND (e.tanggal IS NULL OR e.tanggal >= ?)`;
  if (classId) { sql += ' AND e.id IN (SELECT exam_id FROM exam_classes WHERE class_id = ?)'; params.push(classId); }
  return q.all(`${sql} ORDER BY e.tanggal, e.jam_mulai`, ...params).map(({ id }) => getExam(id));
}

function examPhase(exam, now = Date.now()) {
  const w = examWindow(exam);
  const ended = exam.status === 'selesai' || (w && now > w.end);
  const notStarted = !!w && now < w.start;
  return { berakhir: !!ended, belum_mulai: !ended && notStarted, berlangsung: !ended && !notStarted };
}

function examCard(exam) {
  const counts = questionCounts(exam.id);
  return {
    id: exam.id, mapel: exam.mapel, judul: exam.judul, tipe: exam.tipe, tanggal: exam.tanggal,
    jam_mulai: exam.jam_mulai, jam_selesai: exam.jam_selesai, durasi: exam.durasi,
    total_soal: counts.total, ...examPhase(exam),
  };
}

/** One row per (exam, student) with live status. */
function studentRows(exam, classIds, user) {
  const phase = examPhase(exam);
  const totalSoal = questionCounts(exam.id).total;
  const questions = q.all('SELECT id, tipe FROM questions WHERE exam_id = ?', exam.id);
  const students = q.all(
    `SELECT st.id AS student_id, st.nis, u.id AS user_id, u.nama_lengkap AS nama, u.status AS user_status, c.name AS kelas
       FROM students st JOIN users u ON u.id = st.user_id LEFT JOIN classes c ON c.id = st.class_id
      WHERE st.class_id IN (${classIds.map(() => '?').join(',') || 'NULL'})`, ...classIds);
  return students.map((st) => {
    const s = q.get('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?', exam.id, st.student_id);
    const v = q.get(
      'SELECT COUNT(*) AS n, (SELECT description FROM violations WHERE exam_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1) AS last FROM violations WHERE exam_id = ? AND user_id = ?',
      exam.id, st.user_id, exam.id, st.user_id);
    let terjawab = 0;
    if (s) {
      const answers = new Map(q.all('SELECT * FROM answers WHERE session_id = ?', s.id).map((a) => [a.question_id, a]));
      terjawab = questions.filter((qu) => isAnswered(qu, answers.get(qu.id))).length;
    }
    let status = 'belum_mulai';
    if (st.user_status === 'suspended') status = 'tersuspend';
    else if (s?.status === 'in_progress') status = 'mengerjakan';
    else if (s) status = 'selesai';
    return {
      exam_id: exam.id, student_id: st.student_id, user_id: st.user_id, nama: st.nama, nis: st.nis, kelas: st.kelas,
      mapel: exam.mapel, status, session_status: s?.status ?? null,
      terjawab, total_soal: totalSoal,
      sisa_detik: s?.status === 'in_progress' ? remainingSeconds(s) : null,
      menunggu_masuk: s?.status === 'in_progress' && !s.deadline_at,
      tambahan_menit: s?.tambahan_menit ?? 0,
      pelanggaran: v.n, pelanggaran_terakhir: v.last,
      exam_aktif: exam.status === 'aktif', berakhir: phase.berakhir,
      can_manage: isManager(user.role),
    };
  });
}

r.get('/exams/monitor', requireAuth, requireStaff, handle((req, res) => {
  const user = req.user;
  sweepExpiredSessions();

  if (req.query.exam_id) {
    const exam = requireExamAccess(user, parse(zId, req.query.exam_id));
    const classIds = q.all('SELECT class_id FROM exam_classes WHERE exam_id = ?', exam.id).map((x) => x.class_id);
    return ok(res, { ujian: [examCard(exam)], santri: studentRows(exam, classIds, user) });
  }

  if (req.query.class_id) {
    const classId = parse(zId, req.query.class_id);
    const exams = monitorExams(user, classId);
    const semua = exams.flatMap((e) => studentRows(e, [classId], user));
    // Primary row per student: the exam they are working on, else a running one, else the latest.
    const pickRank = (row) => {
      const ex = exams.find((e) => e.id === row.exam_id);
      const ph = examPhase(ex);
      if (row.status === 'mengerjakan' || row.status === 'tersuspend') return 0;
      if (ph.berlangsung && row.status === 'belum_mulai') return 1;
      if (ph.berlangsung) return 2;
      return 3;
    };
    const byStudent = new Map();
    for (const row of semua) {
      const cur = byStudent.get(row.student_id);
      if (!cur || pickRank(row) < pickRank(cur)) byStudent.set(row.student_id, row);
    }
    const santri = [...byStudent.values()].map((row) => ({
      ...row,
      belum_ujian: semua.filter((x) => x.student_id === row.student_id && !x.session_status && x.exam_id !== row.exam_id).map((x) => x.mapel),
    }));
    return ok(res, { ujian: exams.map(examCard), santri, semua });
  }

  // Overview: classes that have exams on the monitor.
  const exams = monitorExams(user);
  const kelas = new Map();
  for (const e of exams) {
    const ph = examPhase(e);
    for (const c of q.all('SELECT c.id, c.name FROM exam_classes ec JOIN classes c ON c.id = ec.class_id WHERE ec.exam_id = ?', e.id)) {
      const k = kelas.get(c.id) || { id: c.id, name: c.name, berlangsung: false, sudah_mulai: false, semua_berakhir: true };
      k.berlangsung ||= ph.berlangsung;
      k.sudah_mulai ||= !ph.belum_mulai;
      k.semua_berakhir &&= ph.berakhir;
      kelas.set(c.id, k);
    }
  }
  ok(res, { kelas: [...kelas.values()].sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true })) });
}));

r.post('/exams/monitor', requireAuth, requireStaff, handle((req, res) => {
  const body = parse(z.object({
    action: z.enum(['add_time', 'reopen', 'open_late']),
    exam_id: zId, student_id: zId,
    menit: z.coerce.number().int().min(1).max(180),
  }), req.body);
  const exam = requireExamAccess(req.user, body.exam_id);
  if (exam.status !== 'aktif') throw fail(409, 'Ujian sudah ditutup.');
  const st = q.get(
    `SELECT st.id, st.user_id, u.nama_lengkap, u.status FROM students st JOIN users u ON u.id = st.user_id
      WHERE st.id = ? AND st.class_id IN (SELECT class_id FROM exam_classes WHERE exam_id = ?)`, body.student_id, exam.id);
  if (!st) throw fail(404, 'Santri tidak terdaftar pada ujian ini.');
  if (st.status === 'suspended' && !isManager(req.user.role)) throw fail(403, 'Santri tersuspend. Hubungi admin untuk mengaktifkan.');

  const message = tx(() => {
    const s = q.get('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?', exam.id, st.id);
    if (body.action === 'add_time') {
      if (!s || s.status !== 'in_progress') throw fail(409, 'Santri tidak sedang mengerjakan ujian.');
      if (s.deadline_at) {
        const base = Math.max(sqlToMs(s.deadline_at), Date.now());
        q.run('UPDATE exam_sessions SET deadline_at = ?, tambahan_menit = tambahan_menit + ? WHERE id = ?', sqlNow(base + body.menit * 60_000), body.menit, s.id);
      } else {
        q.run('UPDATE exam_sessions SET pending_minutes = COALESCE(pending_minutes, 0) + ?, tambahan_menit = tambahan_menit + ? WHERE id = ?', body.menit, body.menit, s.id);
      }
      return `waktu ditambah ${body.menit} menit.`;
    }
    if (body.action === 'reopen') {
      if (!s || s.status === 'in_progress') throw fail(409, 'Ujian santri ini tidak dalam keadaan selesai.');
      q.run("UPDATE exam_sessions SET status = 'in_progress', submitted_at = NULL, deadline_at = NULL, pending_minutes = ? WHERE id = ?", body.menit, s.id);
    } else {
      if (s) throw fail(409, 'Santri sudah pernah memulai ujian ini.');
      q.run("INSERT INTO exam_sessions (exam_id, student_id, status, pending_minutes) VALUES (?, ?, 'in_progress', ?)", exam.id, st.id, body.menit);
    }
    if (st.status === 'suspended') q.run("UPDATE users SET status = 'active' WHERE id = ?", st.user_id);
    return `ujian dibuka ${body.menit} menit${st.status === 'suspended' ? ' dan akun diaktifkan kembali' : ''}.`;
  });
  audit(req, 'exam_update', `${st.nama_lengkap} — ${exam.judul}: ${message}`);
  ok(res, null, message.charAt(0).toUpperCase() + message.slice(1));
}));

export default r;
