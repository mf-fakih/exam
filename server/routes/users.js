import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { q, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import {
  ROLES, isManager, requireAuth, requireManager, requireStaff, revokeUserSessions,
} from '../lib/auth.js';
import { fail, handle, ok, parse, zId } from '../lib/http.js';
import { hashPassword } from '../lib/password.js';
import { sqlNow, sqlToMs } from '../lib/time.js';
import { imageUpload, removeUpload, saveImage } from '../lib/upload.js';

const r = Router();
const ONLINE_WINDOW_MS = 2 * 60 * 1000;

/** Super admin manages everyone; admin manages guru/santri accounts only. */
function canManageUser(actor, target) {
  if (actor.role === 'super_admin') return true;
  if (actor.role !== 'admin') return false;
  return !target.roles.some((x) => x === 'admin' || x === 'super_admin');
}

function listUsers(actor, roleFilter) {
  const params = [];
  let where = '1=1';
  if (roleFilter) {
    where = 'u.id IN (SELECT user_id FROM user_roles WHERE role = ?)';
    params.push(roleFilter);
  }
  const rows = q.all(
    `SELECT u.id, u.username, u.email, u.nama_lengkap, u.nama_panggilan, u.role, u.primary_role, u.status, u.avatar,
            u.must_change_password, u.reset_requested_at, u.last_login_at, u.last_seen_at,
            s.id AS student_id, s.nis, s.nisn, s.class_id, c.name AS kelas,
            t.id AS teacher_id, t.nip,
            (SELECT GROUP_CONCAT(role) FROM user_roles WHERE user_id = u.id) AS roles_csv,
            (SELECT COUNT(*) FROM exam_sessions es WHERE es.student_id = s.id AND es.status = 'in_progress'
               AND (es.deadline_at IS NULL OR es.deadline_at > ?)) AS ujian_berjalan
       FROM users u
       LEFT JOIN students s ON s.user_id = u.id
       LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN teachers t ON t.user_id = u.id
      WHERE ${where}
      ORDER BY u.nama_lengkap COLLATE NOCASE`, sqlNow(), ...params);

  const subjectsByTeacher = new Map();
  for (const ts of q.all('SELECT ts.teacher_id, s.id, s.name FROM teacher_subjects ts JOIN subjects s ON s.id = ts.subject_id ORDER BY s.name')) {
    if (!subjectsByTeacher.has(ts.teacher_id)) subjectsByTeacher.set(ts.teacher_id, []);
    subjectsByTeacher.get(ts.teacher_id).push(ts);
  }
  const now = Date.now();
  return rows.map((u) => {
    const roles = (u.roles_csv || u.role).split(',').sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b));
    const subs = subjectsByTeacher.get(u.teacher_id) || [];
    const target = { roles };
    return {
      id: u.id,
      username: u.username,
      email: u.email,
      nama_lengkap: u.nama_lengkap,
      nama_panggilan: u.nama_panggilan,
      role: u.primary_role,
      roles,
      status: u.status === 'suspended' ? 'suspended' : u.ujian_berjalan > 0 ? 'in_progress' : 'active',
      avatar: u.avatar,
      must_change_password: !!u.must_change_password,
      reset_requested_at: u.reset_requested_at,
      last_login_at: u.last_login_at ? new Date(sqlToMs(u.last_login_at)).toISOString() : null,
      is_online: !!u.last_seen_at && now - sqlToMs(u.last_seen_at) < ONLINE_WINDOW_MS,
      student_id: u.student_id,
      nis: u.nis,
      nisn: u.nisn,
      class_id: u.class_id,
      kelas: u.kelas,
      teacher_id: u.teacher_id,
      nip: u.nip,
      subject_ids: subs.map((s) => s.id),
      mapel_diampu: subs.map((s) => s.name).join(', '),
      can_manage: canManageUser(actor, target),
    };
  });
}

