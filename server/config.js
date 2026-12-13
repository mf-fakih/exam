import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;

const isProd = env.NODE_ENV === 'production';

export const config = {
  root,
  isProd,
  port: Number(env.PORT) || 3000,
  host: env.HOST || '127.0.0.1',
  dbFile: path.resolve(root, env.DB_FILE || 'data/cbt.sqlite'),
  uploadDir: path.resolve(root, env.UPLOAD_DIR || 'data/uploads'),
  timezone: env.APP_TZ || 'Asia/Jakarta',
  sessionTtlHours: Number(env.SESSION_TTL_HOURS) || 12,
  // Cookies are marked Secure in production (behind HTTPS). Override with COOKIE_SECURE=false only for local HTTP tests.
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd,
  // Comma separated list of origins allowed to make state-changing requests (CSRF defence).
  allowedOrigins: (env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000')
    .split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: env.TRUST_PROXY === 'true',
  defaultPasswordSantri: env.DEFAULT_PASSWORD_SANTRI || '123',
  defaultPasswordStaff: env.DEFAULT_PASSWORD_STAFF || 'GuruCBT2026!',
};
