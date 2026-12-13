import { z } from 'zod';

/** Error that is safe to show to the client. Anything else becomes a generic 500. */
export class ApiError extends Error {
  constructor(status, message, data = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export const fail = (status, message, data) => new ApiError(status, message, data);

/** Uniform response envelope used by the frontend: { success, message, data }. */
export function ok(res, data = null, message = 'OK', status = 200) {
  res.status(status).json({ success: true, message, data });
}

/** Wrap a route handler so thrown errors / rejected promises reach the error middleware. */
export const handle = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res, next);
    if (out && typeof out.then === 'function') out.catch(next);
  } catch (err) {
    next(err);
  }
};

/** Validate `input` with a zod schema; throws a 422 ApiError listing the first problem. */
export function parse(schema, input) {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
    throw new ApiError(422, `Data tidak valid — ${where}${issue.message}`);
  }
  return result.data;
}

// Reusable zod pieces
export const zId = z.coerce.number().int().positive();
export const zOptId = z.union([zId, z.literal(''), z.null()]).optional().transform((v) => (v === '' || v == null ? null : v));
export const zText = (max = 255) => z.string().trim().max(max);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'format tanggal YYYY-MM-DD');
export const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'format jam HH:MM').transform((v) => v.slice(0, 5));

export function errorMiddleware(err, req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ success: false, message: err.message, data: err.data });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Format JSON tidak valid.', data: null });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Data yang dikirim terlalu besar.', data: null });
  }
  if (err?.name === 'MulterError') {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran file terlalu besar.' : 'Upload file gagal.';
    return res.status(400).json({ success: false, message: msg, data: null });
  }
  if (err?.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint failed/.test(err.message)) {
    const field = err.message.split('.').pop();
    return res.status(409).json({ success: false, message: `Data duplikat: ${field} sudah dipakai.`, data: null });
  }
  // Never leak internals to the client.
  console.error('[api error]', req.method, req.originalUrl, err);
  res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server.', data: null });
}
