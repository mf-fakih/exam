import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { q } from '../db.js';
import { audit } from '../lib/audit.js';
import {
  endSession, isStaff, loadUserRow, publicUser, requireAuth, revokeUserSessions, startSession,
} from '../lib/auth.js';
import { fail, handle, ok, parse } from '../lib/http.js';
import { dummyVerify, hashPassword, verifyPassword } from '../lib/password.js';
import { sqlNow } from '../lib/time.js';

const r = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.identifier || '').toLowerCase().slice(0, 100)}`,
  message: { success: false, message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.', data: null },
});
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak permintaan. Coba lagi nanti.', data: null },
});

r.post('/auth/login', loginLimiter, handle(async (req, res) => {
  const body = parse(z.object({
    identifier: z.string().trim().min(1, 'wajib diisi').max(150),
    password: z.string().min(1, 'wajib diisi').max(200),
  }), req.body);

  const row = q.get('SELECT id, password_hash FROM users WHERE username = ? OR email = ?', body.identifier, body.identifier);
  const valid = row ? await verifyPassword(body.password, row.password_hash) : await dummyVerify(body.password);
  if (!row || !valid) throw fail(401, 'Email/username atau password salah.');

  const user = loadUserRow(row.id);
  if (user.status === 'suspended') {
    throw fail(403, 'Akun Anda sedang ditangguhkan. Hubungi admin.', { suspended: true });
  }
  // Each login starts in the primary role.
  q.run('UPDATE users SET role = primary_role, last_login_at = ?, last_seen_at = ? WHERE id = ?', sqlNow(), sqlNow(), user.id);
  startSession(req, res, user.id);
  const fresh = loadUserRow(user.id);
  req.user = fresh;
  if (isStaff(fresh.role)) audit(req, 'login', `${fresh.nama_lengkap} login sebagai ${fresh.role}.`);
  ok(res, publicUser(fresh), 'Login berhasil.');
}));

r.post('/auth/logout', handle((req, res) => {
  endSession(req, res);
  ok(res, null, 'Logout berhasil.');
}));

r.get('/auth/me', requireAuthLoose, handle((req, res) => ok(res, publicUser(req.user))));

/** Mark the user offline when the tab closes (sendBeacon → text/plain body, so it is CSRF-exempt and harmless). */
r.post('/auth/offline', handle((req, res) => {
  if (req.user) q.run('UPDATE users SET last_seen_at = NULL WHERE id = ?', req.user.id);
  ok(res);
}));

r.post('/auth/change_password', requireAuthLoose, handle(async (req, res) => {
  const body = parse(z.object({
    old_password: z.string().min(1, 'password lama wajib diisi').max(200),
    new_password: z.string().min(6, 'password baru minimal 6 karakter').max(200),
  }), req.body);
  const row = q.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!(await verifyPassword(body.old_password, row.password_hash))) throw fail(422, 'Password lama salah.');
  if (body.old_password === body.new_password) throw fail(422, 'Password baru harus berbeda dari password lama.');
  q.run(
    "UPDATE users SET password_hash = ?, must_change_password = 0, reset_requested_at = NULL, updated_at = datetime('now') WHERE id = ?",
    await hashPassword(body.new_password), req.user.id,
  );
  revokeUserSessions(req.user.id, req); // log out other devices
  audit(req, 'password_change', `${req.user.nama_lengkap} mengganti password.`);
  ok(res, null, 'Password berhasil diubah.');
}));

r.post('/auth/switch_role', requireAuth, handle((req, res) => {
  const { role } = parse(z.object({ role: z.enum(['super_admin', 'admin', 'guru', 'santri']) }), req.body);
  if (!req.user.roles.includes(role)) throw fail(403, 'Anda tidak memiliki role tersebut.');
  q.run('UPDATE users SET role = ? WHERE id = ?', role, req.user.id);
  const fresh = loadUserRow(req.user.id);
  audit(req, 'role_switch', `${fresh.nama_lengkap} beralih ke role ${role}.`);
  ok(res, publicUser(fresh), `Sekarang masuk sebagai ${role.replace('_', ' ')}.`);
}));

r.post('/auth/forgot_password', forgotLimiter, handle((req, res) => {
  const { identifier } = parse(z.object({ identifier: z.string().trim().min(1, 'wajib diisi').max(150) }), req.body);
  const user = q.get('SELECT id, nama_lengkap FROM users WHERE username = ? OR email = ?', identifier, identifier);
  if (user) {
    q.run('UPDATE users SET reset_requested_at = ? WHERE id = ?', sqlNow(), user.id);
    audit({ ip: req.ip, user: null }, 'password_reset_request', `Permintaan reset password untuk ${user.nama_lengkap}.`);
  }
  // Same answer whether or not the account exists (no user enumeration).
  ok(res, null, 'Permintaan terkirim. Admin akan memberikan password sementara kepada Anda.');
}));

/** Like requireAuth but lets users who must change their password reach /auth/* endpoints. */
function requireAuthLoose(req, _res, next) {
  if (!req.user) return next(fail(401, 'Unauthorized'));
  next();
}

export default r;
