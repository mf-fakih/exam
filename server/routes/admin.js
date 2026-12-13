import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { isManager, requireAuth, requireRole, requireStaff } from '../lib/auth.js';
import { examScopeSql, sweepExpiredSessions } from '../lib/exams.js';
import { handle, ok, parse } from '../lib/http.js';
import { addDays, examWindow, sqlToMs, todayLocal, zonedToEpoch } from '../lib/time.js';

const r = Router();

r.get('/admin/summary', requireAuth, requireStaff, handle((req, res) => {
  const user = req.user;
  sweepExpiredSessions();
  const scope = examScopeSql(user);
  const exams = q.all(
    `SELECT e.id, e.status, e.tanggal, e.jam_mulai, e.jam_selesai,
            (SELECT COUNT(*) FROM questions WHERE exam_id = e.id) AS jumlah_soal
       FROM exams e WHERE ${scope.sql} AND e.deleted_at IS NULL`, ...scope.params);
  const now = Date.now();
  const ids = exams.map((e) => e.id);
  const inIds = ids.length ? ids.join(',') : 'NULL'; // integers from the DB, safe to inline

  const perluKoreksi = q.get(
    `SELECT COUNT(*) AS n FROM answers a JOIN exam_sessions s ON s.id = a.session_id
      WHERE s.exam_id IN (${inIds}) AND s.status <> 'in_progress' AND a.poin_diperoleh IS NULL`).n;
  const berlangsung = exams.filter((e) => {
    if (e.status !== 'aktif') return false;
    const w = examWindow(e);
    return !w || (now >= w.start && now <= w.end);
  }).length;
  const todayStart = new Date(zonedToEpoch(todayLocal(), '00:00')).toISOString().replace('T', ' ').slice(0, 19);

  ok(res, {
    total_ujian: exams.length,
    ujian_berlangsung: berlangsung,
    perlu_koreksi: perluKoreksi,
    santri_suspend: q.get(`SELECT COUNT(*) AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'santri' WHERE u.status = 'suspended'`).n,
    reset_password: isManager(user.role) ? q.get('SELECT COUNT(*) AS n FROM users WHERE reset_requested_at IS NOT NULL').n : 0,
    pelanggaran_hari_ini: q.get(`SELECT COUNT(*) AS n FROM violations WHERE created_at >= ? AND (exam_id IN (${inIds}) OR ?)`, todayStart, isManager(user.role) ? 1 : 0).n,
    draft_siap_aktivasi: exams.filter((e) => e.status === 'draft' && e.jumlah_soal > 0).length,
    draft_tanpa_soal: exams.filter((e) => e.status === 'draft' && e.jumlah_soal === 0).length,
    bisa_kelola_akun: isManager(user.role),
  });
}));

const ACTION_PREFIX = ['', 'login', 'user_', 'role_', 'password', 'exam_', 'question', 'grade_', 'master_'];

r.get('/audit/list', requireAuth, requireRole('super_admin'), handle((req, res) => {
  const f = parse(z.object({
    q: z.string().trim().max(100).optional().default(''),
    action: z.enum(ACTION_PREFIX).optional().default(''),
    from: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional().default(''),
    to: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional().default(''),
    page: z.coerce.number().int().min(1).max(100000).optional().default(1),
  }), req.query);
  const where = ['1=1'];
  const params = [];
  if (f.q) {
    where.push("(l.description LIKE ? ESCAPE '\\' OR u.nama_lengkap LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')");
    const like = `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    params.push(like, like, like);
  }
  if (f.action) {
    // "question" also covers "questions_save".
    where.push('l.action LIKE ?');
    params.push(`${f.action}%`);
  }
  const toUtc = (date, time) => new Date(zonedToEpoch(date, time)).toISOString().replace('T', ' ').slice(0, 19);
  if (f.from) { where.push('l.created_at >= ?'); params.push(toUtc(f.from, '00:00')); }
  if (f.to) { where.push('l.created_at < ?'); params.push(toUtc(addDays(f.to, 1), '00:00')); }
  const PER = 25;
  const total = q.get(`SELECT COUNT(*) AS n FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id WHERE ${where.join(' AND ')}`, ...params).n;
  const totalPages = Math.max(1, Math.ceil(total / PER));
  const page = Math.min(f.page, totalPages);
  const rows = q.all(
    `SELECT l.id, l.action, l.description, l.ip, l.created_at, u.nama_lengkap, u.username
       FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
      WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ? OFFSET ?`, ...params, PER, (page - 1) * PER);
  ok(res, {
    rows: rows.map((x) => ({
      id: x.id, action: x.action, description: x.description, ip: x.ip,
      created_at: new Date(sqlToMs(x.created_at)).toISOString(),
      actor: x.username ? { nama: x.nama_lengkap, username: x.username } : null,
    })),
    page, total, total_pages: totalPages,
  });
}));

export default r;