r.get('/users/manage', requireAuth, requireStaff, handle((req, res) => {
  const role = req.query.role ? parse(z.enum(ROLES), req.query.role) : null;
  // Guru may only browse santri (Santri & Guru page); managers see everyone.
  if (!isManager(req.user.role) && role !== 'santri') throw fail(403, 'Anda tidak memiliki akses ke data ini.');
  ok(res, listUsers(req.user, role));
}));

/* ───────────── create / update helpers ───────────── */

const userSchema = z.object({
  roles: z.array(z.enum(ROLES)).min(1).optional(),
  role: z.enum(ROLES).optional(),
  primary_role: z.enum(ROLES).optional(),
  nama_lengkap: z.string().trim().min(1, 'nama lengkap wajib diisi').max(120),
  nama_panggilan: z.string().trim().max(60).optional(),
  email: z.union([z.string().trim().email('email tidak valid').max(150), z.literal('')]).optional(),
  username: z.string().trim().max(60).regex(/^[a-zA-Z0-9._@-]*$/, 'username hanya huruf, angka, titik, minus, underscore').optional(),
  password: z.string().max(200).optional(),
  nis: z.string().trim().max(30).optional(),
  nisn: z.string().trim().max(30).optional(),
  class_id: z.union([zId, z.literal(''), z.null()]).optional(),
  nip: z.string().trim().max(40).optional(),
  subject_ids: z.array(zId).max(100).optional(),
  status: z.enum(['active', 'suspended']).optional(),
});

function uniqueUsername(base) {
  let name = String(base || 'user').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'user';
  let candidate = name, i = 1;
  while (q.get('SELECT 1 FROM users WHERE username = ?', candidate)) candidate = `${name}${++i}`;
  return candidate;
}

function assertGrantable(actor, roles) {
  if (actor.role !== 'super_admin' && roles.some((x) => x === 'admin' || x === 'super_admin')) {
    throw fail(403, 'Admin hanya dapat memberikan role Guru dan Santri.');
  }
}

function setRoles(userId, roles) {
  q.run('DELETE FROM user_roles WHERE user_id = ?', userId);
  for (const role of roles) q.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', userId, role);
}

function upsertProfiles(userId, roles, data, actor) {
  if (roles.includes('santri')) {
    const existing = q.get('SELECT id FROM students WHERE user_id = ?', userId);
    const classId = data.class_id === '' || data.class_id == null ? null : data.class_id;
    if (classId && !q.get('SELECT 1 FROM classes WHERE id = ?', classId)) throw fail(422, 'Kelas tidak ditemukan.');
    if (existing) {
      q.run('UPDATE students SET nis = ?, nisn = ?, class_id = ? WHERE id = ?', data.nis || null, data.nisn || null, classId, existing.id);
    } else {
      q.run('INSERT INTO students (user_id, nis, nisn, class_id) VALUES (?, ?, ?, ?)', userId, data.nis || null, data.nisn || null, classId);
    }
  }
  if (roles.includes('guru')) {
    let teacher = q.get('SELECT id FROM teachers WHERE user_id = ?', userId);
    if (!teacher) {
      q.run('INSERT INTO teachers (user_id, nip) VALUES (?, ?)', userId, data.nip || null);
      teacher = q.get('SELECT id FROM teachers WHERE user_id = ?', userId);
    } else if (isManager(actor.role) && data.nip !== undefined) {
      q.run('UPDATE teachers SET nip = ? WHERE id = ?', data.nip || null, teacher.id);
    }
    if (isManager(actor.role) && Array.isArray(data.subject_ids)) setTeacherSubjects(teacher.id, data.subject_ids);
  }
}

function setTeacherSubjects(teacherId, subjectIds) {
  q.run('DELETE FROM teacher_subjects WHERE teacher_id = ?', teacherId);
  for (const sid of [...new Set(subjectIds)]) {
    if (q.get('SELECT 1 FROM subjects WHERE id = ?', sid)) q.run('INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)', teacherId, sid);
  }
}

