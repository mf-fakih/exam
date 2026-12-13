import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { config } from './config.js';
import { migrate } from './db.js';
import { cookieParser, sessionMiddleware } from './lib/auth.js';
import { errorMiddleware, fail } from './lib/http.js';
import authRoutes from './routes/auth.js';
import academicRoutes from './routes/academic.js';
import userRoutes from './routes/users.js';
import examRoutes from './routes/exams.js';
import sessionRoutes from './routes/sessions.js';
import monitorRoutes from './routes/monitor.js';
import adminRoutes from './routes/admin.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://api.fontshare.com'],
        'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdn.fontshare.com'],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'connect-src': ["'self'"],
        'frame-ancestors': ["'none'"],
        'object-src': ["'none'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: config.isProd,
  }));

  const api = express.Router();
  api.use(rateLimit({
    windowMs: 60 * 1000,
    limit: 600,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Terlalu banyak permintaan. Coba lagi sebentar.', data: null },
  }));
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '2mb' }));
  api.use(cookieParser);

  // CSRF defence: state-changing requests must come from an allowed origin and use JSON/multipart.
  api.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.path === '/auth/offline') return next(); // sendBeacon (text/plain), only marks the user offline
    const origin = req.get('origin') || (req.get('referer') ? new URL(req.get('referer')).origin : null);
    const selfOrigin = `${req.protocol}://${req.get('host')}`;
    if (origin && origin !== selfOrigin && !config.allowedOrigins.includes(origin)) {
      return next(fail(403, 'Permintaan ditolak (origin tidak diizinkan).'));
    }
    const type = req.get('content-type') || '';
    if (req.headers['content-length'] !== '0' && type && !/^(application\/json|multipart\/form-data)/i.test(type)) {
      return next(fail(415, 'Content-Type tidak didukung.'));
    }
    next();
  });
  api.get('/health', (_req, res) => res.json({ success: true, message: 'OK', data: { uptime: Math.round(process.uptime()) } }));
  api.use(sessionMiddleware);

  for (const routes of [authRoutes, academicRoutes, userRoutes, examRoutes, sessionRoutes, monitorRoutes, adminRoutes]) {
    api.use(routes);
  }
  api.use((_req, _res, next) => next(fail(404, 'Endpoint tidak ditemukan.')));
  api.use(errorMiddleware);
  app.use('/cbt-api', api);

  // User uploads: images only, never executed or sniffed.
  app.use('/uploads', express.static(config.uploadDir, {
    fallthrough: false,
    index: false,
    dotfiles: 'deny',
    setHeaders: (res) => {
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'none'; sandbox");
      res.set('Cache-Control', 'public, max-age=604800, immutable');
    },
  }));

  // Production: serve the built SPA.
  const dist = path.join(config.root, 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1y', setHeaders: (res, file) => {
      if (file.endsWith('.html')) res.set('Cache-Control', 'no-cache');
    } }));
    app.get(/^(?!\/cbt-api|\/uploads).*/, (_req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    if (err?.status === 404 || err?.statusCode === 404) return res.status(404).send('Not found');
    console.error('[server]', err);
    res.status(500).send('Internal Server Error');
  });
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ran = migrate();
  if (ran.length) console.log(`[db] applied migrations: ${ran.join(', ')}`);
  const app = createApp();
  app.listen(config.port, config.host, () => {
    console.log(`[cbt] API listening on http://${config.host}:${config.port} (db: ${path.relative(config.root, config.dbFile)})`);
  });
}
