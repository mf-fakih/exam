-- CBT schema (SQLite). Every table uses INTEGER PRIMARY KEY ids, explicit FKs and CHECK constraints.

CREATE TABLE users (
  id                    INTEGER PRIMARY KEY,
  username              TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  email                 TEXT    UNIQUE COLLATE NOCASE,
  password_hash         TEXT    NOT NULL,
  nama_lengkap          TEXT    NOT NULL,
  nama_panggilan        TEXT,
  role                  TEXT    NOT NULL CHECK (role IN ('super_admin','admin','guru','santri')), -- active role
  primary_role          TEXT    NOT NULL CHECK (primary_role IN ('super_admin','admin','guru','santri')),
  status                TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  avatar                TEXT,
  must_change_password  INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
  reset_requested_at    TEXT,
  last_login_at         TEXT,
  last_seen_at          TEXT,
  created_at            TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role    TEXT    NOT NULL CHECK (role IN ('super_admin','admin','guru','santri')),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE auth_sessions (
  id          INTEGER PRIMARY KEY,
  token_hash  TEXT    NOT NULL UNIQUE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip          TEXT,
  user_agent  TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  expires_at  TEXT    NOT NULL
);
CREATE INDEX idx_auth_sessions_user ON auth_sessions(user_id);

CREATE TABLE classes (
  id       INTEGER PRIMARY KEY,
  tingkat  TEXT NOT NULL,
  name     TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE subjects (
  id    INTEGER PRIMARY KEY,
  kode  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name  TEXT NOT NULL
);

CREATE TABLE academic_years (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL UNIQUE,
  is_active  INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1))
);

CREATE TABLE semesters (
  id                INTEGER PRIMARY KEY,
  academic_year_id  INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  name              TEXT    NOT NULL CHECK (name IN ('Ganjil','Genap')),
  is_active         INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1)),
  UNIQUE (academic_year_id, name)
);

CREATE TABLE students (
  id        INTEGER PRIMARY KEY,
  user_id   INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  nis       TEXT    UNIQUE,
  nisn      TEXT,
  class_id  INTEGER REFERENCES classes(id) ON DELETE SET NULL
);
CREATE INDEX idx_students_class ON students(class_id);

CREATE TABLE teachers (
  id       INTEGER PRIMARY KEY,
  user_id  INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  nip      TEXT
);

CREATE TABLE teacher_subjects (
  teacher_id  INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  subject_id  INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (teacher_id, subject_id)
);

CREATE TABLE exams (
  id                 INTEGER PRIMARY KEY,
  judul              TEXT    NOT NULL,
  subject_id         INTEGER NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  teacher_id         INTEGER REFERENCES teachers(id) ON DELETE SET NULL, -- guru pengampu
  created_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  semester_id        INTEGER REFERENCES semesters(id) ON DELETE SET NULL,
  tipe               TEXT    NOT NULL DEFAULT 'STS' CHECK (tipe IN ('STS','SAS','UH')),
  tanggal            TEXT,               -- YYYY-MM-DD (wall clock in APP_TZ)
  jam_mulai          TEXT,               -- HH:MM
  jam_selesai        TEXT,               -- HH:MM
  durasi             INTEGER NOT NULL DEFAULT 90 CHECK (durasi BETWEEN 1 AND 600),
  kkm                INTEGER NOT NULL DEFAULT 75 CHECK (kkm BETWEEN 0 AND 100),
  status             TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','aktif','selesai')),
  poin_praktek_maks  REAL    NOT NULL DEFAULT 0,
  deleted_at         TEXT,
  created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_exams_status ON exams(status, deleted_at);
CREATE INDEX idx_exams_teacher ON exams(teacher_id);

CREATE TABLE exam_classes (
  exam_id   INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  class_id  INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (exam_id, class_id)
);
CREATE INDEX idx_exam_classes_class ON exam_classes(class_id);

CREATE TABLE questions (
  id          INTEGER PRIMARY KEY,
  exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  urutan      INTEGER NOT NULL,
  tipe        TEXT    NOT NULL CHECK (tipe IN ('pg','pg-kompleks','isian','esai')),
  pertanyaan  TEXT    NOT NULL,
  gambar      TEXT,
  kunci_text  TEXT,   -- isian: accepted answers separated by ';' ; esai: grading guideline
  poin        REAL    NOT NULL DEFAULT 1 CHECK (poin >= 0)
);
CREATE INDEX idx_questions_exam ON questions(exam_id, urutan);

CREATE TABLE question_options (
  id           INTEGER PRIMARY KEY,
  question_id  INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  urutan       INTEGER NOT NULL,
  teks_opsi    TEXT    NOT NULL,
  is_correct   INTEGER NOT NULL DEFAULT 0 CHECK (is_correct IN (0,1))
);
CREATE INDEX idx_options_question ON question_options(question_id, urutan);

CREATE TABLE exam_sessions (
  id                INTEGER PRIMARY KEY,
  exam_id           INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id        INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status            TEXT    NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted','graded')),
  started_at        TEXT,
  deadline_at       TEXT,               -- UTC ISO; NULL = clock starts when the student enters
  pending_minutes   INTEGER,            -- minutes granted by reopen/open_late, applied on next entry
  tambahan_menit    INTEGER NOT NULL DEFAULT 0,
  submitted_at      TEXT,
  poin_pilgan       REAL    NOT NULL DEFAULT 0,
  poin_essai        REAL    NOT NULL DEFAULT 0,
  poin_praktek      REAL,
  total_poin        REAL    NOT NULL DEFAULT 0,
  max_poin          REAL    NOT NULL DEFAULT 0,
  nilai             REAL    NOT NULL DEFAULT 0,  -- 0..100
  jumlah_benar      INTEGER NOT NULL DEFAULT 0,
  jumlah_salah      INTEGER NOT NULL DEFAULT 0,
  jumlah_kosong     INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (exam_id, student_id)
);
CREATE INDEX idx_sessions_student ON exam_sessions(student_id);

CREATE TABLE answers (
  id                   INTEGER PRIMARY KEY,
  session_id           INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  question_id          INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_option_ids  TEXT,          -- JSON array of option ids
  answer_text          TEXT,
  is_correct           INTEGER,       -- NULL = not graded yet
  poin_diperoleh       REAL,          -- NULL = not graded yet
  graded_by            INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (session_id, question_id)
);

CREATE TABLE violations (
  id              INTEGER PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id         INTEGER REFERENCES exams(id) ON DELETE SET NULL,
  session_id      INTEGER REFERENCES exam_sessions(id) ON DELETE SET NULL,
  violation_type  TEXT    NOT NULL,
  description     TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_violations_user ON violations(user_id);
CREATE INDEX idx_violations_exam ON violations(exam_id);

CREATE TABLE audit_logs (
  id           INTEGER PRIMARY KEY,
  actor_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action       TEXT    NOT NULL,
  description  TEXT    NOT NULL,
  ip           TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
CREATE INDEX idx_audit_action ON audit_logs(action);
