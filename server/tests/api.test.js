/**
 * End-to-end API tests against a throwaway SQLite database.
 * Run with: npm test
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cbt-test-'));
process.env.DB_FILE = path.join(tmp, 'test.sqlite');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';

// Seed in a separate process (the seed script closes its DB handle when done).
execFileSync(process.execPath, ['server/scripts/seed.js'], { env: process.env, stdio: 'ignore' });

const { createApp } = await import('../index.js');
const { db, q } = await import('../db.js');

let server;
let base;

before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/cbt-api`;
});
after(() => {
  server?.close();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Minimal cookie-aware client. */
function client() {
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ...json, headers: res.headers };
  };
  return {
    get: (u, h) => call('GET', u, undefined, h),
    post: (u, b, h) => call('POST', u, b ?? {}, h),
    put: (u, b, h) => call('PUT', u, b ?? {}, h),
    del: (u, b, h) => call('DELETE', u, b, h),
    login: (identifier, password) => call('POST', '/auth/login', { identifier, password }),
  };
}

describe('authentication', () => {
  test('rejects wrong password with a generic message', async () => {
    const c = client();
    const r = await c.login('superadmin', 'wrong-password');
    assert.equal(r.status, 401);
    assert.equal(r.success, false);
    assert.match(r.message, /salah/);
  });

  test('login sets an HttpOnly session cookie and /me never leaks the hash', async () => {
    const c = client();
    const r = await c.login('superadmin', 'SuperAdmin123!');
    assert.equal(r.status, 200);
    assert.equal(r.data.user.role, 'super_admin');
    const me = await c.get('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(JSON.stringify(me).includes('password_hash'), false);
    assert.equal(JSON.stringify(me).includes('scrypt'), false);
    assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
    assert.match(r.headers.get('set-cookie'), /SameSite=Lax/i);
  });

  test('passwords are stored hashed (scrypt), never plaintext', () => {
    const row = q.get("SELECT password_hash FROM users WHERE username = 'superadmin'");
    assert.match(row.password_hash, /^scrypt\$/);
    assert.equal(row.password_hash.includes('SuperAdmin123!'), false);
  });

  test('logout invalidates the session server-side', async () => {
    const c = client();
    await c.login('admin', 'Admin123!');
    assert.equal((await c.get('/auth/me')).status, 200);
    await c.post('/auth/logout');
    assert.equal((await c.get('/auth/me')).status, 401);
  });

  test('unauthenticated API access is rejected', async () => {
    const c = client();
    assert.equal((await c.get('/exams/manage')).status, 401);
    assert.equal((await c.get('/users/manage')).status, 401);
  });

  test('forgot password does not reveal whether an account exists', async () => {
    const c = client();
    const a = await c.post('/auth/forgot_password', { identifier: 'nobody-here' });
    const b = await c.post('/auth/forgot_password', { identifier: 'guru.bin' });
    assert.equal(a.status, 200);
    assert.equal(a.message, b.message);
  });
});

describe('security middleware', () => {
  test('cross-origin state-changing requests are blocked (CSRF)', async () => {
    const c = client();
    await c.login('superadmin', 'SuperAdmin123!');
    const r = await c.post('/academic/master', { type: 'subject', kode: 'XX', name: 'Evil' }, { Origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });

  test('non-JSON bodies are rejected', async () => {
    const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'identifier=a&password=b' });
    assert.equal(res.status, 415);
  });

  test('security headers are set', async () => {
    const res = await fetch(`${base}/auth/me`);
    assert.ok(res.headers.get('content-security-policy'));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('SQL injection in login identifier is harmless', async () => {
    const c = client();
    const r = await c.login("' OR 1=1 --", 'x');
    assert.equal(r.status, 401);
  });

  test('invalid input is rejected with 422', async () => {
    const c = client();
    await c.login('superadmin', 'SuperAdmin123!');
    const r = await c.put('/exams/manage', { id: 1, tanggal: 'not-a-date' });
    assert.equal(r.status, 422);
  });
});

describe('authorization (RBAC)', () => {
  test('santri cannot reach staff endpoints', async () => {
    const c = client();
    await c.login('2026002', 'Santri123');
    for (const url of ['/users/manage?role=santri', '/academic/master', '/exams/monitor', '/admin/summary', '/audit/list']) {
      assert.equal((await c.get(url)).status, 403, url);
    }
  });

  test('guru cannot manage accounts, master data or activate exams', async () => {
    const c = client();
    await c.login('guru.mtk', 'Guru123!');
    assert.equal((await c.get('/users/manage')).status, 403);
    assert.equal((await c.post('/academic/master', { type: 'class', tingkat: '9', name: 'IX Z' })).status, 403);
    assert.equal((await c.put('/exams/manage', { id: 1, status: 'selesai' })).status, 403);
  });

  test("guru cannot open another teacher's exam", async () => {
    const c = client();
    await c.login('guru.mtk', 'Guru123!');
    const bin = q.get("SELECT e.id FROM exams e JOIN subjects s ON s.id = e.subject_id WHERE s.kode = 'BIN'").id;
    assert.equal((await c.get(`/exams/questions?exam_id=${bin}`)).status, 403);
  });

  test('admin cannot grant the admin role or edit a super admin', async () => {
    const c = client();
    await c.login('admin', 'Admin123!');
    const r = await c.post('/users/manage', { roles: ['admin'], nama_lengkap: 'Sneaky', email: 'sneaky@cbt.local' });
    assert.equal(r.status, 403);
    const sa = q.get("SELECT id FROM users WHERE username = 'superadmin'").id;
    assert.equal((await c.put('/users/manage', { id: sa, nama_lengkap: 'Hacked' })).status, 403);
  });

  test('audit log is super-admin only', async () => {
    const a = client();
    await a.login('admin', 'Admin123!');
    assert.equal((await a.get('/audit/list')).status, 403);
    const s = client();
    await s.login('superadmin', 'SuperAdmin123!');
    const r = await s.get('/audit/list');
    assert.equal(r.status, 200);
    assert.ok(r.data.total > 0);
  });
});

describe('exam flow', () => {
  const examId = () => q.get("SELECT e.id FROM exams e JOIN subjects s ON s.id = e.subject_id WHERE s.kode = 'MTK'").id;

  test('student never receives answer keys', async () => {
    const c = client();
    await c.login('2026003', 'Santri123');
    const r = await c.get(`/exams/questions?exam_id=${examId()}`);
    assert.equal(r.status, 200);
    for (const qu of r.data) assert.equal('kunci' in qu, false);
  });

  test('start → answer → submit is graded on the server', async () => {
    const c = client();
    await c.login('2026003', 'Santri123');
    const start = await c.post('/sessions/start', { exam_id: examId() });
    assert.equal(start.status, 200);
    assert.ok(start.data.remaining_seconds > 0);
    const sid = start.data.session_id;
    const qs = (await c.get(`/exams/questions?exam_id=${examId()}`)).data;
    const correct = (qid) => q.all('SELECT id FROM question_options WHERE question_id = ? AND is_correct = 1', qid).map((o) => o.id);
    const answers = qs.map((qu) => {
      if (qu.tipe === 'pg' || qu.tipe === 'pg-kompleks') return { question_id: qu.id, selected_option_ids: correct(qu.id) };
      if (qu.tipe === 'isian') return { question_id: qu.id, answer_text: '  Seratus ' };
      return { question_id: qu.id, answer_text: 'Penjelasan esai' };
    });
    const sub = await c.post('/sessions/submit', { session_id: sid, answers });
    assert.equal(sub.status, 200);
    const s = q.get('SELECT * FROM exam_sessions WHERE id = ?', sid);
    assert.equal(s.status, 'submitted'); // essay still needs manual grading
    assert.equal(s.poin_pilgan, 60);
    assert.equal(s.poin_essai, 20); // isian matched "seratus" case/space-insensitively
    // Cannot start again or keep answering after submitting.
    assert.equal((await c.post('/sessions/start', { exam_id: examId() })).status, 409);
    assert.equal((await c.post('/sessions/save_answer', { session_id: sid, question_id: qs[0].id, selected_option_ids: [] })).status, 409);
  });

  test('teacher grading completes the score', async () => {
    const g = client();
    await g.login('guru.mtk', 'Guru123!');
    const grading = await g.get(`/sessions/grading?exam_id=${examId()}`);
    const essay = grading.data.soal.find((x) => x.tipe === 'esai');
    const pending = essay.jawaban.filter((j) => !j.dinilai);
    assert.ok(pending.length > 0);
    const r = await g.post('/sessions/grading', { exam_id: examId(), question_id: essay.id, grades: pending.map((j) => ({ session_id: j.session_id, poin: 999 })) });
    assert.equal(r.status, 200);
    const s = q.get('SELECT * FROM exam_sessions WHERE id = ?', pending[0].session_id);
    assert.equal(s.status, 'graded');
    assert.equal(s.poin_essai, 40); // 999 clamped to the question max (20)
    assert.equal(s.nilai, 100);
  });

  test('a violation suspends the student and closes the session', async () => {
    const c = client();
    await c.login('2026004', 'Santri123');
    const start = await c.post('/sessions/start', { exam_id: examId() });
    const r = await c.post('/sessions/suspend_and_submit', { session_id: start.data.session_id, violation_type: 'TAB_SWITCH', description: 'pindah tab' });
    assert.equal(r.data.suspended, true);
    const u = q.get("SELECT status FROM users WHERE username = '2026004'");
    assert.equal(u.status, 'suspended');
    assert.equal((await c.post('/sessions/start', { exam_id: examId() })).status, 403);
    // Admin re-activates through the monitor flow.
    const a = client();
    await a.login('admin', 'Admin123!');
    const uid = q.get("SELECT id FROM users WHERE username = '2026004'").id;
    assert.equal((await a.put('/users/manage', { id: uid, action: 'unsuspend_student' })).status, 200);
  });

  test('students cannot touch other students sessions', async () => {
    const c = client();
    await c.login('2026001', 'Santri123');
    const other = q.get("SELECT es.id FROM exam_sessions es JOIN students st ON st.id = es.student_id WHERE st.nis = '2026003'").id;
    assert.equal((await c.post('/sessions/save_answer', { session_id: other, question_id: 1, selected_option_ids: [1] })).status, 404);
    assert.equal((await c.get(`/sessions/time?session_id=${other}`)).status, 404);
  });

  test('questions are locked once students have taken the exam', async () => {
    const g = client();
    await g.login('guru.mtk', 'Guru123!');
    const r = await g.post('/exams/questions', { exam_id: examId(), questions: [] });
    assert.equal(r.status, 409);
  });
});

describe('user management', () => {
  test('admin can create, update and delete a student', async () => {
    const a = client();
    await a.login('admin', 'Admin123!');
    const classId = q.get("SELECT id FROM classes WHERE name = 'X B'").id;
    const created = await a.post('/users/manage', { role: 'santri', nama_lengkap: 'Santri Baru', nis: '2026999', class_id: classId });
    assert.equal(created.status, 201);
    const id = created.data.id;
    const upd = await a.put('/users/manage', { id, nama_lengkap: 'Santri Diubah' });
    assert.equal(upd.status, 200);
    assert.equal(q.get('SELECT nama_lengkap FROM users WHERE id = ?', id).nama_lengkap, 'Santri Diubah');
    assert.equal((await a.del(`/users/manage?id=${id}`)).status, 200);
    assert.equal(q.get('SELECT id FROM users WHERE id = ?', id), undefined);
  });

  test('import validates rows before writing (dry run)', async () => {
    const a = client();
    await a.login('admin', 'Admin123!');
    const rows = [{ nama_lengkap: 'Import Satu', nis: '3000001', kelas: 'X A' }, { nama_lengkap: '', nis: '', kelas: 'Z Z' }];
    const dry = await a.post('/users/import', { rows, dry_run: true });
    assert.equal(dry.data.summary.valid, 1);
    assert.equal(dry.data.summary.error, 1);
    assert.equal(q.get("SELECT 1 AS x FROM students WHERE nis = '3000001'"), undefined);
    const real = await a.post('/users/import', { rows });
    assert.equal(real.status, 200);
    assert.ok(q.get("SELECT 1 AS x FROM students WHERE nis = '3000001'"));
  });

  test('must_change_password blocks the API until the password is changed', async () => {
    const a = client();
    await a.login('superadmin', 'SuperAdmin123!');
    const created = await a.post('/users/manage', { roles: ['guru'], nama_lengkap: 'Guru Baru', email: 'guru.baru@cbt.local' });
    assert.equal(created.status, 201);
    const g = client();
    const login = await g.login(created.data.username, process.env.DEFAULT_PASSWORD_STAFF || 'GuruCBT2026!');
    assert.equal(login.data.user.must_change_password, true);
    assert.equal((await g.get('/exams/manage')).status, 403);
    const ch = await g.post('/auth/change_password', { old_password: process.env.DEFAULT_PASSWORD_STAFF || 'GuruCBT2026!', new_password: 'PasswordBaru1' });
    assert.equal(ch.status, 200);
    assert.equal((await g.get('/exams/manage')).status, 200);
  });
});
