/** Deletes the SQLite database + uploads and recreates it with seed data. Development only. */
import fs from 'node:fs';
import { config } from '../config.js';

if (config.isProd && process.argv[2] !== '--force') {
  console.error('[reset] refusing to reset a production database (pass --force if you really mean it).');
  process.exit(1);
}
for (const f of [config.dbFile, `${config.dbFile}-wal`, `${config.dbFile}-shm`]) fs.rmSync(f, { force: true });
fs.rmSync(config.uploadDir, { recursive: true, force: true });
console.log('[reset] database removed, seeding...');
await import('./seed.js');
