'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const { URL } = require('node:url');
const { db, hashPassword, verifyPassword } = require('./database');

const ROOT = __dirname;
const SESSION_COOKIE = 'classflow_session';
const SESSION_HOURS = 8;
const BODY_LIMIT = 1024 * 1024;
const MULTIPART_BODY_LIMIT = 10 * 1024 * 1024;
const ATTACHMENT_LIMIT = 8 * 1024 * 1024;
const loginAttempts = new Map();
const registrationAttempts = new Map();
const COLLEGE_CAMPUSES = [
  'Vijaya College, RV Road',
  'Vijaya Junior College',
  'Vijaya Composite College',
];
const STUDENT_COURSES = ['BSC', 'BCA', 'B.COM', 'BBA'];
const STUDENT_LANGUAGES = ['Kannada', 'Hindi'];
const STUDENT_SEMESTERS = ['Semester I', 'Semester II', 'Semester III', 'Semester IV', 'Semester V', 'Semester VI'];
const TEACHER_STREAMS = ['Science', 'Commerce'];
const TEACHER_DEPARTMENTS = [
  'Physics', 'Mathematics', 'Computer Science', 'Genetics', 'Chemistry', 'Biology',
  'Botany', 'Zoology', 'Microbiology', 'Electronics', 'Statistics', 'Environmental Science',
  'Constitutional Values', 'English', 'Kannada', 'Hindi', 'Accountancy', 'Business Studies',
  'Economics', 'Commerce', 'Psychology', 'Political Science', 'History', 'Physical Education',
];
const STUDENT_STREAM_BY_COURSE = { BSC: 'Science', BCA: 'Science', 'B.COM': 'Commerce', BBA: 'Commerce' };

db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_student_id ON users(student_id) WHERE student_id IS NOT NULL AND student_id <> ''");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_uucms_id ON users(uucms_id) WHERE uucms_id IS NOT NULL AND uucms_id <> ''");

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function fail(res, status, message) {
  json(res, status, { error: message });
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw Object.assign(new Error('Request is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object.');
    return value;
  } catch {
    throw Object.assign(new Error('Send valid JSON.'), { status: 400 });
  }
}

async function readMultipart(req) {
  const contentType = String(req.headers['content-type'] || '');
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  const boundary = (boundaryMatch?.[1] || boundaryMatch?.[2] || '').trim();
  if (!/^multipart\/form-data\s*;/i.test(contentType) || !boundary || boundary.length > 200) {
    throw Object.assign(new Error('Send a valid upload form.'), { status: 400 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MULTIPART_BODY_LIMIT) throw Object.assign(new Error('Upload is too large. Choose a file under 8 MB.'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  const marker = Buffer.from(`--${boundary}`);
  const separator = Buffer.from('\r\n\r\n');
  const result = { fields: Object.create(null), files: Object.create(null) };
  let cursor = raw.indexOf(marker);
  if (cursor < 0) throw Object.assign(new Error('The upload form is incomplete.'), { status: 400 });

  while (cursor >= 0) {
    cursor += marker.length;
    if (raw.subarray(cursor, cursor + 2).toString() === '--') break;
    if (raw.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const next = raw.indexOf(marker, cursor);
    if (next < 0) throw Object.assign(new Error('The upload form is incomplete.'), { status: 400 });
    let part = raw.subarray(cursor, next);
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2);
    const headerEnd = part.indexOf(separator);
    if (headerEnd < 0) throw Object.assign(new Error('The upload form contains an invalid field.'), { status: 400 });
    const headers = part.subarray(0, headerEnd).toString('utf8');
    const disposition = headers.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] || '';
    const fieldName = disposition.match(/(?:^|;)\s*name="([^"]+)"/i)?.[1];
    if (!fieldName || !/^[a-zA-Z0-9_-]{1,60}$/.test(fieldName)) {
      throw Object.assign(new Error('The upload form contains an invalid field name.'), { status: 400 });
    }
    const filenameMatch = disposition.match(/(?:^|;)\s*filename="([^"]*)"/i);
    const content = part.subarray(headerEnd + separator.length);
    if (filenameMatch && filenameMatch[1]) {
      if (result.files[fieldName]) throw Object.assign(new Error('Only one attachment can be uploaded at a time.'), { status: 400 });
      if (content.length > ATTACHMENT_LIMIT) throw Object.assign(new Error('Choose an attachment under 8 MB.'), { status: 413 });
      const originalName = filenameMatch[1].replace(/\\/g, '/').split('/').pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180);
      result.files[fieldName] = {
        name: originalName || 'attachment',
        type: headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase() || '',
        data: Buffer.from(content),
      };
    } else {
      if (content.length > 64 * 1024) throw Object.assign(new Error('A text field in the form is too large.'), { status: 413 });
      result.fields[fieldName] = content.toString('utf8');
    }
    cursor = next;
  }
  return result;
}

