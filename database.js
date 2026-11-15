'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const databasePath = process.env.CLASSFLOW_DB_PATH
  ? path.resolve(process.env.CLASSFLOW_DB_PATH)
  : path.join(dataDir, 'classflow.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
    class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    approved INTEGER NOT NULL DEFAULT 1 CHECK (approved IN (0, 1)),
    student_id TEXT,
    uucms_id TEXT,
    date_of_birth TEXT,
    phone TEXT,
    parent_name TEXT,
    parent_phone TEXT,
    address TEXT,
    pincode TEXT,
    landmark TEXT,
    campus_name TEXT,
    course TEXT,
    year_semester TEXT,
    language TEXT,
    stream TEXT,
    department TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (class_id, name)
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    class_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
    marked_by INTEGER NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (subject_id, student_id, class_date)
  );

  CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    due_at TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id),
    attachment_name TEXT,
    attachment_type TEXT,
    attachment_size INTEGER,
    attachment_data BLOB,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    answer TEXT NOT NULL,
    submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (assignment_id, student_id)
  );

  CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    audience TEXT NOT NULL CHECK (audience IN ('all', 'students', 'teachers', 'class')),
    class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
    created_by INTEGER NOT NULL REFERENCES users(id),
    attachment_name TEXT,
    attachment_type TEXT,
    attachment_size INTEGER,
    attachment_data BLOB,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS timetable (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    room TEXT NOT NULL DEFAULT '',
    UNIQUE (subject_id, day_of_week, start_time)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_users_class_role ON users(class_id, role);
  CREATE INDEX IF NOT EXISTS idx_subjects_teacher ON subjects(teacher_id);
  CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(class_date);
  CREATE INDEX IF NOT EXISTS idx_assignments_due ON assignments(due_at);
  CREATE INDEX IF NOT EXISTS idx_notices_created ON notices(created_at);
`);

const userColumns = db.prepare('PRAGMA table_info(users)').all();
const existingUserColumns = new Set(userColumns.map((column) => column.name));
const addedUserColumns = {
  approved: 'INTEGER NOT NULL DEFAULT 1 CHECK (approved IN (0, 1))',
  student_id: 'TEXT',
  uucms_id: 'TEXT',
  date_of_birth: 'TEXT',
  phone: 'TEXT',
  parent_name: 'TEXT',
  parent_phone: 'TEXT',
  address: 'TEXT',
  pincode: 'TEXT',
  landmark: 'TEXT',
  campus_name: 'TEXT',
  course: 'TEXT',
  year_semester: 'TEXT',
  language: 'TEXT',
  stream: 'TEXT',
  department: 'TEXT',
};
for (const [column, definition] of Object.entries(addedUserColumns)) {
  if (!existingUserColumns.has(column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
}

const existingSemesters = db.prepare("SELECT id, year_semester FROM users WHERE role = 'student' AND year_semester IS NOT NULL").all();
const saveSemester = db.prepare('UPDATE users SET year_semester = ? WHERE id = ?');
for (const user of existingSemesters) {
  const value = String(user.year_semester).trim();
  const romanMatch = value.match(/semester\s*(VI|IV|V|III|II|I)\s*$/i);
  const arabicMatch = value.match(/semester\s*([1-6])\s*$/i) || value.match(/^([1-6])$/);
  const romanNumerals = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
  const numeral = romanMatch?.[1]?.toUpperCase() || (arabicMatch ? romanNumerals[Number(arabicMatch[1])] : '');
  if (numeral && value !== `Semester ${numeral}`) saveSemester.run(`Semester ${numeral}`, user.id);
}

for (const [table, columns] of Object.entries({
  assignments: {
    attachment_name: 'TEXT',
    attachment_type: 'TEXT',
    attachment_size: 'INTEGER',
    attachment_data: 'BLOB',
  },
  notices: {
    attachment_name: 'TEXT',
    attachment_type: 'TEXT',
    attachment_size: 'INTEGER',
    attachment_data: 'BLOB',
  },
})) {
  const existingColumns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  for (const [column, definition] of Object.entries(columns)) {
    if (!existingColumns.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

db.exec(`
  UPDATE users SET stream = CASE
    WHEN course IN ('BSC', 'BCA') THEN 'Science'
    WHEN course IN ('B.COM', 'BBA') THEN 'Commerce'
    ELSE stream
  END
  WHERE role = 'student' AND (stream IS NULL OR stream NOT IN ('Science', 'Commerce'));
`);

function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
}

function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || password.length > 256) return false;
  const [algorithm, saltHex, hashHex] = String(encoded || '').split(':');
  if (algorithm !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function adminSetupFromEnvironment() {
  const email = String(process.env.CLASSFLOW_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.CLASSFLOW_ADMIN_PASSWORD || '';
  if (!email && !password) return null;
  if (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 256) {
    throw new Error('Set CLASSFLOW_ADMIN_EMAIL to a valid email and CLASSFLOW_ADMIN_PASSWORD to a unique password with at least 12 characters.');
  }
  return { email, password };
}

function removeLegacyDemoData() {
  const legacyAccounts = db.prepare(`
    SELECT id, email, role FROM users
    WHERE email IN ('admin@classflow.local', 'teacher@classflow.local', 'student@classflow.local')
  `).all();
  if (!legacyAccounts.length) return;

  const ids = legacyAccounts.map((user) => user.id);
  const teacherIds = legacyAccounts.filter((user) => user.role === 'teacher').map((user) => user.id);
  const studentIds = legacyAccounts.filter((user) => user.role === 'student').map((user) => user.id);
  const adminIds = legacyAccounts.filter((user) => user.role === 'admin').map((user) => user.id);
  const idList = ids.join(',');
  const setup = adminSetupFromEnvironment();
  const legacyAdmin = legacyAccounts.find((user) => user.role === 'admin');
  const otherAdmin = legacyAdmin && db.prepare("SELECT id FROM users WHERE role = 'admin' AND id <> ? LIMIT 1").get(legacyAdmin.id);
  const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
  if (!setup && (adminCount === 0 || (legacyAdmin && !otherAdmin))) {
    throw new Error('The old local admin account needs replacing. Set CLASSFLOW_ADMIN_EMAIL and CLASSFLOW_ADMIN_PASSWORD before starting Class Flow.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`DELETE FROM sessions WHERE user_id IN (${idList})`).run();
    if (teacherIds.length) {
      const teacherList = teacherIds.join(',');
      db.exec(`DELETE FROM attendance WHERE marked_by IN (${teacherList})`);
      db.exec(`DELETE FROM assignments WHERE created_by IN (${teacherList})`);
      db.exec(`DELETE FROM notices WHERE created_by IN (${teacherList})`);
    }
    if (studentIds.length) {
      const studentList = studentIds.join(',');
      db.exec(`DELETE FROM submissions WHERE student_id IN (${studentList})`);
      db.exec(`DELETE FROM attendance WHERE student_id IN (${studentList})`);
    }
    if (adminIds.length) {
      const adminList = adminIds.join(',');
      db.prepare(`DELETE FROM notices WHERE created_by IN (${adminList}) AND title IN (?, ?)`)
        .run('Internal exam timetable released', 'Library hours extended this week');
    }

    const legacyClass = db.prepare('SELECT id FROM classes WHERE name = ?').get('BCA · Year 2 · Section B');
    if (legacyClass) {
      const otherStudents = db.prepare(`
        SELECT COUNT(*) AS count FROM users
        WHERE class_id = ? AND role = 'student' AND email NOT IN ('admin@classflow.local', 'teacher@classflow.local', 'student@classflow.local')
      `).get(legacyClass.id).count;
      if (!otherStudents) {
        db.prepare('DELETE FROM timetable WHERE subject_id IN (SELECT id FROM subjects WHERE class_id = ?)').run(legacyClass.id);
        db.prepare('DELETE FROM assignments WHERE subject_id IN (SELECT id FROM subjects WHERE class_id = ?)').run(legacyClass.id);
        db.prepare('DELETE FROM attendance WHERE subject_id IN (SELECT id FROM subjects WHERE class_id = ?)').run(legacyClass.id);
        db.prepare('DELETE FROM subjects WHERE class_id = ?').run(legacyClass.id);
        db.prepare('DELETE FROM notices WHERE class_id = ? AND title = ?').run(legacyClass.id, 'Student tech seminar · registrations open');
        db.prepare('DELETE FROM classes WHERE id = ?').run(legacyClass.id);
      }
    }

    if (legacyAdmin) {
      if (setup) {
        const existing = db.prepare('SELECT id FROM users WHERE email = ? AND id <> ?').get(setup.email, legacyAdmin.id);
        if (existing) throw new Error('CLASSFLOW_ADMIN_EMAIL is already used by another account. Choose a different admin email.');
        db.prepare('UPDATE users SET name = ?, email = ?, password_hash = ?, active = 1, approved = 1 WHERE id = ?')
          .run('College Administrator', setup.email, hashPassword(setup.password), legacyAdmin.id);
        const oldAdminSessions = db.prepare('SELECT user_id FROM sessions WHERE user_id = ?').all(legacyAdmin.id);
        if (oldAdminSessions.length) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(legacyAdmin.id);
      } else {
        db.prepare('UPDATE notices SET created_by = ? WHERE created_by = ?').run(otherAdmin.id, legacyAdmin.id);
        db.prepare('DELETE FROM users WHERE id = ?').run(legacyAdmin.id);
      }
    }

    db.prepare(`DELETE FROM users WHERE email IN ('teacher@classflow.local', 'student@classflow.local')`).run();
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}

function ensureAdministrator() {
  const admins = db.prepare("SELECT id, email FROM users WHERE role = 'admin' ORDER BY id").all();
  if (admins.length) return;
  const setup = adminSetupFromEnvironment();
  if (!setup) {
    throw new Error('No administrator account exists. Set CLASSFLOW_ADMIN_EMAIL and CLASSFLOW_ADMIN_PASSWORD before the first start.');
  }
  db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('College Administrator', setup.email, hashPassword(setup.password), 'admin');
}

removeLegacyDemoData();
ensureAdministrator();

module.exports = { db, hashPassword, verifyPassword };