function loadTargetRoles(id) {
  const user = q.get('SELECT * FROM users WHERE id = ?', id);
  if (!user) throw fail(404, 'User tidak ditemukan.');
  user.roles = q.all('SELECT role FROM user_roles WHERE user_id = ?', id).map((x) => x.role);
  return user;
}

/* ───────────── routes ───────────── */

r.post('/users/manage', requireAuth, requireManager, handle(async (req, res) => {
  const data = parse(userSchema, req.body);
  const roles = [...new Set(data.roles ?? [data.role ?? 'santri'])].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b));
  assertGrantable(req.user, roles);
  const primary = data.primary_role && roles.includes(data.primary_role) ? data.primary_role : roles[0];
  if (!data.email && !roles.includes('santri')) throw fail(422, 'Email wajib diisi untuk akun selain santri.');
  if (roles.includes('santri') && !data.nis && !data.email && !data.username) throw fail(422, 'Isi NIS, email, atau username santri.');

  const isSantriOnly = roles.length === 1 && roles[0] === 'santri';
  const password = data.password || (isSantriOnly ? config.defaultPasswordSantri : config.defaultPasswordStaff);
  if (data.password && data.password.length < 3) throw fail(422, 'Password minimal 3 karakter.');
  const username = data.username
    ? (q.get('SELECT 1 FROM users WHERE username = ?', data.username) ? (() => { throw fail(409, 'Username sudah dipakai.'); })() : data.username)
    : uniqueUsername(data.nis || (data.email ? data.email.split('@')[0] : data.nama_lengkap.split(/\s+/)[0]));
  if (data.email && q.get('SELECT 1 FROM users WHERE email = ?', data.email)) throw fail(409, 'Email sudah dipakai.');
  if (data.nis && q.get('SELECT 1 FROM students WHERE nis = ?', data.nis)) throw fail(409, 'NIS sudah dipakai.');

  const hash = await hashPassword(password);
  const id = tx(() => {
    const info = q.run(
      `INSERT INTO users (username, email, password_hash, nama_lengkap, nama_panggilan, role, primary_role, must_change_password)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      username, data.email || null, hash, data.nama_lengkap, data.nama_panggilan || null, primary, primary,
      isSantriOnly ? 0 : data.password ? 0 : 1,
    );
    const uid = Number(info.lastInsertRowid);
    setRoles(uid, roles);
    upsertProfiles(uid, roles, data, req.user);
    return uid;
  });
  audit(req, 'user_create', `Menambah user ${data.nama_lengkap} (${roles.join(', ')}).`);
  ok(res, { id, username }, 'User ditambahkan.', 201);
}));

const actionSchema = z.object({
  action: z.enum(['unsuspend_student', 'update_subjects', 'dismiss_reset_request', 'require_password_change', 'bulk_status']).optional(),
  id: zId.optional(),
  ids: z.array(zId).max(1000).optional(),
});

r.put('/users/manage', requireAuth, requireStaff, handle(async (req, res) => {
  const { action, id, ids } = parse(actionSchema, req.body);
  const actor = req.user;

  if (action === 'unsuspend_student') {
    if (!isManager(actor.role)) throw fail(403, 'Hanya admin yang dapat mengaktifkan kembali santri.');
    const target = loadTargetRoles(id);
    if (!canManageUser(actor, target)) throw fail(403, 'Anda tidak dapat mengelola user ini.');
    q.run("UPDATE users SET status = 'active', updated_at = datetime('now') WHERE id = ?", id);
    audit(req, 'user_unsuspend', `Mengaktifkan kembali ${target.nama_lengkap}.`);
    return ok(res, null, `${target.nama_lengkap} diaktifkan kembali.`);
  }

  if (!isManager(actor.role)) throw fail(403, 'Anda tidak memiliki akses ke fitur ini.');

  if (action === 'update_subjects') {
    const { subject_ids } = parse(z.object({ subject_ids: z.array(zId).max(100) }), req.body);
    const teacher = q.get('SELECT t.id, u.nama_lengkap FROM teachers t JOIN users u ON u.id = t.user_id WHERE u.id = ?', id);
    if (!teacher) throw fail(404, 'Guru tidak ditemukan.');
    tx(() => setTeacherSubjects(teacher.id, subject_ids));
    audit(req, 'user_update', `Mengatur mapel ${teacher.nama_lengkap}.`);
    return ok(res, null, 'Mapel guru disimpan.');
  }

  if (action === 'dismiss_reset_request') {
    const target = loadTargetRoles(id);
    if (!canManageUser(actor, target)) throw fail(403, 'Anda tidak dapat mengelola user ini.');
    q.run('UPDATE users SET reset_requested_at = NULL WHERE id = ?', id);
    audit(req, 'password_reset_dismiss', `Mengabaikan permintaan reset password ${target.nama_lengkap}.`);
    return ok(res, null, 'Permintaan diabaikan.');
  }

  if (action === 'require_password_change' || action === 'bulk_status') {
    const status = action === 'bulk_status' ? parse(z.object({ status: z.enum(['active', 'suspended']) }), req.body).status : null;
    const targets = (ids || []).filter((x) => x !== actor.id).map(loadTargetRoles).filter((t) => canManageUser(actor, t));
    tx(() => {
      for (const t of targets) {
        if (status) q.run("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?", status, t.id);
        else q.run('UPDATE users SET must_change_password = 1 WHERE id = ?', t.id);
        if (status === 'suspended') revokeUserSessions(t.id);
      }
    });
    audit(req, status ? 'user_bulk_status' : 'user_require_password_change',
      status ? `Mengubah status ${targets.length} user menjadi ${status}.` : `Mewajibkan ${targets.length} user mengganti password.`);
    return ok(res, { updated: targets.length }, 'Perubahan disimpan.');
  }

  // Plain update of one user.
  const data = parse(userSchema.partial().extend({ nama_lengkap: z.string().trim().min(1).max(120).optional() }), req.body);
  const target = loadTargetRoles(id);
  const isSelf = target.id === actor.id;
  if (!isSelf && !canManageUser(actor, target)) throw fail(403, 'Anda tidak dapat mengelola user ini.');

  let roles = target.roles;
  let primary = target.primary_role;
  if (data.roles) {
    roles = [...new Set(data.roles)].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b));
    const added = roles.filter((x) => !target.roles.includes(x));
    const removed = target.roles.filter((x) => !roles.includes(x));
    assertGrantable(actor, [...added, ...removed]);
    // Nobody can strip their own management role.
    if (isSelf && removed.some((x) => x === 'admin' || x === 'super_admin')) throw fail(403, 'Anda tidak dapat mencabut role admin milik sendiri.');
    primary = data.primary_role && roles.includes(data.primary_role) ? data.primary_role : roles.includes(primary) ? primary : roles[0];
  }
  if (data.email && q.get('SELECT 1 FROM users WHERE email = ? AND id <> ?', data.email, id)) throw fail(409, 'Email sudah dipakai.');
  if (data.nis && q.get('SELECT 1 FROM students WHERE nis = ? AND user_id <> ?', data.nis, id)) throw fail(409, 'NIS sudah dipakai.');
  if (data.password && data.password.length < 3) throw fail(422, 'Password minimal 3 karakter.');
  const hash = data.password ? await hashPassword(data.password) : null;

  tx(() => {
    q.run(
      `UPDATE users SET nama_lengkap = COALESCE(?, nama_lengkap), nama_panggilan = COALESCE(?, nama_panggilan),
              email = CASE WHEN ? THEN ? ELSE email END, primary_role = ?,
              role = CASE WHEN role IN (${roles.map(() => '?').join(',')}) THEN role ELSE ? END,
              updated_at = datetime('now') WHERE id = ?`,
      data.nama_lengkap ?? null, data.nama_panggilan ?? null,
      data.email !== undefined ? 1 : 0, data.email || null, primary, ...roles, primary, id,
    );
    if (data.roles) setRoles(id, roles);
    if (!isSelf && data.status) q.run('UPDATE users SET status = ? WHERE id = ?', data.status, id);
    if (hash) {
      // Admin-set passwords are temporary for staff; santri may keep theirs.
      const temporary = !isSelf && roles.some((x) => x !== 'santri');
      q.run('UPDATE users SET password_hash = ?, must_change_password = ?, reset_requested_at = NULL WHERE id = ?', hash, temporary ? 1 : 0, id);
    }
    upsertProfiles(id, roles, data, actor);
  });
  if (hash && !isSelf) revokeUserSessions(id);
  if (!isSelf && data.status === 'suspended') revokeUserSessions(id);

  if (data.password && Object.keys(req.body).length <= 2) {
    audit(req, 'password_reset', `Reset password ${target.nama_lengkap}.`);
  } else {
    audit(req, data.roles ? 'user_role_change' : 'user_update', `Mengubah data ${target.nama_lengkap}.`);
  }
  ok(res, null, 'Data user diperbarui.');
}));

r.delete('/users/manage', requireAuth, requireManager, handle((req, res) => {
  const ids = req.query.id ? [parse(zId, req.query.id)] : parse(z.object({ ids: z.array(zId).min(1).max(1000) }), req.body).ids;
  const targets = ids.filter((x) => x !== req.user.id).map(loadTargetRoles).filter((t) => canManageUser(req.user, t));
  if (targets.length === 0) throw fail(403, 'Tidak ada user yang boleh dihapus.');
  tx(() => {
    for (const t of targets) {
      q.run('DELETE FROM users WHERE id = ?', t.id);
      removeUpload(t.avatar);
    }
  });
  audit(req, targets.length > 1 ? 'user_bulk_delete' : 'user_delete',
    targets.length > 1 ? `Menghapus ${targets.length} user.` : `Menghapus user ${targets[0].nama_lengkap}.`);
  ok(res, { deleted: targets.length }, 'User dihapus.');
}));

/* ───────────── import santri ───────────── */

const importRow = z.object({
  nama_lengkap: z.string().trim().max(120).optional().default(''),
  nama_panggilan: z.string().trim().max(60).optional().default(''),
  email: z.string().trim().max(150).optional().default(''),
  nis: z.string().trim().max(30).optional().default(''),
  nisn: z.string().trim().max(30).optional().default(''),
  kelas: z.string().trim().max(50).optional().default(''),
  password: z.string().max(200).optional().default(''),
}).passthrough();

r.post('/users/import', requireAuth, requireManager, handle(async (req, res) => {
  const { rows, dry_run } = parse(z.object({
    rows: z.array(z.record(z.string(), z.any())).min(1, 'file kosong').max(2000, 'maksimal 2000 baris per impor'),
    dry_run: z.boolean().optional().default(false),
  }), req.body);

  const classes = new Map(q.all('SELECT id, name FROM classes').map((c) => [c.name.toLowerCase(), c.id]));
  const seenNis = new Set(), seenEmail = new Set();
  const results = [];
  const toCreate = [];
  rows.forEach((raw, i) => {
    const baris = i + 2; // header is row 1 in Excel
    const parsed = importRow.safeParse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v ?? '')])));
    if (!parsed.success) return results.push({ baris, nama: '', status: 'error', pesan: 'Format baris tidak valid.' });
    const d = parsed.data;
    const errors = [];
    if (!d.nama_lengkap) errors.push('nama_lengkap kosong');
    if (!d.nis) errors.push('nis kosong');
    if (d.email && !z.string().email().safeParse(d.email).success) errors.push('email tidak valid');
    if (d.nis && (seenNis.has(d.nis) || q.get('SELECT 1 FROM students WHERE nis = ?', d.nis))) errors.push(`NIS ${d.nis} sudah terdaftar`);
    if (d.email && (seenEmail.has(d.email.toLowerCase()) || q.get('SELECT 1 FROM users WHERE email = ?', d.email))) errors.push('email sudah dipakai');
    let classId = null;
    if (d.kelas) {
      classId = classes.get(d.kelas.toLowerCase()) ?? null;
      if (!classId) errors.push(`kelas "${d.kelas}" tidak ada di Data Master`);
    }
    if (d.password && d.password.length < 3) errors.push('password minimal 3 karakter');
    seenNis.add(d.nis);
    if (d.email) seenEmail.add(d.email.toLowerCase());
    if (errors.length) return results.push({ baris, nama: d.nama_lengkap, status: 'error', pesan: errors.join('; ') });
    results.push({ baris, nama: d.nama_lengkap, status: 'ok', pesan: d.kelas ? `Kelas ${d.kelas}` : 'Tanpa kelas' });
    toCreate.push({ ...d, classId, baris });
  });

  if (!dry_run && toCreate.length > 0) {
    const hashes = await Promise.all(toCreate.map((d) => hashPassword(d.password || config.defaultPasswordSantri)));
    tx(() => {
      toCreate.forEach((d, idx) => {
        const username = uniqueUsername(d.email ? d.email.split('@')[0] : d.nis);
        const info = q.run(
          `INSERT INTO users (username, email, password_hash, nama_lengkap, nama_panggilan, role, primary_role)
           VALUES (?, ?, ?, ?, ?, 'santri', 'santri')`,
          username, d.email || null, hashes[idx], d.nama_lengkap, d.nama_panggilan || null,
        );
        const uid = Number(info.lastInsertRowid);
        setRoles(uid, ['santri']);
        q.run('INSERT INTO students (user_id, nis, nisn, class_id) VALUES (?, ?, ?, ?)', uid, d.nis, d.nisn || null, d.classId);
        const row = results.find((x) => x.baris === d.baris);
        row.status = 'created';
        row.pesan = `Username: ${username}`;
      });
    });
    audit(req, 'user_import', `Mengimpor ${toCreate.length} santri dari Excel.`);
  }

  const summary = { total: rows.length, valid: toCreate.length, error: rows.length - toCreate.length };
  ok(res, { results, summary }, dry_run ? 'Pemeriksaan selesai.' : `${toCreate.length} santri berhasil diimpor.`);
}));

r.get('/users/violations', requireAuth, requireStaff, handle((req, res) => {
  const userId = parse(zId, req.query.user_id);
  const rows = q.all(
    `SELECT v.id, v.violation_type, v.description, v.created_at, e.judul, s.name AS mapel, e.tipe
       FROM violations v LEFT JOIN exams e ON e.id = v.exam_id LEFT JOIN subjects s ON s.id = e.subject_id
      WHERE v.user_id = ? ORDER BY v.created_at DESC`, userId);
  ok(res, rows.map((v) => ({
    id: v.id,
    jenis: v.description || v.violation_type,
    kode: v.violation_type,
    tanggal: new Date(sqlToMs(v.created_at)).toLocaleString('id-ID', { timeZone: config.timezone, dateStyle: 'medium', timeStyle: 'short' }),
    ujian: v.judul ? [v.mapel, v.tipe].filter(Boolean).join(' · ') : '-',
  })));
}));

r.post('/users/upload_avatar', requireAuth, imageUpload('avatar', 2), handle((req, res) => {
  const url = saveImage(req.file, 'avatars', ['jpg', 'png', 'webp']);
  const old = q.get('SELECT avatar FROM users WHERE id = ?', req.user.id)?.avatar;
  q.run("UPDATE users SET avatar = ?, updated_at = datetime('now') WHERE id = ?", url, req.user.id);
  removeUpload(old);
  ok(res, { avatar: url }, 'Foto profil diperbarui.');
}));

export default r;
