import { q } from '../db.js';

/** Append an entry to the activity log. Never throws (logging must not break the request). */
export function audit(req, action, description) {
  try {
    q.run(
      'INSERT INTO audit_logs (actor_id, action, description, ip) VALUES (?, ?, ?, ?)',
      req?.user?.id ?? null,
      action,
      String(description).slice(0, 1000),
      req?.ip ?? null,
    );
  } catch (err) {
    console.error('[audit] failed', err);
  }
}