function validateAttachment(file) {
  if (!file) return null;
  if (!file.data.length) throw Object.assign(new Error('The selected attachment is empty.'), { status: 400 });
  if (file.data.length > ATTACHMENT_LIMIT) throw Object.assign(new Error('Choose an attachment under 8 MB.'), { status: 413 });
  const extension = path.extname(file.name).toLowerCase();
  const formats = {
    '.pdf': { type: 'application/pdf', signature: (data) => data.subarray(0, 5).toString('ascii') === '%PDF-' },
    '.png': { type: 'image/png', signature: (data) => data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
    '.jpg': { type: 'image/jpeg', signature: (data) => data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255 },
    '.jpeg': { type: 'image/jpeg', signature: (data) => data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255 },
    '.webp': { type: 'image/webp', signature: (data) => data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP' },
    '.gif': { type: 'image/gif', signature: (data) => ['GIF87a', 'GIF89a'].includes(data.subarray(0, 6).toString('ascii')) },
  };
  const format = formats[extension];
  if (!format) throw Object.assign(new Error('Use a PDF or an image file (PNG, JPG, WEBP, or GIF).'), { status: 400 });
  if (!format.signature(file.data)) throw Object.assign(new Error('The attachment contents do not match its file type.'), { status: 400 });
  return { name: file.name, type: format.type, size: file.data.length, data: file.data };
}

function sendAttachment(res, file) {
  if (!file?.attachment_data || !file.attachment_name || !file.attachment_type) return fail(res, 404, 'No attachment is available.');
  const data = Buffer.from(file.attachment_data);
  res.writeHead(200, {
    'Content-Type': file.attachment_type,
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.attachment_name)}`,
    'Content-Length': data.length,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function text(value, limit = 5000) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function positiveId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function getCookie(req, name) {
  const cookieHeader = req.headers.cookie || '';
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return '';
}

function setSessionCookie(res, token, maxAge) {
  const secure = process.env.CLASSFLOW_SECURE_COOKIE === 'true' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
}

function getSession(req) {
  const token = getCookie(req, SESSION_COOKIE);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = hashToken(token);
  const row = db.prepare(`
    SELECT s.token_hash, s.csrf_token, s.expires_at,
           u.id, u.name, u.email, u.role, u.class_id, u.active, u.approved,
           u.student_id, u.uucms_id, u.date_of_birth, u.phone, u.parent_name, u.parent_phone,
           u.address, u.pincode, u.landmark, u.campus_name, u.course, u.year_semester, u.language, u.stream, u.department,
           c.name AS class_name
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN classes c ON c.id = u.class_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.approved = 1
  `).get(tokenHash, new Date().toISOString());
  return row || null;
}

function publicUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    classId: row.class_id ?? null,
    className: row.class_name ?? null,
    uucmsId: row.uucms_id ?? '',
    dateOfBirth: row.date_of_birth ?? '',
    phone: row.phone ?? '',
    parentName: row.parent_name ?? '',
    parentPhone: row.parent_phone ?? '',
    address: row.address ?? '',
    pincode: row.pincode ?? '',
    landmark: row.landmark ?? '',
    campusName: row.campus_name ?? '',
    course: row.course ?? '',
    yearSemester: row.year_semester ?? '',
    language: row.language ?? '',
    stream: row.stream ?? '',
    department: row.department ?? '',
  };
}

function requireSession(req, res) {
  const session = getSession(req);
  if (!session) {
    fail(res, 401, 'Please sign in to continue.');
    return null;
  }
  return session;
}

function requireRole(session, res, roles) {
  if (!roles.includes(session.role)) {
    fail(res, 403, 'Your account does not have access to this action.');
    return false;
  }
  return true;
}

function requireCsrf(req, res, session) {
  const supplied = Buffer.from(String(req.headers['x-csrf-token'] || ''), 'utf8');
  const expected = Buffer.from(session.csrf_token, 'utf8');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    fail(res, 403, 'Refresh the page and try again.');
    return false;
  }
  return true;
}

function startSession(userId, res) {
  const token = randomBytes(32).toString('hex');
  const csrfToken = randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  db.prepare('INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), userId, csrfToken, expiresAt);
  setSessionCookie(res, token, SESSION_HOURS * 60 * 60);
  return csrfToken;
}

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getNoticesForStudent(classId) {
  return db.prepare(`
    SELECT n.id, n.title, n.body, n.audience, n.created_at,
           n.attachment_name, n.attachment_type, n.attachment_size,
           u.name AS author_name, c.name AS class_name
    FROM notices n
    JOIN users u ON u.id = n.created_by
    LEFT JOIN classes c ON c.id = n.class_id
    WHERE n.audience IN ('all', 'students')
       OR (n.audience = 'class' AND n.class_id = ?)
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 30
  `).all(classId);
}

function studentDashboard(user) {
  const subjects = db.prepare(`
    SELECT s.id, s.name, c.name AS class_name,
           COUNT(a.id) AS classes_held,
           SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END) AS classes_attended,
           ROUND(100.0 * SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) AS percentage
    FROM subjects s
    JOIN classes c ON c.id = s.class_id
    LEFT JOIN attendance a ON a.subject_id = s.id AND a.student_id = ?
    WHERE s.class_id = ?
    GROUP BY s.id
    ORDER BY s.name
  `).all(user.id, user.class_id);

  const assignments = db.prepare(`
    SELECT a.id, a.title, a.description, a.due_at, a.created_at,
           a.attachment_name, a.attachment_type, a.attachment_size,
           s.id AS subject_id, s.name AS subject_name, creator.department,
           sub.answer AS submission, sub.submitted_at
    FROM assignments a
    JOIN subjects s ON s.id = a.subject_id
    JOIN users creator ON creator.id = a.created_by
    LEFT JOIN submissions sub ON sub.assignment_id = a.id AND sub.student_id = ?
    WHERE s.class_id = ?
    ORDER BY a.due_at, a.id DESC
  `).all(user.id, user.class_id);

  const attendance = db.prepare(`
    SELECT a.class_date, a.status, s.name AS subject_name
    FROM attendance a JOIN subjects s ON s.id = a.subject_id
    WHERE a.student_id = ? ORDER BY a.class_date DESC, a.id DESC LIMIT 20
  `).all(user.id);

  const timetable = db.prepare(`
    SELECT t.id, t.day_of_week, t.start_time, t.end_time, t.room, s.name AS subject_name
    FROM timetable t JOIN subjects s ON s.id = t.subject_id
    WHERE s.class_id = ? ORDER BY t.day_of_week, t.start_time
  `).all(user.class_id);

  return {
    stats: {
      attendance: subjects.length
        ? Math.round(subjects.reduce((sum, subject) => sum + (subject.percentage || 0), 0) / subjects.length)
        : 0,
      pendingAssignments: assignments.filter((assignment) => !assignment.submitted_at && assignment.due_at >= today()).length,
      subjects: subjects.length,
      notices: getNoticesForStudent(user.class_id).length,
    },
    subjects,
    assignments,
    attendance,
    timetable,
    notices: getNoticesForStudent(user.class_id),
  };
}

function teacherDashboard(user) {
  const subjectRows = db.prepare(`
    SELECT s.id, s.name, s.class_id, c.name AS class_name,
           (SELECT COUNT(*) FROM users u WHERE u.class_id = s.class_id AND u.role = 'student' AND u.active = 1) AS student_count
    FROM subjects s JOIN classes c ON c.id = s.class_id
    WHERE s.teacher_id = ? ORDER BY c.name, s.name
  `).all(user.id);

  const subjects = subjectRows.map((subject) => ({
    ...subject,
    students: db.prepare(`
      SELECT id, name, email FROM users
      WHERE class_id = ? AND role = 'student' AND active = 1 ORDER BY name
    `).all(subject.class_id),
  }));
  const subjectIds = subjects.map((subject) => subject.id);
  let assignments = [];
  let submissions = [];
  let notices = [];
  if (subjectIds.length) {
    const placeholders = subjectIds.map(() => '?').join(',');
    assignments = db.prepare(`
      SELECT a.id, a.title, a.description, a.due_at, a.created_at,
             a.attachment_name, a.attachment_type, a.attachment_size,
             s.name AS subject_name, s.id AS subject_id, creator.department,
             (SELECT COUNT(*) FROM submissions sub WHERE sub.assignment_id = a.id) AS submission_count,
             (SELECT COUNT(*) FROM users u WHERE u.class_id = s.class_id AND u.role = 'student' AND u.active = 1) AS student_count
      FROM assignments a JOIN subjects s ON s.id = a.subject_id
      JOIN users creator ON creator.id = a.created_by
      WHERE s.id IN (${placeholders}) ORDER BY a.due_at, a.id DESC
    `).all(...subjectIds);
    submissions = db.prepare(`
      SELECT sub.id, sub.answer, sub.submitted_at, u.name AS student_name,
             a.title AS assignment_title, a.due_at, s.name AS subject_name
      FROM submissions sub
      JOIN assignments a ON a.id = sub.assignment_id
      JOIN subjects s ON s.id = a.subject_id
      JOIN users u ON u.id = sub.student_id
      WHERE s.teacher_id = ?
      ORDER BY sub.submitted_at DESC, sub.id DESC LIMIT 100
    `).all(user.id);
    notices = db.prepare(`
      SELECT n.id, n.title, n.body, n.audience, n.created_at,
             n.attachment_name, n.attachment_type, n.attachment_size, c.name AS class_name
      FROM notices n LEFT JOIN classes c ON c.id = n.class_id
      WHERE n.audience IN ('all', 'teachers')
         OR (n.audience = 'class' AND n.class_id IN (SELECT class_id FROM subjects WHERE teacher_id = ?))
      ORDER BY n.created_at DESC, n.id DESC LIMIT 30
    `).all(user.id);
  } else {
    notices = db.prepare(`
      SELECT n.id, n.title, n.body, n.audience, n.created_at,
             n.attachment_name, n.attachment_type, n.attachment_size, c.name AS class_name
      FROM notices n LEFT JOIN classes c ON c.id = n.class_id
      WHERE n.audience IN ('all', 'teachers') ORDER BY n.created_at DESC, n.id DESC LIMIT 30
    `).all();
  }

  const attendanceToday = db.prepare(`
    SELECT COUNT(*) AS count FROM attendance a
    JOIN subjects s ON s.id = a.subject_id
    WHERE s.teacher_id = ? AND a.class_date = ?
  `).get(user.id, today()).count;
  const timetable = subjectIds.length ? db.prepare(`
    SELECT t.id, t.day_of_week, t.start_time, t.end_time, t.room,
           s.id AS subject_id, s.name AS subject_name, c.name AS class_name
    FROM timetable t
    JOIN subjects s ON s.id = t.subject_id
    JOIN classes c ON c.id = s.class_id
    WHERE s.teacher_id = ?
    ORDER BY t.day_of_week, t.start_time, c.name, s.name
  `).all(user.id) : [];
  const studentCount = db.prepare(`
    SELECT COUNT(DISTINCT u.id) AS count FROM users u
    JOIN subjects s ON s.class_id = u.class_id
    WHERE s.teacher_id = ? AND u.role = 'student' AND u.active = 1
  `).get(user.id).count;

  return {
    stats: { subjects: subjects.length, students: studentCount, assignments: assignments.length, attendanceToday },
    subjects,
    assignments,
    submissions,
    notices,
    timetable,
  };
}

function adminDashboard() {
  const users = db.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.active, u.approved, u.created_at, u.class_id, c.name AS class_name,
           u.student_id, u.uucms_id, u.date_of_birth, u.phone, u.parent_name, u.parent_phone,
           u.address, u.pincode, u.landmark, u.campus_name, u.course, u.year_semester, u.language, u.stream, u.department
    FROM users u LEFT JOIN classes c ON c.id = u.class_id ORDER BY u.role, u.name
  `).all();
  const classes = db.prepare(`
    SELECT c.id, c.name,
           (SELECT COUNT(*) FROM users u WHERE u.class_id = c.id AND u.role = 'student' AND u.active = 1) AS student_count,
           (SELECT COUNT(*) FROM subjects s WHERE s.class_id = c.id) AS subject_count
    FROM classes c ORDER BY c.name
  `).all();
  const subjects = db.prepare(`
    SELECT s.id, s.name, s.class_id, c.name AS class_name, s.teacher_id, u.name AS teacher_name
    FROM subjects s JOIN classes c ON c.id = s.class_id
    LEFT JOIN users u ON u.id = s.teacher_id ORDER BY c.name, s.name
  `).all();
  const notices = db.prepare(`
    SELECT n.id, n.title, n.body, n.audience, n.created_at,
           n.attachment_name, n.attachment_type, n.attachment_size,
           c.name AS class_name, u.name AS author_name
    FROM notices n JOIN users u ON u.id = n.created_by
    LEFT JOIN classes c ON c.id = n.class_id ORDER BY n.created_at DESC, n.id DESC LIMIT 30
  `).all();
  const attendanceToday = db.prepare('SELECT COUNT(*) AS count FROM attendance WHERE class_date = ?').get(today()).count;
  const attendanceReport = db.prepare(`
    SELECT c.name AS class_name, s.name AS subject_name,
           COUNT(a.id) AS classes_held,
           SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END) AS classes_attended,
           ROUND(100.0 * SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) AS percentage
    FROM attendance a
    JOIN subjects s ON s.id = a.subject_id
    JOIN classes c ON c.id = s.class_id
    WHERE a.class_date >= date('now', '-30 days')
    GROUP BY s.id ORDER BY c.name, s.name
  `).all();
  const timetable = db.prepare(`
    SELECT t.id, t.day_of_week, t.start_time, t.end_time, t.room,
           s.name AS subject_name, c.name AS class_name
    FROM timetable t
    JOIN subjects s ON s.id = t.subject_id
    JOIN classes c ON c.id = s.class_id
    ORDER BY t.day_of_week, t.start_time, c.name
  `).all();

  return {
    stats: {
      students: users.filter((user) => user.role === 'student' && user.active).length,
      teachers: users.filter((user) => user.role === 'teacher' && user.active).length,
      classes: classes.length,
      subjects: subjects.length,
      assignments: db.prepare('SELECT COUNT(*) AS count FROM assignments').get().count,
      attendanceToday,
    },
    users,
    classes,
    subjects,
    notices,
    attendanceReport,
    timetable,
  };
}

