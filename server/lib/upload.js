import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { fail } from './http.js';

/** Detect the real image type from magic bytes (never trust the client-provided mimetype). */
function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.length > 6 && ['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return 'gif';
  return null;
}

export const imageUpload = (field, maxMb) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * 1024 * 1024, files: 1 } }).single(field);

/** Persist an uploaded image under data/uploads/<folder>/ and return its public URL. */
export function saveImage(file, folder, allowed = ['jpg', 'png', 'webp', 'gif']) {
  if (!file) throw fail(422, 'File gambar wajib diunggah.');
  const ext = sniffImage(file.buffer);
  if (!ext || !allowed.includes(ext)) throw fail(422, `Format gambar tidak didukung. Gunakan ${allowed.join(', ').toUpperCase()}.`);
  const dir = path.join(config.uploadDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return `/uploads/${folder}/${name}`;
}

/** Remove a previously uploaded file (only inside the upload dir). */
export function removeUpload(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const target = path.resolve(config.uploadDir, url.slice('/uploads/'.length));
  if (!target.startsWith(config.uploadDir + path.sep)) return;
  fs.rm(target, { force: true }, () => {});
}
