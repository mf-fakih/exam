import crypto from 'node:crypto';
import { config } from '../config.js';
import { q } from '../db.js';
import { fail } from './http.js';
import { sqlNow } from './time.js';

export const ROLES = ['super_admin', 'admin', 'guru', 'santri'];
export const isStaff = (role) => ['super_admin', 'admin', 'guru'].includes(role);
export const isManager = (role) => ['super_admin', 'admin'].includes(role);

export const COOKIE_NAME = 'cbt_session';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function cookieOptions() {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionTtlHours * 3600 * 1000,
  };
}

/** Create a server-side session and set the opaque token cookie (only its hash is stored). */
export function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = sqlNow(Date.now() + config.sessionTtlHours * 3600 * 1000);
  q.run(
    'INSERT INTO auth_sessions (token_hash, user_id, ip, user_agent, expires_at) VALUES (?, ?, ?, ?, ?)',
    sha256(token), userId, req.ip ?? null, String(req.get('user-agent') || '').slice(0, 300), expires,
  );
  res.cookie(COOKIE_NAME, token, cookieOptions());
}

export function endSession(req, res) {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) q.run('DELETE FROM auth_sessions WHERE token_hash = ?', sha256(token));
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
}

/** Revoke every session of a user (e.g. after a password reset or deletion). */
export function revokeUserSessions(userId, exceptReq = null) {
  const keep = exceptReq?.cookies?.[COOKIE_NAME];
  if (keep) q.run('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash <> ?', userId, sha256(keep));
  else q.run('DELETE FROM auth_sessions WHERE user_id = ?', userId);
}

/** Minimal cookie parser (avoids an extra dependency). */
export function cookieParser(req, _res, next) {
  const header = req.headers.cookie;
  req.cookies = {};
  if (header) {
    for (const part of header.split(';')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      const k = part.slice(0, i).trim();
      try { req.cookies[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore malformed */ }
    }
  }
  next();
}

export function loadUserRow(id) {
  const user = q.get('SELECT * FROM users WHERE id = ?', id);
  if (!user) return null;
  user.roles = q.all('SELECT role FROM user_roles WHERE user_id = ?', id).map((r) => r.role)
    .sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b));
  const student = q.get(
    `SELECT s.id AS student_id, s.nis, s.nisn, s.class_id, c.name AS kelas
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.user_id = ?`, id);
  const teacher = q.get('SELECT id AS teacher_id, nip FROM teachers WHERE user_id = ?', id);
  user.student_id = student?.student_id ?? null;
  user.nis = student?.nis ?? null;
  user.nisn = student?.nisn ?? null;
  user.class_id = student?.class_id ?? null;
  user.kelas = student?.kelas ?? null;
  user.teacher_id = teacher?.teacher_id ?? null;
  user.nip = teacher?.nip ?? null;
  return user;
}

/** Shape returned by /auth/me (never includes the password hash). */
export function publicUser(u) {
  const totalViolations = q.get('SELECT COUNT(*) AS n FROM violations WHERE user_id = ?', u.id).n;
  return {
    user: {
      id: u.id,
      username: u.username,
      email: u.email,
      role: u.role,
      roles: u.roles,
      primary_role: u.primary_role,
      status: u.status,
      nama_lengkap: u.nama_lengkap,
      nama_panggilan: u.nama_panggilan,
      avatar: u.avatar,
      must_change_password: !!u.must_change_password,
    },
    profile: {
      nis: u.nis, nisn: u.nisn, kelas: u.kelas, class_id: u.class_id,
      student_id: u.student_id, teacher_id: u.teacher_id, nip: u.nip,
      total_violations: totalViolations,
    },
  };
}

/** Resolve the session cookie into req.user (or leave it undefined). */
export function sessionMiddleware(req, _res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return next();
  const row = q.get('SELECT user_id, expires_at FROM auth_sessions WHERE token_hash = ?', sha256(token));
  if (!row) return next();
  if (row.expires_at < sqlNow()) {
    q.run('DELETE FROM auth_sessions WHERE token_hash = ?', sha256(token));
    return next();
  }
  const user = loadUserRow(row.user_id);
  if (user) {
    req.user = user;
    q.run('UPDATE users SET last_seen_at = ? WHERE id = ?', sqlNow(), user.id);
  }
  next();
}

/** Require a logged-in user. Users that must change their password may only reach the auth endpoints. */
export function requireAuth(req, _res, next) {
  if (!req.user) return next(fail(401, 'Unauthorized'));
  if (req.user.must_change_password && !req.path.startsWith('/auth/')) {
    return next(fail(403, 'Anda wajib mengganti password terlebih dahulu.', { must_change_password: true }));
  }
  next();
}

/** Restrict a route to some roles (checked against the *active* role). */
export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(fail(401, 'Unauthorized'));
  if (!roles.includes(req.user.role)) return next(fail(403, 'Anda tidak memiliki akses ke fitur ini.'));
  next();
};
export const requireStaff = requireRole('super_admin', 'admin', 'guru');
export const requireManager = requireRole('super_admin', 'admin');