function dashboardFor(session) {
  const user = publicUser(session);
  let data;
  if (session.role === 'admin') data = adminDashboard();
  else if (session.role === 'teacher') data = teacherDashboard(session);
  else data = studentDashboard(session);
  return {
    user,
    collegeCampuses: COLLEGE_CAMPUSES,
    studentCourses: STUDENT_COURSES,
    studentLanguages: STUDENT_LANGUAGES,
    teacherStreams: TEACHER_STREAMS,
    teacherDepartments: TEACHER_DEPARTMENTS,
    studentSemesters: STUDENT_SEMESTERS,
    ...data,
  };
}

function loginAllowed(req) {
  const key = req.socket.remoteAddress || 'local';
  const now = Date.now();
  const active = (loginAttempts.get(key) || []).filter((time) => now - time < 15 * 60 * 1000);
  if (active.length >= 10) {
    loginAttempts.set(key, active);
    return false;
  }
  active.push(now);
  loginAttempts.set(key, active);
  return true;
}

function registrationAllowed(req) {
  const key = req.socket.remoteAddress || 'local';
  const now = Date.now();
  const active = (registrationAttempts.get(key) || []).filter((time) => now - time < 15 * 60 * 1000);
  if (active.length >= 5) {
    registrationAttempts.set(key, active);
    return false;
  }
  active.push(now);
  registrationAttempts.set(key, active);
  return true;
}

