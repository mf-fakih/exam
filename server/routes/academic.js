import { Router } from 'express';
import { z } from 'zod';
import { q, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { isManager, requireAuth, requireManager, requireStaff } from '../lib/auth.js';
import { fail, handle, ok, parse, zId } from '../lib/http.js';

const r = Router();

const romanValue = (name) => {
  const map = { I: 1, V: 5, X: 10 };
  const t = String(name).trim().split(/\s+/)[0].toUpperCase();
  if (/^[IVX]+$/.test(t)) return [...t].reduce((acc, ch, i, arr) => (map[ch] < (map[arr[i + 1]] || 0) ? acc - map[ch] : acc + map[ch]), 0);
  return Number.parseInt(t, 10) || 99;
};

function loadMaster(user, allSubjects) {
  let subjects = q.all('SELECT id, kode, name FROM subjects ORDER BY name');
  // Guru only sees the subjects they teach (unless the page explicitly needs all of them).
  if (user.role === 'guru' && !allSubjects) {
    const mine = new Set(q.all('SELECT subject_id FROM teacher_subjects WHERE teacher_id = ?', user.teacher_id ?? -1).map((x) => x.subject_id));
    if (mine.size > 0) subjects = subjects.filter((s) => mine.has(s.id));
  }
  const classes = q.all('SELECT id, tingkat, name FROM classes')
    .sort((a, b) => romanValue(a.tingkat) - romanValue(b.tingkat) || a.name.localeCompare(b.name, 'id', { numeric: true }));
  const teachersSql = `SELECT t.id, u.nama_lengkap, u.id AS user_id FROM teachers t JOIN users u ON u.id = t.user_id
                        JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'guru' ORDER BY u.nama_lengkap`;
  const teachers = isManager(user.role) ? q.all(teachersSql) : q.all(teachersSql).filter((t) => t.user_id === user.id);
  return {
    subjects,
    classes,
    teachers,
    academic_years: q.all('SELECT id, name, is_active FROM academic_years ORDER BY name DESC'),
    semesters: q.all('SELECT id, academic_year_id, name, is_active FROM semesters ORDER BY academic_year_id DESC, name'),
  };
}

r.get('/academic/master', requireAuth, requireStaff, handle((req, res) => {
  ok(res, loadMaster(req.user, req.query.all_subjects === '1'));
}));

const schemas = {
  subject: z.object({ kode: z.string().trim().min(1).max(20), name: z.string().trim().min(1).max(100) }),
  class: z.object({ tingkat: z.string().trim().min(1).max(20), name: z.string().trim().min(1).max(50) }),
  academic_year: z.object({
    name: z.string().trim().regex(/^\d{4}\/\d{4}$/, 'format tahun ajaran 2026/2027'),
    is_active: z.coerce.number().int().min(0).max(1).default(0),
  }),
  semester: z.object({
    academic_year_id: zId,
    name: z.enum(['Ganjil', 'Genap']),
    is_active: z.coerce.number().int().min(0).max(1).default(0),
  }),
};
const tables = { subject: 'subjects', class: 'classes', academic_year: 'academic_years', semester: 'semesters' };
const labels = { subject: 'mata pelajaran', class: 'kelas', academic_year: 'tahun ajaran', semester: 'semester' };

function save(req, res, isUpdate) {
  const { type } = parse(z.object({ type: z.enum(['subject', 'class', 'academic_year', 'semester']) }), req.body);
  const data = parse(schemas[type], req.body);
  const id = isUpdate ? parse(z.object({ id: zId }), req.body).id : null;
  const table = tables[type];
  const cols = Object.keys(data);

  tx(() => {
    // Only one active academic year / semester at a time.
    if (data.is_active === 1) q.run(`UPDATE ${table} SET is_active = 0`);
    if (isUpdate) {
      const exists = q.get(`SELECT id FROM ${table} WHERE id = ?`, id);
      if (!exists) throw fail(404, 'Data tidak ditemukan.');
      q.run(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...cols.map((c) => data[c]), id);
    } else {
      q.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => data[c]));
    }
  });
  audit(req, 'master_change', `${isUpdate ? 'Mengubah' : 'Menambah'} ${labels[type]} "${data.name ?? data.kode}".`);
  ok(res, loadMaster(req.user, true), 'Data tersimpan.');
}

r.post('/academic/master', requireAuth, requireManager, handle((req, res) => save(req, res, false)));
r.put('/academic/master', requireAuth, requireManager, handle((req, res) => save(req, res, true)));

r.delete('/academic/master', requireAuth, requireManager, handle((req, res) => {
  const { type, id } = parse(z.object({ type: z.enum(['subject', 'class', 'academic_year', 'semester']), id: zId }), req.body);
  const table = tables[type];
  const row = q.get(`SELECT * FROM ${table} WHERE id = ?`, id);
  if (!row) throw fail(404, 'Data tidak ditemukan.');
  if (type === 'subject' && q.get('SELECT 1 FROM exams WHERE subject_id = ?', id)) {
    throw fail(409, 'Mata pelajaran masih dipakai oleh ujian, tidak bisa dihapus.');
  }
  q.run(`DELETE FROM ${table} WHERE id = ?`, id);
  audit(req, 'master_change', `Menghapus ${labels[type]} "${row.name ?? row.kode}".`);
  ok(res, null, 'Data dihapus.');
}));

export default r;