function resetLoginAttempts(req) {
  loginAttempts.delete(req.socket.remoteAddress || 'local');
}

function validEmail(email) {
  return email.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validPhone(value) {
  if (typeof value !== 'string' || !/^\+?[\d\s().-]{7,24}$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function validPincode(value) {
  return /^\d{6}$/.test(value);
}

function listClasses() {
  return db.prepare('SELECT id, name FROM classes ORDER BY name').all();
}

function apiRoute(method, pathname) {
  return `${method} ${pathname}`;
}

async function handleApi(req, res, url) {
  const route = apiRoute(req.method, url.pathname);

  if (route === 'GET /api/me') {
    const session = getSession(req);
    return json(res, 200, session
      ? { user: publicUser(session), csrfToken: session.csrf_token }
      : { user: null });
  }

  if (route === 'GET /api/register/options') {
    return json(res, 200, {
      colleges: COLLEGE_CAMPUSES,
      courses: STUDENT_COURSES,
      languages: STUDENT_LANGUAGES,
      semesters: STUDENT_SEMESTERS,
    });
  }

  if (route === 'POST /api/register') {
    if (!registrationAllowed(req)) return fail(res, 429, 'Too many registration attempts. Please try again in 15 minutes.');
    const body = await readJson(req);
    const name = text(body.name, 120);
    const email = text(body.email, 190).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const uucmsId = text(body.uucmsId, 40).toUpperCase();
    const dateOfBirth = text(body.dateOfBirth, 10);
    const phone = text(body.phone, 24);
    const parentName = text(body.parentName, 120);
    const parentPhone = text(body.parentPhone, 24);
    const address = text(body.address, 500);
    const pincode = text(body.pincode, 6);
    const landmark = text(body.landmark, 200);
    const campusName = text(body.campusName, 180);
    const course = text(body.course, 120);
    const stream = STUDENT_STREAM_BY_COURSE[course] || '';
    const yearSemester = text(body.yearSemester, 20);
    const language = text(body.language, 30);
    if (name.length < 2 || !validEmail(email)) return fail(res, 400, 'Enter your full name and a valid email address.');
    if (password.length < 12 || password.length > 256) return fail(res, 400, 'Choose a password between 12 and 256 characters.');
    if (!validDate(dateOfBirth) || dateOfBirth > today()) return fail(res, 400, 'Enter a valid date of birth that is not in the future.');
    if (!validPhone(phone) || parentName.length < 2 || !validPhone(parentPhone)) {
      return fail(res, 400, 'Enter a valid phone number and the parent or guardian name and phone number.');
    }
    if (!validPincode(pincode)) return fail(res, 400, 'Enter a valid six-digit PIN code.');
    if (address.length < 8 || landmark.length < 2 || !COLLEGE_CAMPUSES.includes(campusName) || !STUDENT_COURSES.includes(course) || !STUDENT_SEMESTERS.includes(yearSemester) || !STUDENT_LANGUAGES.includes(language)) {
      return fail(res, 400, 'Enter your address and landmark, choose a college and course, and select your semester and language.');
    }
    try {
      db.prepare(`
        INSERT INTO users (
          name, email, password_hash, role, active, approved, uucms_id,
          date_of_birth, phone, parent_name, parent_phone, address, pincode, landmark, campus_name, course, year_semester, language, stream
        ) VALUES (?, ?, ?, 'student', 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(name, email, hashPassword(password), uucmsId || null, dateOfBirth, phone, parentName, parentPhone, address, pincode, landmark, campusName, course, yearSemester, language, stream);
      return json(res, 201, { ok: true, pendingApproval: true });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'That email or UUCMS ID is already registered.');
      throw error;
    }
  }

  if (route === 'POST /api/login') {
    if (!loginAllowed(req)) return fail(res, 429, 'Too many sign-in attempts. Wait 15 minutes and try again.');
    const body = await readJson(req);
    const email = text(body.email, 190).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const user = db.prepare(`
      SELECT u.id, u.name, u.email, u.password_hash, u.role, u.class_id, u.active, u.approved,
             u.student_id, u.uucms_id, u.date_of_birth, u.phone, u.parent_name, u.parent_phone,
             u.address, u.pincode, u.landmark, u.campus_name, u.course, u.year_semester, u.language, u.stream, u.department, c.name AS class_name
      FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.email = ?
    `).get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return fail(res, 401, 'Email or password is incorrect.');
    }
    resetLoginAttempts(req);
    if (user.role === 'student' && (!user.active || !user.approved)) {
      return fail(res, 403, 'Your registration has not yet been approved by the college. You can sign in after the college approves your account.');
    }
    if (!user.active || !user.approved) return fail(res, 401, 'Email or password is incorrect.');
    const csrfToken = startSession(user.id, res);
    return json(res, 200, { user: publicUser(user), csrfToken });
  }

  if (route === 'POST /api/logout') {
    const session = requireSession(req, res);
    if (!session || !requireCsrf(req, res, session)) return;
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.token_hash);
    setSessionCookie(res, '', 0);
    return json(res, 200, { ok: true });
  }

  const session = requireSession(req, res);
  if (!session) return;

  if (route === 'GET /api/dashboard') {
    return json(res, 200, dashboardFor(session));
  }

  const assignmentAttachment = req.method === 'GET' && url.pathname.match(/^\/api\/assignments\/(\d+)\/attachment$/);
  if (assignmentAttachment) {
    const assignment = db.prepare(`
      SELECT a.attachment_name, a.attachment_type, a.attachment_data, s.class_id, s.teacher_id
      FROM assignments a JOIN subjects s ON s.id = a.subject_id WHERE a.id = ?
    `).get(positiveId(assignmentAttachment[1]));
    if (!assignment) return fail(res, 404, 'Assignment attachment not found.');
    const allowed = session.role === 'admin'
      || (session.role === 'teacher' && assignment.teacher_id === session.id)
      || (session.role === 'student' && assignment.class_id === session.class_id);
    if (!allowed) return fail(res, 403, 'This assignment file is not available to your account.');
    return sendAttachment(res, assignment);
  }

  const noticeAttachment = req.method === 'GET' && url.pathname.match(/^\/api\/notices\/(\d+)\/attachment$/);
  if (noticeAttachment) {
    const notice = db.prepare(`
      SELECT n.id, n.audience, n.class_id, n.created_by,
             n.attachment_name, n.attachment_type, n.attachment_data
      FROM notices n WHERE n.id = ?
    `).get(positiveId(noticeAttachment[1]));
    if (!notice) return fail(res, 404, 'Notice attachment not found.');
    let allowed = session.role === 'admin';
    if (session.role === 'teacher') {
      allowed ||= notice.created_by === session.id
        || ['all', 'teachers'].includes(notice.audience)
        || (notice.audience === 'class' && db.prepare('SELECT 1 FROM subjects WHERE teacher_id = ? AND class_id = ?').get(session.id, notice.class_id));
    }
    if (session.role === 'student') {
      allowed ||= ['all', 'students'].includes(notice.audience)
        || (notice.audience === 'class' && notice.class_id === session.class_id);
    }
    if (!allowed) return fail(res, 403, 'This notice file is not available to your account.');
    return sendAttachment(res, notice);
  }

  if (req.method !== 'GET' && !requireCsrf(req, res, session)) return;

  if (route === 'POST /api/users') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const name = text(body.name, 120);
    const email = text(body.email, 190).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const role = text(body.role, 20);
    const stream = text(body.stream, 20);
    const department = text(body.department, 80);
    const phone = text(body.phone, 24);
    if (name.length < 2 || !validEmail(email) || role !== 'teacher' || !TEACHER_STREAMS.includes(stream) || !TEACHER_DEPARTMENTS.includes(department)) {
      return fail(res, 400, 'Enter a name and valid email, then choose the teacher stream and department.');
    }
    if (password.length < 12 || password.length > 256) return fail(res, 400, 'Set a temporary password between 12 and 256 characters.');
    if (phone && !validPhone(phone)) return fail(res, 400, 'Enter a valid teacher phone number or leave it blank.');
    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare(`
        INSERT INTO users (name, email, password_hash, role, stream, department, phone)
        VALUES (?, ?, ?, 'teacher', ?, ?, ?)
      `).run(name, email, hashPassword(password), stream, department, phone || null);
      db.exec('COMMIT');
      return json(res, 201, { ok: true });
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'An account with that email already exists.');
      throw error;
    }
  }

  if (route === 'POST /api/classes') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const name = text(body.name, 120);
    if (name.length < 4) return fail(res, 400, 'Enter a class name with at least 4 characters.');
    try {
      db.prepare('INSERT INTO classes (name) VALUES (?)').run(name);
      return json(res, 201, { ok: true });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'That class already exists.');
      throw error;
    }
  }

  if (route === 'POST /api/subjects') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const name = text(body.name, 100);
    const classId = positiveId(body.classId);
    const teacherId = body.teacherId ? positiveId(body.teacherId) : null;
    if (name.length < 2 || !classId || !db.prepare('SELECT id FROM classes WHERE id = ?').get(classId)) {
      return fail(res, 400, 'Enter a subject name and choose a valid class.');
    }
    if (teacherId) {
      const teacher = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher' AND active = 1").get(teacherId);
      if (!teacher) return fail(res, 400, 'Choose an active teacher account.');
    }
    try {
      db.prepare('INSERT INTO subjects (class_id, name, teacher_id) VALUES (?, ?, ?)').run(classId, name, teacherId);
      return json(res, 201, { ok: true });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'That subject already exists in this class.');
      throw error;
    }
  }

  if (route === 'POST /api/timetable') {
    if (!requireRole(session, res, ['admin', 'teacher'])) return;
    const body = await readJson(req);
    const subjectId = positiveId(body.subjectId);
    const dayOfWeek = Number(body.dayOfWeek);
    const startTime = text(body.startTime, 5);
    const endTime = text(body.endTime, 5);
    const room = text(body.room, 80);
    const subject = subjectId && db.prepare('SELECT id, teacher_id FROM subjects WHERE id = ?').get(subjectId);
    if (!subject) {
      return fail(res, 400, 'Choose a valid subject.');
    }
    if (session.role === 'teacher' && subject.teacher_id !== session.id) return fail(res, 403, 'Choose one of your assigned subjects.');
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) return fail(res, 400, 'Choose a valid day.');
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
      return fail(res, 400, 'Choose a valid start and end time.');
    }
    try {
      db.prepare('INSERT INTO timetable (subject_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?)')
        .run(subjectId, dayOfWeek, startTime, endTime, room);
      return json(res, 201, { ok: true });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'A timetable slot already exists for this subject, day, and start time.');
      throw error;
    }
  }

  if (route === 'POST /api/subject-assignment') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const subjectId = positiveId(body.subjectId);
    const teacherId = body.teacherId ? positiveId(body.teacherId) : null;
    if (!subjectId || !db.prepare('SELECT id FROM subjects WHERE id = ?').get(subjectId)) {
      return fail(res, 400, 'Choose a valid subject.');
    }
    if (teacherId && !db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher' AND active = 1").get(teacherId)) {
      return fail(res, 400, 'Choose an active teacher account.');
    }
    db.prepare('UPDATE subjects SET teacher_id = ? WHERE id = ?').run(teacherId, subjectId);
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/users/status') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const userId = positiveId(body.userId);
    const active = body.active === true ? 1 : body.active === false ? 0 : null;
    if (!userId || active === null || userId === session.id) return fail(res, 400, 'Choose another account and a valid status.');
    const target = db.prepare("SELECT id, role FROM users WHERE id = ? AND role IN ('teacher', 'student')").get(userId);
    if (!target) return fail(res, 404, 'Teacher or student account not found.');
    db.prepare('UPDATE users SET active = ?, approved = CASE WHEN ? = 1 THEN 1 ELSE approved END WHERE id = ?').run(active, active, userId);
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/users/teacher') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const userId = positiveId(body.userId);
    const name = text(body.name, 120);
    const email = text(body.email, 190).toLowerCase();
    const phone = text(body.phone, 24);
    const stream = text(body.stream, 20);
    const department = text(body.department, 80);
    if (!userId || name.length < 2 || !validEmail(email) || !TEACHER_STREAMS.includes(stream) || !TEACHER_DEPARTMENTS.includes(department)) {
      return fail(res, 400, 'Enter the teacher’s name and a valid email, then choose the stream and department.');
    }
    if (phone && !validPhone(phone)) return fail(res, 400, 'Enter a valid phone number or leave it blank.');
    if (!db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher'").get(userId)) {
      return fail(res, 404, 'Teacher account not found.');
    }
    try {
      db.prepare("UPDATE users SET name = ?, email = ?, phone = ?, stream = ?, department = ? WHERE id = ? AND role = 'teacher'")
        .run(name, email, phone || null, stream, department, userId);
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'Another account already uses that email address.');
      throw error;
    }
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/users/password') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const userId = positiveId(body.userId);
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
    if (!userId || newPassword.length < 12 || newPassword.length > 256) {
      return fail(res, 400, 'Enter a new password between 12 and 256 characters.');
    }
    if (newPassword !== confirmPassword) return fail(res, 400, 'The new passwords do not match.');
    const target = db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('teacher', 'student')").get(userId);
    if (!target) return fail(res, 404, 'Teacher or student account not found.');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/users/class') {
    if (!requireRole(session, res, ['admin'])) return;
    const body = await readJson(req);
    const userId = positiveId(body.userId);
    const classId = positiveId(body.classId);
    if (!userId || !classId || !db.prepare('SELECT id FROM classes WHERE id = ?').get(classId)) {
      return fail(res, 400, 'Choose a student and a valid class or section.');
    }
    const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(userId);
    if (!student) return fail(res, 404, 'Student account not found.');
    db.prepare('UPDATE users SET class_id = ? WHERE id = ?').run(classId, userId);
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/notices') {
    if (!requireRole(session, res, ['admin', 'teacher'])) return;
    const upload = await readMultipart(req);
    const body = upload.fields;
    let attachment;
    try { attachment = validateAttachment(upload.files.attachment); }
    catch (error) { return fail(res, error.status || 400, error.message); }
    const title = text(body.title, 140);
    const message = text(body.body, 3000);
    let audience = text(body.audience, 20);
    let classId = positiveId(body.classId);
    if (session.role === 'teacher') {
      const subjectId = positiveId(body.subjectId);
      const subject = subjectId && db.prepare('SELECT id, class_id FROM subjects WHERE id = ? AND teacher_id = ?').get(subjectId, session.id);
      if (!subject) return fail(res, 403, 'Choose one of your assigned subjects.');
      audience = 'class';
      classId = subject.class_id;
    }
    if (title.length < 3 || message.length < 3) return fail(res, 400, 'Enter a notice title and message.');
    if (!['all', 'students', 'teachers', 'class'].includes(audience)) return fail(res, 400, 'Choose a valid notice audience.');
    if (audience === 'class' && (!classId || !db.prepare('SELECT id FROM classes WHERE id = ?').get(classId))) {
      return fail(res, 400, 'Choose a valid class for this notice.');
    }
    db.prepare(`
      INSERT INTO notices (
        title, body, audience, class_id, created_by,
        attachment_name, attachment_type, attachment_size, attachment_data
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title, message, audience, audience === 'class' ? classId : null, session.id,
      attachment?.name ?? null, attachment?.type ?? null, attachment?.size ?? null, attachment?.data ?? null,
    );
    return json(res, 201, { ok: true });
  }

  if (route === 'POST /api/assignments') {
    if (!requireRole(session, res, ['teacher'])) return;
    const upload = await readMultipart(req);
    const body = upload.fields;
    let attachment;
    try { attachment = validateAttachment(upload.files.attachment); }
    catch (error) { return fail(res, error.status || 400, error.message); }
    const subjectId = positiveId(body.subjectId);
    const title = text(body.title, 160);
    const description = text(body.description, 4000);
    const dueAt = text(body.dueAt, 10);
    const subject = subjectId && db.prepare('SELECT id FROM subjects WHERE id = ? AND teacher_id = ?').get(subjectId, session.id);
    if (!subject) return fail(res, 403, 'Choose one of your assigned subjects.');
    if (title.length < 3 || !validDate(dueAt)) return fail(res, 400, 'Enter a title and valid due date.');
    db.prepare(`
      INSERT INTO assignments (
        subject_id, title, description, due_at, created_by,
        attachment_name, attachment_type, attachment_size, attachment_data
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      subjectId, title, description, dueAt, session.id,
      attachment?.name ?? null, attachment?.type ?? null, attachment?.size ?? null, attachment?.data ?? null,
    );
    return json(res, 201, { ok: true });
  }

  if (route === 'POST /api/attendance') {
    if (!requireRole(session, res, ['teacher'])) return;
    const body = await readJson(req);
    const subjectId = positiveId(body.subjectId);
    const classDate = text(body.date, 10);
    const subject = subjectId && db.prepare('SELECT id, class_id FROM subjects WHERE id = ? AND teacher_id = ?').get(subjectId, session.id);
    if (!subject) return fail(res, 403, 'Choose one of your assigned subjects.');
    if (!validDate(classDate)) return fail(res, 400, 'Choose a valid class date.');
    if (!Array.isArray(body.records) || body.records.length > 500) return fail(res, 400, 'Attendance roster is invalid.');
    const roster = db.prepare("SELECT id FROM users WHERE class_id = ? AND role = 'student' AND active = 1 ORDER BY id").all(subject.class_id);
    const records = new Map();
    for (const record of body.records) {
      const studentId = positiveId(record.studentId);
      const status = text(record.status, 20);
      if (!studentId || !['present', 'absent', 'late'].includes(status) || records.has(studentId)) {
        return fail(res, 400, 'Attendance contains an invalid or duplicate student.');
      }
      records.set(studentId, status);
    }
    if (records.size !== roster.length || roster.some((student) => !records.has(student.id))) {
      return fail(res, 400, 'Mark attendance for every active student in the class.');
    }
    const upsert = db.prepare(`
      INSERT INTO attendance (subject_id, student_id, class_date, status, marked_by, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(subject_id, student_id, class_date)
      DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, updated_at = datetime('now')
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [studentId, status] of records) upsert.run(subject.id, studentId, classDate, status, session.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return json(res, 200, { ok: true, count: records.size });
  }

  if (route === 'POST /api/submissions') {
    if (!requireRole(session, res, ['student'])) return;
    const body = await readJson(req);
    const assignmentId = positiveId(body.assignmentId);
    const answer = text(body.answer, 5000);
    const assignment = assignmentId && db.prepare(`
      SELECT a.id FROM assignments a JOIN subjects s ON s.id = a.subject_id
      WHERE a.id = ? AND s.class_id = ?
    `).get(assignmentId, session.class_id);
    if (!assignment) return fail(res, 404, 'Assignment not found for your class.');
    if (answer.length < 2) return fail(res, 400, 'Write a response before submitting.');
    db.prepare(`
      INSERT INTO submissions (assignment_id, student_id, answer, submitted_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(assignment_id, student_id)
      DO UPDATE SET answer = excluded.answer, submitted_at = datetime('now')
    `).run(assignmentId, session.id, answer);
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/password') {
    const body = await readJson(req);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!verifyPassword(currentPassword, db.prepare('SELECT password_hash FROM users WHERE id = ?').get(session.id).password_hash)) {
      return fail(res, 400, 'Current password is incorrect.');
    }
    if (newPassword.length < 12 || newPassword.length > 256) {
      return fail(res, 400, 'Choose a new password between 12 and 256 characters.');
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), session.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(session.id, session.token_hash);
    return json(res, 200, { ok: true });
  }

  if (route === 'POST /api/profile') {
    const body = await readJson(req);
    const name = text(body.name, 120);
    const email = text(body.email, 190).toLowerCase();
    if (name.length < 2 || !validEmail(email)) return fail(res, 400, 'Enter your full name and a valid email address.');
    try {
      if (session.role === 'student') {
        const uucmsId = text(body.uucmsId, 40).toUpperCase();
        const dateOfBirth = text(body.dateOfBirth, 10);
        const phone = text(body.phone, 24);
        const parentName = text(body.parentName, 120);
        const parentPhone = text(body.parentPhone, 24);
        const address = text(body.address, 500);
        const pincode = text(body.pincode, 6);
        const landmark = text(body.landmark, 200);
        const campusName = text(body.campusName, 180);
        const course = text(body.course, 120);
        const stream = STUDENT_STREAM_BY_COURSE[course] || '';
        const yearSemester = text(body.yearSemester, 20);
        const language = text(body.language, 30);
        if (!validDate(dateOfBirth) || dateOfBirth > today() || !validPhone(phone) || parentName.length < 2 || !validPhone(parentPhone)) {
          return fail(res, 400, 'Check your date of birth and phone and parent or guardian details.');
        }
        if (!validPincode(pincode)) return fail(res, 400, 'Enter a valid six-digit PIN code.');
        if (address.length < 8 || landmark.length < 2 || !COLLEGE_CAMPUSES.includes(campusName) || !STUDENT_COURSES.includes(course) || !STUDENT_SEMESTERS.includes(yearSemester) || !STUDENT_LANGUAGES.includes(language)) {
          return fail(res, 400, 'Enter your address and landmark, choose a college and course, and select your semester and language.');
        }
        db.prepare(`
          UPDATE users
          SET name = ?, email = ?, uucms_id = ?, date_of_birth = ?, phone = ?, parent_name = ?,
              parent_phone = ?, address = ?, pincode = ?, landmark = ?, campus_name = ?, course = ?, year_semester = ?, language = ?, stream = ?
          WHERE id = ?
        `).run(name, email, uucmsId || null, dateOfBirth, phone, parentName, parentPhone, address, pincode, landmark, campusName, course, yearSemester, language, stream, session.id);
      } else if (session.role === 'teacher') {
        const phone = text(body.phone, 24);
        if (phone && !validPhone(phone)) return fail(res, 400, 'Enter a valid phone number or leave it blank.');
        db.prepare('UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?').run(name, email, phone || null, session.id);
      } else {
        db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(name, email, session.id);
      }
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail(res, 409, 'Another account already uses that email or UUCMS ID.');
      throw error;
    }
    const updated = db.prepare(`
      SELECT u.*, c.name AS class_name
      FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?
    `).get(session.id);
    return json(res, 200, { user: publicUser(updated) });
  }

  const noticeDelete = req.method === 'DELETE' && url.pathname.match(/^\/api\/notices\/(\d+)$/);
  if (noticeDelete) {
    if (!requireRole(session, res, ['admin'])) return;
    const id = positiveId(noticeDelete[1]);
    const result = db.prepare('DELETE FROM notices WHERE id = ?').run(id);
    if (!result.changes) return fail(res, 404, 'Notification not found.');
    return json(res, 200, { ok: true });
  }

  const timetableDelete = req.method === 'DELETE' && url.pathname.match(/^\/api\/timetable\/(\d+)$/);
  if (timetableDelete) {
    if (!requireRole(session, res, ['admin', 'teacher'])) return;
    const id = positiveId(timetableDelete[1]);
    const result = session.role === 'admin'
      ? db.prepare('DELETE FROM timetable WHERE id = ?').run(id)
      : db.prepare('DELETE FROM timetable WHERE id = ? AND subject_id IN (SELECT id FROM subjects WHERE teacher_id = ?)').run(id, session.id);
    if (!result.changes) return fail(res, 404, 'Timetable slot not found.');
    return json(res, 200, { ok: true });
  }

  return fail(res, 404, 'That API route does not exist.');
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed.');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return fail(res, 400, 'Invalid URL.');
  }
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const requested = cleanPath === '/' || cleanPath === '/register' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const filename = path.resolve(ROOT, requested);
  if (filename !== ROOT && !filename.startsWith(`${ROOT}${path.sep}`)) return fail(res, 403, 'Forbidden.');
  const relative = path.relative(ROOT, filename).split(path.sep).join('/');
  const publicFiles = new Set(['index.html', 'style.css', 'app.js']);
  const publicAsset = relative.startsWith('assets/') && !relative.split('/').includes('..') && ['.png', '.svg', '.ico'].includes(path.extname(relative).toLowerCase());
  if (!publicFiles.has(relative) && !publicAsset) return fail(res, 404, 'File not found.');
  let data;
  try {
    data = await fs.promises.readFile(filename);
  } catch {
    return fail(res, 404, 'File not found.');
  }
  res.writeHead(200, {
    'Content-Type': mimeTypes[path.extname(filename).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await serveStatic(req, res, url);
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    console.error(error);
    fail(res, error.status || 500, error.status ? error.message : 'Something went wrong.');
  }
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
server.headersTimeout = 15_000;
server.requestTimeout = 30_000;
server.listen(port, host, () => {
  console.log(`Class Flow is running at http://${host}:${port}`);
  console.log('Students can register from the sign-in page. The administrator approves student accounts and creates teacher accounts.');
});

function close() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', close);
process.on('SIGTERM', close);
