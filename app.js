'use strict';

const app = document.getElementById('app');
const SEMESTER_OPTIONS = ['Semester I', 'Semester II', 'Semester III', 'Semester IV', 'Semester V', 'Semester VI'];
const state = { user: null, csrfToken: '', data: null, view: 'overview', flash: null, editUserId: null, editUserDraft: null, teacherCreateDraft: null, passwordResetUserId: null, registerColleges: [], registerCourses: [], registerLanguages: [], registerSemesters: [] };

const viewsByRole = {
  admin: [
    ['overview', 'Home', 'i-grid'],
    ['attendance', 'Attendance reports', 'i-check'],
    ['users', 'People & accounts', 'i-users'],
    ['classes', 'Classes & subjects', 'i-layers'],
    ['timetable', 'Timetable setup', 'i-calendar'],
    ['notices', 'College notifications', 'i-bell'],
    ['profile', 'Profile', 'i-users'],
  ],
  teacher: [
    ['overview', 'Home', 'i-grid'],
    ['timetable', 'My timetable', 'i-calendar'],
    ['attendance', 'Take attendance', 'i-check'],
    ['assignments', 'Assignments', 'i-clipboard'],
    ['notices', 'Class notices', 'i-bell'],
    ['profile', 'Profile', 'i-users'],
  ],
  student: [
    ['overview', 'Home', 'i-grid'],
    ['assignments', 'Assignments', 'i-clipboard'],
    ['attendance', 'Attendance', 'i-check'],
    ['timetable', 'Timetable', 'i-calendar'],
    ['notices', 'College notifications', 'i-bell'],
    ['profile', 'Profile', 'i-users'],
  ],
};

function icon(id, extraClass = '') {
  return `<svg class="app-icon ${extraClass}" aria-hidden="true"><use href="#${id}"></use></svg>`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function dateLabel(value, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('en-IN', options).format(date);
}

function todayInput() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function semesterValue(value) {
  const text = String(value || '').trim();
  const roman = text.match(/semester\s*(VI|IV|V|III|II|I)\s*$/i);
  if (roman) return `Semester ${roman[1].toUpperCase()}`;
  const arabic = text.match(/semester\s*([1-6])\s*$/i) || text.match(/^([1-6])$/);
  const romanNumerals = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
  return arabic ? `Semester ${romanNumerals[Number(arabic[1])]}` : '';
}

function roleName(role) {
  return ({ admin: 'College administrator', teacher: 'Faculty', student: 'Student' })[role] || 'Campus member';
}

async function request(endpoint, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  const isJson = options.body && typeof options.body !== 'string';
  if (isJson) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  if (options.method && options.method !== 'GET' && !['/api/login', '/api/register'].includes(endpoint)) {
    headers['X-CSRF-Token'] = state.csrfToken;
  }
  const response = await fetch(endpoint, { ...options, headers, credentials: 'same-origin' });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    if (response.status === 401 && endpoint !== '/api/login') {
      state.user = null;
      state.data = null;
      state.csrfToken = '';
      renderLogin();
    }
    throw new Error(payload.error || 'The request could not be completed.');
  }
  return payload;
}

async function requestUpload(endpoint, formData) {
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
    headers: { Accept: 'application/json', 'X-CSRF-Token': state.csrfToken },
    credentials: 'same-origin',
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    if (response.status === 401) {
      state.user = null;
      state.data = null;
      state.csrfToken = '';
      renderLogin();
    }
    throw new Error(payload.error || 'The upload could not be completed.');
  }
  return payload;
}

function flashMarkup() {
  if (!state.flash) return '';
  const type = state.flash.type === 'success' ? 'success' : 'error';
  const message = escapeHtml(state.flash.message);
  state.flash = null;
  return `<div class="flash-message ${type}" role="status">${message}</div>`;
}

function renderLogin(message = '', messageType = 'error') {
  state.user = null;
  state.data = null;
  app.className = 'auth-layout';
  app.innerHTML = `
    <section class="auth-brand-panel">
      <a class="auth-logo" href="/" aria-label="Class Flow at Vijaya College"><img src="/assets/class-flow-wordmark.png" alt="Class Flow" /><span class="auth-logo-divider"></span><img class="auth-college-logo" src="/assets/vijaya-college-logo.png" alt="Vijaya College" /></a>
      <div class="auth-brand-copy">
        <span class="auth-kicker">VIJAYA COLLEGE · BENGALURU</span>
        <h1>Your campus,<br />in sync.</h1>
        <p>Attendance, assignments, classes, and college updates in one calm place.</p>
        <div class="auth-brand-illustration" aria-hidden="true">
          <span class="orbit orbit-one"></span><span class="orbit orbit-two"></span>
          <span class="book-stack"><i></i><i></i><b>✦</b></span>
          <span class="float-chip chip-one">Learn</span><span class="float-chip chip-two">Connect</span><span class="float-chip chip-three">Grow</span>
        </div>
      </div>
      <span class="auth-brand-footer">LEARN <i>·</i> CONNECT <i>·</i> GROW</span>
    </section>

    <section class="auth-form-panel" aria-labelledby="login-title">
      <div class="auth-form-wrap">
        <span class="auth-mobile-college">VIJAYA COLLEGE · STUDENT PORTAL</span>
        <span class="auth-welcome-tag">WELCOME TO CLASS FLOW</span>
        <h2 id="login-title">Sign in to your<br />college portal</h2>
        <p class="auth-intro">Use the account provided by your college administrator.</p>
        ${message ? `<div class="flash-message ${messageType}" role="alert">${escapeHtml(message)}</div>` : ''}
        <form class="auth-form" data-form="login">
          <label for="login-email">College email</label>
          <div class="input-wrap"><span class="input-leading">@</span><input id="login-email" name="email" type="email" autocomplete="username" placeholder="you@vijayacollege.edu" required autofocus /></div>
          <label for="login-password">Password</label>
          <div class="input-wrap"><span class="input-leading">●</span><input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required minlength="8" /><button class="password-toggle" type="button" data-toggle-password aria-label="Show password">Show</button></div>
          <button class="auth-submit" type="submit">Sign in <span>→</span></button>
        </form>
        <p class="auth-switch">New student? <a href="/register">Register here</a></p>
        <p class="auth-staff-note">Teacher accounts are created by the college administrator.</p>
        <div class="auth-safe-note">${icon('i-check')} <span>Your sign-in is protected by a private session.</span></div>
      </div>
      <span class="auth-copyright">© ${new Date().getFullYear()} Vijaya College · Class Flow</span>
    </section>
  `;
}

function renderRegister(message = '', colleges = state.registerColleges, courses = state.registerCourses, languages = state.registerLanguages) {
  state.user = null;
  state.data = null;
  state.registerColleges = colleges;
  state.registerCourses = courses;
  state.registerLanguages = languages;
  state.registerSemesters = SEMESTER_OPTIONS;
  const collegeOptions = colleges.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
  const courseOptions = courses.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
  const languageOptions = languages.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
  const semesterOptions = SEMESTER_OPTIONS.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
  app.className = 'auth-layout';
  app.innerHTML = `
    <section class="auth-brand-panel">
      <a class="auth-logo" href="/" aria-label="Class Flow at Vijaya College"><img src="/assets/class-flow-wordmark.png" alt="Class Flow" /><span class="auth-logo-divider"></span><img class="auth-college-logo" src="/assets/vijaya-college-logo.png" alt="Vijaya College" /></a>
      <div class="auth-brand-copy">
        <span class="auth-kicker">VIJAYA COLLEGE · BENGALURU</span>
        <h1>Your campus,<br />in sync.</h1>
        <p>Attendance, assignments, classes, and college updates in one place.</p>
        <div class="auth-brand-illustration" aria-hidden="true"><span class="orbit orbit-one"></span><span class="orbit orbit-two"></span><span class="book-stack"><i></i><i></i><b>✦</b></span><span class="float-chip chip-one">Learn</span><span class="float-chip chip-two">Connect</span><span class="float-chip chip-three">Grow</span></div>
      </div>
      <span class="auth-brand-footer">LEARN <i>·</i> CONNECT <i>·</i> GROW</span>
    </section>
    <section class="auth-form-panel" aria-labelledby="register-title">
      <div class="auth-form-wrap">
        <span class="auth-mobile-college">VIJAYA COLLEGE · STUDENT PORTAL</span>
        <span class="auth-welcome-tag">STUDENT REGISTRATION</span>
        <h2 id="register-title">Create your<br />student account</h2>
        <p class="auth-intro">Student accounts are reviewed by the college before sign-in is enabled.</p>
        <div class="register-error-slot" data-register-error-slot aria-live="polite">${message ? `<div class="flash-message error" role="alert">${escapeHtml(message)}</div>` : ''}</div>
        <form class="auth-form register-form" data-form="register">
          <label class="register-full">Student name<input class="auth-control" id="register-name" name="name" autocomplete="name" maxlength="120" required placeholder="Your name as listed by the college" /></label>
          <label>Date of birth<input class="auth-control" id="register-dob" name="dateOfBirth" type="date" max="${todayInput()}" required /></label>
          <label>Student phone<input class="auth-control" name="phone" type="tel" autocomplete="tel" maxlength="24" required placeholder="+91 98765 43210" /></label>
          <label>Parent / guardian name<input class="auth-control" name="parentName" autocomplete="name" maxlength="120" required /></label>
          <label>Parent / guardian phone<input class="auth-control" name="parentPhone" type="tel" maxlength="24" required placeholder="+91 98765 43210" /></label>
          <label class="register-full">Email<input class="auth-control" id="register-email" name="email" type="email" autocomplete="email" maxlength="190" required placeholder="you@college.edu" /></label>
          <label class="register-full">College / campus<select class="auth-control" name="campusName" required><option value="">Choose your college</option>${collegeOptions}</select></label>
          <label class="register-full">Course<select class="auth-control" name="course" required><option value="">Choose your course</option>${courseOptions}</select></label>
          <label class="register-full">Language<select class="auth-control" name="language" required><option value="">Choose Kannada or Hindi</option>${languageOptions}</select></label>
          <label>Semester<select class="auth-control" name="yearSemester" required><option value="">Choose semester</option>${semesterOptions}</select></label>
          <p class="register-full register-info">College staff will assign your class or section after reviewing your registration.</p>
          <label class="register-full">Home address<textarea class="auth-control auth-textarea" name="address" rows="3" maxlength="500" required placeholder="House, street, area, city"></textarea></label>
          <label>PIN code<input class="auth-control" name="pincode" type="text" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required placeholder="6-digit PIN code" /></label>
          <label>Landmark<input class="auth-control" name="landmark" maxlength="200" required placeholder="Nearby landmark" /></label>
          <label>UUCMS ID <small>(optional if not assigned yet)</small><input class="auth-control" name="uucmsId" maxlength="40" placeholder="Your UUCMS ID" /></label>
          <label>Password<div class="input-wrap"><span class="input-leading">●</span><input id="register-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required placeholder="At least 12 characters" /><button class="password-toggle" type="button" data-toggle-password="register-password" aria-label="Show password">Show</button></div></label>
          <label>Confirm password<input class="auth-control" id="register-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required placeholder="Enter it again" /></label>
          <button class="auth-submit" type="submit">Request student access <span>→</span></button>
        </form>
        <p class="auth-switch">Already registered? <a href="/">Back to sign in</a></p>
      </div>
      <span class="auth-copyright">© ${new Date().getFullYear()} Vijaya College · Class Flow</span>
    </section>
  `;
}

function currentViewTitle() {
  const item = (viewsByRole[state.user.role] || []).find(([key]) => key === state.view);
  return item ? item[1] : 'Overview';
}

function showRegistrationError(message) {
  const slot = document.querySelector('[data-register-error-slot]');
  if (slot) slot.innerHTML = `<div class="flash-message error" role="alert">${escapeHtml(message)}</div>`;
}

function applyAdminAccountFilters() {
  const query = (app.querySelector('[data-account-search]')?.value || '').trim().toLowerCase();
  const stream = app.querySelector('[data-account-stream]')?.value || 'all';
  const role = app.querySelector('[data-account-role]')?.value || 'all';
  const rows = [...app.querySelectorAll('[data-account-row]')];
  let visible = 0;
  for (const row of rows) {
    const matches = (!query || row.dataset.search.includes(query))
      && (stream === 'all' || row.dataset.stream === stream)
      && (role === 'all' || row.dataset.role === role);
    row.hidden = !matches;
    if (matches) visible += 1;
  }
  const count = app.querySelector('[data-account-result-count]');
  if (count) count.textContent = `Showing ${visible} of ${rows.length} accounts`;
}

function renderPortal() {
  if (!state.user || !state.data) return renderLogin();
  const data = state.data;
  const role = state.user.role;
  const nav = viewsByRole[role] || viewsByRole.student;
  const initials = state.user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  const date = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());
  app.className = 'portal-shell';
  app.innerHTML = `
    <section class="portal-content">
      <header class="portal-topbar">
        <div class="college-brand"><span class="college-badge"><img src="/assets/vijaya-college-logo.png" alt="" /></span><span><strong>Vijaya College</strong><small>Bengaluru, Karnataka${state.user.className ? ` · ${escapeHtml(state.user.className)}` : ''}</small></span></div>
        <div class="topbar-right">
          <div class="welcome-stack"><span>${escapeHtml(greeting())}</span><strong>${escapeHtml(state.user.name)}</strong></div>
          <button type="button" class="menu-toggle" data-menu-toggle aria-expanded="false" aria-controls="portal-menu" aria-label="Open navigation menu"><span></span><span></span><span></span></button>
          <nav class="portal-menu" id="portal-menu" aria-label="Portal menu" hidden>
            ${nav.map(([key, label, iconName]) => `<button type="button" class="portal-menu-link ${state.view === key ? 'active' : ''}" data-view="${key}">${icon(iconName)}<span>${escapeHtml(label)}</span>${key === 'notices' && data.notices?.length ? '<i class="nav-unread"></i>' : ''}</button>`).join('')}
          </nav>
        </div>
      </header>
      <main class="portal-main">
        <div class="portal-heading"><div><p class="portal-date">${escapeHtml(date.toUpperCase())}</p><h1>${escapeHtml(currentViewTitle() === 'Home' && role === 'student' ? 'Student dashboard' : currentViewTitle())}</h1></div>${role === 'admin' && state.view === 'overview' ? `<button type="button" class="primary-action header-manage-button" data-view="users">Manage accounts ${icon('i-users')}</button>` : ''}</div>
        ${flashMarkup()}
        <section id="portal-view" class="portal-view">${renderCurrentView(data)}</section>
      </main>
      <footer class="portal-footer"><span>Class Flow</span><span>Vijaya College · Bengaluru</span></footer>
    </section>
  `;
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

function statCard(label, value, note, iconName, tone = 'blue') {
  return `<article class="portal-stat"><span class="portal-stat-icon tone-${tone}">${icon(iconName)}</span><span class="portal-stat-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></article>`;
}

function attendanceRingMarkup(value) {
  const percentage = Math.max(0, Math.min(100, Number(value) || 0));
  const ringStep = Math.max(0, Math.min(100, Math.round(percentage / 5) * 5));
  const low = percentage < 80 ? ' low' : '';
  return `<span class="attendance-ring${low}" data-attendance="${ringStep}" role="img" aria-label="Attendance ${percentage}%"><span>${percentage}%</span></span>`;
}

function panel(title, eyebrow, body, action = '') {
  return `<section class="data-panel"><div class="data-panel-heading"><div><p>${escapeHtml(eyebrow)}</p><h2>${escapeHtml(title)}</h2></div>${action}</div>${body}</section>`;
}

function emptyState(title, description) {
  return `<div class="empty-state"><span>${icon('i-spark')}</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(description)}</p></div>`;
}

function renderCurrentView(data) {
  const role = state.user.role;
  if (state.view === 'overview') return role === 'admin' ? adminOverview(data) : role === 'teacher' ? teacherOverview(data) : studentOverview(data);
  if (state.view === 'users' && role === 'admin') return adminUsers(data);
  if (state.view === 'classes' && role === 'admin') return adminClasses(data);
  if (state.view === 'attendance') return role === 'admin' ? adminAttendance(data) : role === 'teacher' ? teacherAttendance(data) : studentAttendance(data);
  if (state.view === 'assignments') return role === 'teacher' ? teacherAssignments(data) : studentAssignments(data);
  if (state.view === 'timetable') return role === 'admin' ? adminTimetable(data) : role === 'teacher' ? teacherTimetable(data) : studentTimetable(data);
  if (state.view === 'notices') return noticesView(data);
  if (state.view === 'profile') return profileView();
  return emptyState('Nothing here yet', 'Choose a section from the campus menu.');
}

function adminOverview(data) {
  const stats = data.stats;
  const recentUsers = data.users.slice(0, 6).map((user) => `<tr><td><span class="table-person"><i class="person-initial">${escapeHtml(user.name.slice(0, 1).toUpperCase())}</i><strong>${escapeHtml(user.name)}</strong></span></td><td><span class="role-label ${escapeHtml(user.role)}">${escapeHtml(user.role)}</span></td><td>${escapeHtml(user.class_name || 'College admin')}</td><td>${user.active ? '<span class="status-active">Active</span>' : '<span class="status-inactive">Inactive</span>'}</td></tr>`).join('');
  const teachers = data.users.filter((user) => user.role === 'teacher');
  const teacherCards = teachers.map((teacher) => {
    const assignedSubjects = data.subjects.filter((subject) => Number(subject.teacher_id) === Number(teacher.id));
    return `<article class="teacher-directory-card"><span class="person-initial">${escapeHtml(teacher.name.slice(0, 1).toUpperCase())}</span><div><strong>${escapeHtml(teacher.name)}</strong><p>${escapeHtml(teacher.email)} · ${escapeHtml(teacher.phone || 'Phone not added')}</p><small>${escapeHtml(teacher.department || 'Department not set')} · ${escapeHtml(teacher.stream || 'Stream not set')} · ${assignedSubjects.length ? assignedSubjects.map((subject) => `${escapeHtml(subject.name)} (${escapeHtml(subject.class_name)})`).join(', ') : 'No subjects assigned yet'}</small></div><span class="${teacher.active ? 'status-active' : 'status-inactive'}">${teacher.active ? 'Active' : 'Inactive'}</span></article>`;
  }).join('');
  const pendingStudents = data.users.filter((user) => user.role === 'student' && !user.approved);
  const pendingRows = pendingStudents.slice(0, 6).map((user) => `<article class="approval-queue-row"><span><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.email)} · ${escapeHtml(user.course || 'Course not set')} · ${escapeHtml(user.campus_name || 'Campus not set')}</small></span><span class="${user.class_id ? 'approval-ready' : 'approval-needed'}">${user.class_id ? 'Class assigned' : 'Class not assigned'}</span><button class="approval-action" type="button" data-user-status="${user.id}" data-active="true">Approve</button></article>`).join('');
  return `
    <div class="stats-grid portal-stats">
      ${statCard('Students', stats.students, 'Active accounts', 'i-users', 'blue')}
      ${statCard('Teachers', stats.teachers, 'Faculty accounts', 'i-book', 'violet')}
      ${statCard('Classes', stats.classes, 'College groups', 'i-layers', 'teal')}
      ${statCard('Assignments', stats.assignments, 'Created so far', 'i-clipboard', 'orange')}
    </div>
    <div class="portal-columns">
      ${panel('College accounts', 'PEOPLE & ACCESS', `<div class="table-wrap"><table><thead><tr><th>NAME</th><th>ROLE</th><th>CLASS</th><th>STATUS</th></tr></thead><tbody>${recentUsers || '<tr><td colspan="4">No accounts yet.</td></tr>'}</tbody></table></div><button class="panel-action" type="button" data-view="users">Manage accounts ${icon('i-chevron')}</button>`)}
      ${panel('Setup checklist', 'GETTING STARTED', `<div class="setup-list"><a href="#classes" data-view="classes"><span class="setup-step">01</span><span><strong>Create your class and subjects</strong><small>Set up sections and teaching assignments</small></span>${icon('i-chevron')}</a><a href="#users" data-view="users"><span class="setup-step">02</span><span><strong>Add teachers and students</strong><small>Give each person their own portal access</small></span>${icon('i-chevron')}</a><a href="#notices" data-view="notices"><span class="setup-step">03</span><span><strong>Post a college notice</strong><small>Share a message with your campus</small></span>${icon('i-chevron')}</a></div>`)}
    </div>
    ${panel(`Teacher details · ${teachers.length}`, 'FACULTY DIRECTORY', `${teacherCards ? `<div class="teacher-directory">${teacherCards}</div>` : emptyState('No teacher accounts yet', 'Create a teacher account in People & accounts.')}`, `<button class="text-action" type="button" data-view="users">Manage teachers ${icon('i-arrow')}</button>`)}
    ${panel(`Student approvals · ${pendingStudents.length}`, 'REGISTRATION QUEUE', `${pendingRows ? `<div class="approval-queue">${pendingRows}</div>` : emptyState('No registrations waiting', 'New student sign-ups will appear here automatically.')}${pendingStudents.length > 6 ? `<p class="approval-more">+ ${pendingStudents.length - 6} more students waiting for review</p>` : ''}`, `<div class="approval-panel-actions"><button class="text-action" type="button" data-refresh-dashboard>Refresh ${icon('i-spark')}</button><button class="text-action" type="button" data-view="users">Review registrations ${icon('i-arrow')}</button></div>`)}
    ${panel('Latest college notices', 'CAMPUS UPDATES', renderNoticeList(data.notices.slice(0, 4)))}
  `;
}

function adminAttendance(data) {
  const rows = data.attendanceReport.map((row) => `<tr><td><strong>${escapeHtml(row.class_name)}</strong></td><td>${escapeHtml(row.subject_name)}</td><td>${row.classes_held}</td><td>${row.classes_attended}</td><td><span class="attendance-percent ${Number(row.percentage) < 80 ? 'low' : ''}">${row.percentage ?? 0}%</span></td></tr>`).join('');
  return panel('College attendance report', 'LAST 30 DAYS', `<div class="table-wrap"><table><thead><tr><th>CLASS</th><th>SUBJECT</th><th>STUDENT RECORDS</th><th>PRESENT / LATE</th><th>RATE</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No attendance has been recorded in the last 30 days.</td></tr>'}</tbody></table></div><p class="policy-note">This report summarizes teacher-entered records. Student-level attendance remains visible in each student account.</p>`);
}

function teacherOverview(data) {
  const stats = data.stats;
  const subjectList = data.subjects.length ? data.subjects.map((subject) => `<article class="class-row"><span class="subject-symbol">${icon('i-book')}</span><span class="class-row-main"><strong>${escapeHtml(subject.name)}</strong><small>${escapeHtml(subject.class_name)} · ${subject.student_count} students</small></span><button type="button" class="small-action" data-view="attendance">Take attendance</button></article>`).join('') : emptyState('No classes assigned', 'Ask your college administrator to assign a subject to your account.');
  const assignments = data.assignments.slice(0, 4).map((assignment) => `<article class="compact-row"><span class="compact-icon violet-bg">${icon('i-clipboard')}</span><span><strong>${escapeHtml(assignment.title)}</strong><small>${escapeHtml(assignment.subject_name)} · Due ${dateLabel(assignment.due_at)}</small></span><b>${assignment.submission_count}/${assignment.student_count}</b></article>`).join('');
  return `
    <div class="stats-grid portal-stats">
      ${statCard('Assigned subjects', stats.subjects, 'Classes you teach', 'i-book', 'blue')}
      ${statCard('Students', stats.students, 'Across your classes', 'i-users', 'violet')}
      ${statCard('Assignments', stats.assignments, 'Posted to your classes', 'i-clipboard', 'teal')}
      ${statCard('Attendance entries', stats.attendanceToday, 'Recorded today', 'i-check', 'orange')}
    </div>
    <div class="portal-columns">
      ${panel('Your classes', 'TEACHING SCHEDULE', subjectList, `<button class="text-action" type="button" data-view="attendance">Mark attendance ${icon('i-arrow')}</button>`)}
      ${panel('Assignment progress', 'STUDENT WORK', assignments || emptyState('No assignments yet', 'Post an assignment to see submissions here.'), `<button class="text-action" type="button" data-view="assignments">Manage assignments ${icon('i-arrow')}</button>`)}
    </div>
    ${panel('Latest notices', 'CAMPUS UPDATES', renderNoticeList(data.notices.slice(0, 3)))}
  `;
}

function studentOverview(data) {
  const stats = data.stats;
  const subjects = data.subjects.map((subject) => `<div class="subject-progress-row"><span>${escapeHtml(subject.name)}</span><progress class="mini-progress" value="${Math.max(0, Math.min(100, Number(subject.percentage) || 0))}" max="100" aria-label="${escapeHtml(subject.name)} attendance"></progress><strong>${subject.percentage ?? 0}%</strong></div>`).join('');
  return `
    <div class="student-home-attendance">
      ${panel('Attendance', 'YOUR RECORD', `<div class="attendance-overall">${attendanceRingMarkup(stats.attendance)}<span><strong>Overall attendance</strong><small>Across your subjects</small></span></div>${subjects || emptyState('No attendance yet', 'Attendance will appear here after your teacher records a class.')}`, `<button class="text-action" type="button" data-view="attendance">Full attendance ${icon('i-arrow')}</button>`)}
    </div>
    <div class="university-links compact dashboard-shortcuts" aria-label="Student portal shortcuts">
      <button type="button" class="university-link dashboard-shortcut assignment-shortcut" data-view="assignments"><span class="university-mark">${icon('i-clipboard')}</span><span class="university-copy"><small>CLASSWORK</small><strong>Assignments</strong><em>${stats.pendingAssignments ? `${stats.pendingAssignments} pending · Open assignments` : 'You’re all caught up · View assignments'}</em></span>${icon('i-arrow')}</button>
      <button type="button" class="university-link dashboard-shortcut notice-shortcut" data-view="notices"><span class="university-mark">${icon('i-bell')}</span><span class="university-copy"><small>CAMPUS UPDATES</small><strong>College notifications</strong><em>${data.notices.length ? `${data.notices.length} updates · Open notice board` : 'No new updates · Open notice board'}</em></span>${icon('i-arrow')}</button>
    </div>
    <div class="university-links compact" aria-label="University portals">
      <a class="university-link uucms-link" href="https://uucms.karnataka.gov.in/" target="_blank" rel="noopener noreferrer"><span class="university-mark">U</span><span class="university-copy"><small>STUDENT SERVICES</small><strong>UUCMS</strong><em>University portal</em></span>${icon('i-arrow')}</a>
      <a class="university-link bcu-link" href="https://www.bcu.ac.in/" target="_blank" rel="noopener noreferrer"><span class="university-mark">BCU</span><span class="university-copy"><small>UNIVERSITY WEBSITE</small><strong>BCU</strong><em>Bengaluru City University</em></span>${icon('i-arrow')}</a>
    </div>
    <div class="student-upcoming">
      ${panel('Upcoming classes', 'YOUR TIMETABLE', renderTodaySchedule(data.timetable), `<button class="text-action" type="button" data-view="timetable">Full timetable ${icon('i-arrow')}</button>`)}
    </div>
  `;
}

function renderTodaySchedule(timetable) {
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayName = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(new Date());
  const today = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(todayName);
  const timeParts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).formatToParts(new Date());
  const nowTime = `${timeParts.find((part) => part.type === 'hour')?.value || '00'}:${timeParts.find((part) => part.type === 'minute')?.value || '00'}`;
  const upcoming = timetable.map((slot) => {
    const dayOffset = (Number(slot.day_of_week) - today + 7) % 7;
    return { ...slot, daysUntil: dayOffset === 0 && slot.start_time <= nowTime ? 7 : dayOffset };
  })
    .sort((a, b) => a.daysUntil - b.daysUntil || a.start_time.localeCompare(b.start_time))
    .slice(0, 4);
  if (!upcoming.length) return emptyState('No upcoming classes', 'Your next published class time will appear here.');
  return `<div class="schedule-list">${upcoming.map((slot) => {
    const when = slot.daysUntil === 0 ? 'Today' : slot.daysUntil === 1 ? 'Tomorrow' : weekdays[Number(slot.day_of_week)];
    return `<article class="schedule-entry"><time><strong>${when}</strong><small>${escapeHtml(slot.start_time)}–${escapeHtml(slot.end_time)}</small></time><span class="schedule-marker"></span><div><strong>${escapeHtml(slot.subject_name)}</strong><small>${icon('i-pin')} ${escapeHtml(slot.room || 'Room to be announced')}</small></div></article>`;
  }).join('')}</div>`;
}

function adminUsers(data) {
  const teacherDraft = state.teacherCreateDraft || {};
  const departmentOptions = (data.teacherDepartments || []).map((department) => `<option value="${escapeHtml(department)}" ${teacherDraft.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('');
  const rows = data.users.map((user) => {
    const status = user.active ? '<span class="status-active">Active</span>' : user.role === 'student' && !user.approved ? '<span class="status-pending">Pending approval</span>' : '<span class="status-inactive">Inactive</span>';
    const approval = user.role !== 'student' ? '<span class="protected-label">—</span>' : user.approved
      ? '<span class="approval-approved">Approved</span>'
      : `<button class="approval-action" type="button" data-user-status="${user.id}" data-active="true">Approve student</button>`;
    const action = user.role === 'admin' ? '<span class="protected-label">Protected</span>' : user.role === 'student' && !user.approved
      ? '<span class="protected-label">Awaiting review</span>'
      : `<button class="status-toggle ${user.active ? '' : 'reactivate'}" type="button" data-user-status="${user.id}" data-active="${user.active ? 'false' : 'true'}">${user.active ? 'Deactivate' : 'Reactivate'}</button>`;
    const passwordAction = user.role === 'admin' ? '' : state.passwordResetUserId === user.id
      ? `<form class="account-password-form" data-form="admin-reset-password"><input type="hidden" name="userId" value="${user.id}" /><strong>Set a temporary password for ${escapeHtml(user.name)}</strong><label>New password<div class="input-wrap"><span class="input-leading">●</span><input id="account-new-password-${user.id}" name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required /><button class="password-toggle" type="button" data-toggle-password="account-new-password-${user.id}" aria-label="Show new password">Show</button></div></label><label>Confirm new password<div class="input-wrap"><span class="input-leading">●</span><input id="account-confirm-password-${user.id}" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required /><button class="password-toggle" type="button" data-toggle-password="account-confirm-password-${user.id}" aria-label="Show confirmation">Show</button></div></label><small>The account will be signed out on other devices.</small><div class="account-password-actions"><button class="mini-save" type="submit">Save password</button><button class="secondary-action" type="button" data-cancel-password-reset>Cancel</button></div></form>`
      : `<button class="account-password-action" type="button" data-open-password-reset="${user.id}">Change password</button>`;
    const teacherSubjects = data.subjects.filter((subject) => Number(subject.teacher_id) === Number(user.id));
    const editDraft = state.editUserId === user.id ? (state.editUserDraft || user) : user;
    const details = user.role === 'student' ? `<details class="account-details"><summary>Registration details</summary><dl>${[
      ['UUCMS ID', user.uucms_id || 'Not provided'],
      ...(user.student_id ? [['Previous student ID / USN', user.student_id]] : []),
      ['Date of birth', user.date_of_birth],
      ['Student phone', user.phone],
      ['Parent / guardian', user.parent_name],
      ['Parent phone', user.parent_phone],
      ['College / campus', user.campus_name],
      ['Course', user.course],
      ['Language', user.language],
      ['Semester', semesterValue(user.year_semester) || user.year_semester],
      ['Address', user.address],
      ['PIN code', user.pincode],
      ['Landmark', user.landmark],
    ].map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || '—')}</dd></div>`).join('')}</dl></details>` : user.role === 'teacher' ? `<details class="account-details" open><summary>Teacher details</summary>${state.editUserId === user.id ? `<form class="teacher-account-edit" data-form="update-teacher"><input type="hidden" name="userId" value="${user.id}" /><label>Full name<input name="name" value="${escapeHtml(editDraft.name)}" maxlength="120" required /></label><label>Email<input name="email" type="email" value="${escapeHtml(editDraft.email)}" maxlength="190" required /></label><label>Phone<input name="phone" type="tel" value="${escapeHtml(editDraft.phone || '')}" maxlength="24" /></label><label>Stream<select name="stream" required><option value="Science" ${editDraft.stream === 'Science' ? 'selected' : ''}>Science</option><option value="Commerce" ${editDraft.stream === 'Commerce' ? 'selected' : ''}>Commerce</option></select></label><label>Department<select name="department" required><option value="">Choose a department</option>${(data.teacherDepartments || []).map((department) => `<option value="${escapeHtml(department)}" ${editDraft.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}</select></label><div class="teacher-edit-actions"><button class="mini-save" type="submit">Save teacher details</button><button class="secondary-action" type="button" data-cancel-edit-user>Cancel</button></div></form>` : `<dl><div><dt>Phone</dt><dd>${escapeHtml(user.phone || 'Not provided')}</dd></div><div><dt>Stream</dt><dd>${escapeHtml(user.stream || 'Not set')}</dd></div><div><dt>Department</dt><dd>${escapeHtml(user.department || 'Not set')}</dd></div><div><dt>Assigned subjects</dt><dd>${teacherSubjects.length ? teacherSubjects.map((subject) => `${escapeHtml(subject.name)} · ${escapeHtml(subject.class_name)}`).join('<br />') : 'Assign class subjects in Classes & subjects'}</dd></div></dl><button class="text-action edit-teacher-button" type="button" data-edit-user="${user.id}">Edit teacher details</button>`}</details>` : '';
    const classCell = user.role === 'student' ? `<form class="student-class-assignment" data-form="assign-student-class"><input type="hidden" name="userId" value="${user.id}" /><select name="classId" aria-label="Assign class to ${escapeHtml(user.name)}" required ${data.classes.length ? '' : 'disabled'}><option value="">${data.classes.length ? 'Choose class' : 'Create a class first'}</option>${data.classes.map((item) => `<option value="${item.id}" ${Number(user.class_id) === item.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select><button class="mini-save" type="submit" ${data.classes.length ? '' : 'disabled'}>Save</button></form>` : escapeHtml(user.class_name || '—');
    const searchText = [user.name, user.email, user.phone, user.course, user.language, user.campus_name, user.year_semester, user.uucms_id, user.student_id, user.pincode, user.landmark, user.stream, user.department, user.class_name, ...teacherSubjects.map((subject) => subject.name)].filter(Boolean).join(' ').toLowerCase();
    return `<tr data-account-row data-search="${escapeHtml(searchText)}" data-stream="${escapeHtml(user.stream || '')}" data-role="${escapeHtml(user.role)}"><td><span class="table-person"><i class="person-initial">${escapeHtml(user.name.slice(0, 1).toUpperCase())}</i><strong>${escapeHtml(user.name)}</strong></span></td><td>${escapeHtml(user.email)}${details}</td><td><span class="role-label ${escapeHtml(user.role)}">${escapeHtml(user.role)}</span></td><td>${escapeHtml(user.stream || '—')}</td><td>${classCell}</td><td>${approval}</td><td>${status}</td><td><div class="account-access-actions">${action}${passwordAction}</div></td></tr>`;
  }).join('');
  return `
    <div class="portal-columns admin-create-columns">
      ${panel('Create teacher login', 'STAFF ACCESS', `<form class="portal-form two-col-form" data-form="create-user">
        <label>Full name<input name="name" value="${escapeHtml(teacherDraft.name || '')}" required maxlength="120" placeholder="e.g. Priya Sharma" /></label>
        <label>College email<input name="email" type="email" value="${escapeHtml(teacherDraft.email || '')}" required maxlength="190" placeholder="name@college.edu" /></label>
        <label>Contact phone <small>(optional)</small><input name="phone" type="tel" value="${escapeHtml(teacherDraft.phone || '')}" maxlength="24" placeholder="+91 98765 43210" /></label>
        <label>Class stream<select name="stream" required><option value="">Choose a stream</option><option value="Science" ${teacherDraft.stream === 'Science' ? 'selected' : ''}>Science</option><option value="Commerce" ${teacherDraft.stream === 'Commerce' ? 'selected' : ''}>Commerce</option></select></label>
        <input type="hidden" name="role" value="teacher" />
        <label>Temporary password<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="256" placeholder="At least 12 characters" /></label>
        <label>Department<select name="department" required><option value="">Choose a department</option>${departmentOptions}</select></label>
        <p class="form-hint full-span">This creates an active teacher login. Assign one or more class subjects in Classes & subjects before the teacher posts assignments. Share the college email and temporary password with the teacher directly.</p>
        <button class="primary-action full-span" type="submit">Create teacher login ${icon('i-plus')}</button>
      </form>`)}
      ${panel('Account access', 'ROLE PERMISSIONS', `<div class="permission-list"><article><span class="permission-icon admin-icon">${icon('i-shield')}</span><div><strong>Administrator</strong><p>Manages classes, college accounts, and announcements.</p></div></article><article><span class="permission-icon teacher-icon">${icon('i-book')}</span><div><strong>Teacher</strong><p>Marks attendance and manages assignments for assigned subjects.</p></div></article><article><span class="permission-icon student-icon">${icon('i-users')}</span><div><strong>Student</strong><p>Registers online; college approval enables sign-in.</p></div></article></div>`)}
    </div>
    ${panel('All accounts', 'PEOPLE DIRECTORY', `<p class="class-assignment-help">Search by name, course, or language. Filter by role or stream. Open teacher details to review contact information and assigned subjects; change a teacher or student password from the access column.</p><div class="account-filter-bar"><label>Search<input type="search" data-account-search placeholder="Name, course, language…" /></label><label>Stream<select data-account-stream><option value="all">All streams</option><option value="Science">Science</option><option value="Commerce">Commerce</option></select></label><label>Role<select data-account-role><option value="all">All roles</option><option value="student">Students</option><option value="teacher">Teachers</option><option value="admin">Administrators</option></select></label><small data-account-result-count>Showing ${data.users.length} accounts</small></div><div class="table-wrap"><table><thead><tr><th>NAME</th><th>EMAIL / DETAILS</th><th>ROLE</th><th>STREAM</th><th>CLASS</th><th>STUDENT APPROVAL</th><th>ACCOUNT STATUS</th><th>ACCOUNT ACCESS</th></tr></thead><tbody>${rows || '<tr><td colspan="8">No accounts.</td></tr>'}</tbody></table></div>`, `<button class="text-action" type="button" data-refresh-dashboard>Refresh registrations ${icon('i-spark')}</button>`)}
  `;
}

function adminClasses(data) {
  const classOptions = data.classes.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('');
  const teacherOptions = data.users.filter((item) => item.role === 'teacher' && item.active).map((item) => `<option value="${item.id}">${escapeHtml(item.name)} · ${escapeHtml(item.department || 'Department not set')}</option>`).join('');
  const classCards = data.classes.map((item) => {
    const subjects = data.subjects.filter((subject) => subject.class_id === item.id).map((subject) => `<li><span>${escapeHtml(subject.name)}</span><small>${escapeHtml(subject.teacher_name || 'Teacher not assigned')}</small></li>`).join('');
    return `<article class="class-card"><div class="class-card-top"><span class="class-symbol">${icon('i-layers')}</span><span class="class-meta">${item.student_count} students · ${item.subject_count} subjects</span></div><h3>${escapeHtml(item.name)}</h3><ul>${subjects || '<li><span>No subjects yet</span><small>Add a subject below</small></li>'}</ul></article>`;
  }).join('');
  const assignmentRows = data.subjects.map((subject) => `<form class="subject-assignment-row" data-form="assign-teacher"><input type="hidden" name="subjectId" value="${subject.id}" /><span><strong>${escapeHtml(subject.name)}</strong><small>${escapeHtml(subject.class_name)}</small></span><select name="teacherId" aria-label="Teacher for ${escapeHtml(subject.name)}"><option value="">Unassigned</option>${data.users.filter((user) => user.role === 'teacher' && user.active).map((user) => `<option value="${user.id}" ${Number(subject.teacher_id) === user.id ? 'selected' : ''}>${escapeHtml(user.name)} · ${escapeHtml(user.department || 'Department not set')}</option>`).join('')}</select><button class="mini-save" type="submit">Save</button></form>`).join('');
  return `
    <div class="portal-columns admin-create-columns">
      ${panel('Add a class or section', 'COLLEGE SETUP', `<form class="portal-form" data-form="create-class"><label>Class name<input name="name" required maxlength="120" placeholder="e.g. BCom · Year 1 · Section A" /></label><button class="primary-action" type="submit">Create class ${icon('i-plus')}</button></form>`)}
      ${panel('Add a subject', 'COURSE SETUP', `<form class="portal-form" data-form="create-subject"><label>Subject name<input name="name" required maxlength="100" placeholder="e.g. Business Communication" /></label><label>Class<select name="classId" required><option value="">Choose a class</option>${classOptions}</select></label><label>Assign teacher<select name="teacherId"><option value="">Assign later</option>${teacherOptions}</select></label><button class="primary-action" type="submit">Create subject ${icon('i-plus')}</button></form>`)}
    </div>
    <div class="class-card-grid">${classCards || emptyState('No classes created', 'Add your first class to begin setting up the college portal.')}</div>
    ${panel('Assign teachers', 'SUBJECT OWNERSHIP', assignmentRows || emptyState('No subjects to assign', 'Create a subject, then connect a teacher to it.'))}
  `;
}

function adminTimetable(data) {
  const subjectOptions = data.subjects.map((subject) => `<option value="${subject.id}">${escapeHtml(subject.name)} · ${escapeHtml(subject.class_name)}</option>`).join('');
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const slotRows = data.timetable.map((slot) => `<tr><td>${days[Number(slot.day_of_week)]}</td><td><strong>${escapeHtml(slot.start_time)}–${escapeHtml(slot.end_time)}</strong></td><td>${escapeHtml(slot.subject_name)}</td><td>${escapeHtml(slot.class_name)}</td><td>${escapeHtml(slot.room || '—')}</td><td><button class="status-toggle" type="button" data-delete-slot="${slot.id}">Remove</button></td></tr>`).join('');
  return `
    ${panel('Add a timetable class', 'SCHEDULE SETUP', `<form class="portal-form schedule-form" data-form="create-slot"><label>Subject<select name="subjectId" required><option value="">Choose a subject</option>${subjectOptions}</select></label><label>Day<select name="dayOfWeek" required>${days.map((day, index) => `<option value="${index}" ${index === 1 ? 'selected' : ''}>${day}</option>`).join('')}</select></label><label>Start time<input name="startTime" type="time" required value="09:00" /></label><label>End time<input name="endTime" type="time" required value="09:50" /></label><label>Room<input name="room" maxlength="80" placeholder="e.g. Lab 2" /></label><button class="primary-action" type="submit">Add timetable slot ${icon('i-plus')}</button></form>`)}
    ${panel('Published timetable', 'ALL CLASS SLOTS', `<div class="table-wrap"><table><thead><tr><th>DAY</th><th>TIME</th><th>SUBJECT</th><th>CLASS</th><th>ROOM</th><th></th></tr></thead><tbody>${slotRows || '<tr><td colspan="6">No timetable slots created.</td></tr>'}</tbody></table></div>`)}
  `;
}

function teacherTimetable(data) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const subjectOptions = data.subjects.map((subject) => `<option value="${subject.id}">${escapeHtml(subject.name)} · ${escapeHtml(subject.class_name)}</option>`).join('');
  const slots = data.timetable.map((slot) => `<tr><td>${days[Number(slot.day_of_week)]}</td><td><strong>${escapeHtml(slot.start_time)}–${escapeHtml(slot.end_time)}</strong></td><td>${escapeHtml(slot.subject_name)}</td><td>${escapeHtml(slot.class_name)}</td><td>${escapeHtml(slot.room || '—')}</td><td><button class="status-toggle" type="button" data-delete-slot="${slot.id}">Remove</button></td></tr>`).join('');
  if (!data.subjects.length) return emptyState('No subjects assigned yet', 'Ask the administrator to assign your subjects. Your timetable entries will appear for students in those classes.');
  return `
    <div class="portal-columns teacher-assign-columns">
      ${panel('Add a class time', 'YOUR SUBJECTS', `<form class="portal-form schedule-form" data-form="create-slot"><label>Subject<select name="subjectId" required><option value="">Choose one of your subjects</option>${subjectOptions}</select></label><label>Day<select name="dayOfWeek" required>${days.map((day, index) => `<option value="${index}" ${index === 1 ? 'selected' : ''}>${day}</option>`).join('')}</select></label><label>Start time<input name="startTime" type="time" required value="09:00" /></label><label>End time<input name="endTime" type="time" required value="09:50" /></label><label>Room<input name="room" maxlength="80" placeholder="e.g. Room 12 or Lab 2" /></label><button class="primary-action" type="submit">Publish class time ${icon('i-plus')}</button></form>`) }
      ${panel('How this works', 'STUDENT TIMETABLE', `<div class="guidance-card"><span>${icon('i-calendar')}</span><div><strong>Students see your published class times</strong><p>Choose a subject assigned to you. Its timetable entry will appear in the matching student class timetable.</p></div></div><div class="guidance-card"><span>${icon('i-shield')}</span><div><strong>Your schedule stays with your subjects</strong><p>You can add or remove timetable entries only for subjects assigned to your account.</p></div></div>`) }
    </div>
    ${panel('Your published class times', 'MY TIMETABLE', `<div class="table-wrap"><table><thead><tr><th>DAY</th><th>TIME</th><th>SUBJECT</th><th>CLASS</th><th>ROOM</th><th></th></tr></thead><tbody>${slots || '<tr><td colspan="6">No class times published yet.</td></tr>'}</tbody></table></div>`) }
  `;
}

function studentAttendance(data) {
  const subjectRows = data.subjects.map((subject) => `<tr><td><strong>${escapeHtml(subject.name)}</strong></td><td>${subject.classes_held || 0}</td><td>${subject.classes_attended || 0}</td><td>${attendanceRingMarkup(subject.percentage)}</td></tr>`).join('');
  const recent = data.attendance.map((record) => `<tr><td>${dateLabel(record.class_date)}</td><td>${escapeHtml(record.subject_name)}</td><td><span class="attendance-status ${escapeHtml(record.status)}">${escapeHtml(record.status)}</span></td></tr>`).join('');
  return `
    ${panel('Subject attendance', 'YOUR RECORD', `<div class="table-wrap"><table><thead><tr><th>SUBJECT</th><th>CLASSES HELD</th><th>ATTENDED</th><th>ATTENDANCE</th></tr></thead><tbody>${subjectRows || '<tr><td colspan="4">Your attendance will appear here when recorded.</td></tr>'}</tbody></table></div><p class="policy-note">Attendance is recorded by your teacher. Contact your department if a class entry needs review.</p>`)}
    ${panel('Recent class records', 'LATEST ENTRIES', `<div class="table-wrap"><table><thead><tr><th>DATE</th><th>SUBJECT</th><th>STATUS</th></tr></thead><tbody>${recent || '<tr><td colspan="3">No attendance entries yet.</td></tr>'}</tbody></table></div>`)}
  `;
}

function teacherAttendance(data) {
  if (!data.subjects.length) return emptyState('No subjects assigned', 'Ask the administrator to connect a subject to your account.');
  return data.subjects.map((subject) => {
    const students = subject.students.map((student) => `<tr><td><span class="table-person"><i class="person-initial">${escapeHtml(student.name.slice(0, 1).toUpperCase())}</i><strong>${escapeHtml(student.name)}</strong></span></td><td>${escapeHtml(student.email)}</td><td><select class="attendance-select" name="student-${student.id}" data-student-id="${student.id}" required><option value="">Choose status</option><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option></select></td></tr>`).join('');
    return panel(subject.name, `${subject.class_name} · ${subject.student_count} STUDENTS`, `<form data-form="mark-attendance" data-subject-id="${subject.id}"><div class="attendance-form-head"><label>Class date<input type="date" name="date" value="${todayInput()}" required /></label><small>Mark every student, then save the register.</small></div><div class="table-wrap"><table><thead><tr><th>STUDENT</th><th>EMAIL</th><th>STATUS</th></tr></thead><tbody>${students || '<tr><td colspan="3">No active students enrolled in this class.</td></tr>'}</tbody></table></div>${students ? '<button class="primary-action attendance-save" type="submit">Save attendance ${icon("i-check")}</button>' : ''}</form>`);
  }).join('');
}

function teacherAssignments(data) {
  const options = data.subjects.map((subject) => `<option value="${subject.id}">${escapeHtml(subject.name)} · ${escapeHtml(subject.class_name)}</option>`).join('');
  const cards = data.assignments.map((assignment) => `<article class="assignment-card"><div class="assignment-card-icon">${icon('i-clipboard')}</div><div class="assignment-card-main"><h3>${escapeHtml(assignment.title)}</h3><p class="important-message">${escapeHtml(assignment.description || 'No extra instructions.')}</p>${assignment.attachment_name ? attachmentLink(`/api/assignments/${assignment.id}/attachment`, assignment.attachment_name, 'View assignment file') : ''}<small>${escapeHtml(assignment.department || state.user.department || 'Department not set')} · ${escapeHtml(assignment.subject_name)} · Due ${dateLabel(assignment.due_at)}</small></div><div class="submission-count"><strong>${assignment.submission_count}/${assignment.student_count}</strong><small>submitted</small></div></article>`).join('');
  const submissions = data.submissions.map((submission) => `<article class="review-response"><div class="review-response-heading"><strong>${escapeHtml(submission.student_name)}</strong><small>${escapeHtml(submission.assignment_title)} · ${escapeHtml(submission.subject_name)}</small><time>${dateLabel(submission.submitted_at)}</time></div><p>${escapeHtml(submission.answer)}</p></article>`).join('');
  return `
    <div class="portal-columns teacher-assign-columns">
      ${panel('Post an assignment', 'CREATE CLASSWORK', `<form class="portal-form" data-form="create-assignment"><label>Department<input value="${escapeHtml(state.user.department || 'Department not set')}" readonly /></label><label>Subject<select name="subjectId" required><option value="">Choose one of your assigned subjects</option>${options}</select></label><label>Assignment title<input name="title" maxlength="160" required placeholder="e.g. Unit 3 practice worksheet" /></label><label>Due date<input type="date" name="dueAt" min="${todayInput()}" required /></label><label>Important instructions<textarea name="description" rows="4" maxlength="4000" placeholder="Write the instructions students should notice."></textarea></label><label class="upload-field">PDF or image attachment<input type="file" name="attachment" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/png,image/jpeg,image/webp,image/gif" /><small>Optional · PDF, PNG, JPG, WEBP, or GIF · up to 8 MB</small></label><button class="primary-action" type="submit">Post assignment ${icon('i-plus')}</button></form>`)}
      ${panel('Assignment notes', 'FOR YOUR CLASS', `<div class="guidance-card"><span>${icon('i-spark')}</span><div><strong>Keep instructions clear</strong><p>Include what students need to submit and how it will be reviewed. Students can submit a written response from their portal.</p></div></div><div class="guidance-card"><span>${icon('i-clock')}</span><div><strong>Track submissions</strong><p>Each assignment shows how many students have submitted their work.</p></div></div>`)}
    </div>
    ${panel('Assignments for your classes', 'POSTED CLASSWORK', cards || emptyState('No assignments yet', 'Create an assignment for one of your subjects above.'))}
    ${panel('Student responses', 'RECENT SUBMISSIONS', submissions || emptyState('No responses yet', 'Student assignment submissions will appear here.'))}
  `;
}

function studentAssignments(data) {
  const cards = data.assignments.map((assignment) => `<article class="student-assignment ${assignment.submitted_at ? 'is-submitted' : ''}"><div class="assignment-card-icon">${icon('i-clipboard')}</div><div class="student-assignment-content"><div class="student-assignment-heading"><div><span class="assignment-subject">${escapeHtml(assignment.department || assignment.subject_name)}${assignment.department ? ` · ${escapeHtml(assignment.subject_name)}` : ''}</span><h3>${escapeHtml(assignment.title)}</h3></div><span class="assignment-state ${assignment.submitted_at ? 'submitted' : 'pending'}">${assignment.submitted_at ? 'Submitted' : `Due ${dateLabel(assignment.due_at, { day: 'numeric', month: 'short' })}`}</span></div><p class="important-message">${escapeHtml(assignment.description || 'Your teacher has not added extra instructions.')}</p>${assignment.attachment_name ? attachmentLink(`/api/assignments/${assignment.id}/attachment`, assignment.attachment_name, 'Open assignment file') : ''}${assignment.submitted_at ? `<div class="submitted-answer"><strong>Your response</strong><p>${escapeHtml(assignment.submission)}</p><small>Submitted ${dateLabel(assignment.submitted_at)}</small></div>` : `<form class="submission-form" data-form="submit-assignment"><input type="hidden" name="assignmentId" value="${assignment.id}" /><label for="answer-${assignment.id}">Your response</label><textarea id="answer-${assignment.id}" name="answer" rows="3" maxlength="5000" required placeholder="Write your response here…"></textarea><button class="secondary-action" type="submit">Submit work ${icon('i-arrow')}</button></form>`}</div></article>`).join('');
  return panel('My assignments', 'CLASSWORK & SUBMISSIONS', cards || emptyState('No assignments yet', 'Your teacher’s assignments will appear here.'));
}

function studentTimetable(data) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const grouped = new Map();
  data.timetable.forEach((slot) => {
    const day = Number(slot.day_of_week);
    if (!grouped.has(day)) grouped.set(day, []);
    grouped.get(day).push(slot);
  });
  const groups = [...grouped.entries()].sort((a, b) => a[0] - b[0]).map(([day, slots]) => `<section class="day-schedule"><h3>${days[day]} ${day === new Date().getDay() ? '<span>Today</span>' : ''}</h3>${slots.map((slot) => `<article class="timetable-card"><div class="timetable-time"><strong>${escapeHtml(slot.start_time)}</strong><small>${escapeHtml(slot.end_time)}</small></div><span class="timetable-divider"></span><div><strong>${escapeHtml(slot.subject_name)}</strong><small>${icon('i-pin')} ${escapeHtml(slot.room || 'Room to be announced')}</small></div></article>`).join('')}</section>`).join('');
  return panel('Weekly timetable', 'YOUR CLASS SCHEDULE', `<div class="weekly-schedule">${groups || emptyState('No timetable published', 'Your college timetable will appear here when it is ready.')}</div>`);
}

function noticesView(data) {
  const isAdmin = state.user.role === 'admin';
  const isTeacher = state.user.role === 'teacher';
  let createForm = '';
  if (isAdmin) {
    const classes = data.classes.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('');
    createForm = panel('Publish a college notice', 'ADMIN ANNOUNCEMENT', `<form class="portal-form" data-form="create-notice"><label>Notice title<input name="title" required maxlength="140" placeholder="e.g. Library hours this week" /></label><label>Message<textarea name="body" rows="4" required maxlength="3000" placeholder="Write the details for your campus…"></textarea></label><label>Audience<select name="audience" required><option value="all">Everyone</option><option value="students">Students</option><option value="teachers">Teachers</option><option value="class">One class</option></select></label><label>Class for class-only notices<select name="classId"><option value="">Choose a class</option>${classes}</select></label><label class="upload-field">Brochure or notice attachment<input type="file" name="attachment" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/png,image/jpeg,image/webp,image/gif" /><small>Optional · PDF or image · up to 8 MB</small></label><button class="primary-action" type="submit">Publish notice ${icon('i-bell')}</button></form>`);
  } else if (isTeacher) {
    const options = data.subjects.map((subject) => `<option value="${subject.id}">${escapeHtml(subject.name)} · ${escapeHtml(subject.class_name)}</option>`).join('');
    createForm = panel('Post to your class', 'TEACHER ANNOUNCEMENT', `<form class="portal-form" data-form="create-notice"><label>Subject<select name="subjectId" required><option value="">Choose a subject</option>${options}</select></label><label>Notice title<input name="title" required maxlength="140" placeholder="e.g. Bring your lab record" /></label><label>Message<textarea name="body" rows="4" required maxlength="3000" placeholder="Write the announcement for your class…"></textarea></label><label class="upload-field">Brochure or notice attachment<input type="file" name="attachment" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/png,image/jpeg,image/webp,image/gif" /><small>Optional · PDF or image · up to 8 MB</small></label><button class="primary-action" type="submit">Post class notice ${icon('i-bell')}</button></form>`);
  }
  return `${createForm}${panel('Notice board', 'CAMPUS UPDATES', renderNoticeList(data.notices) || emptyState('No notices yet', 'College notices and class updates will show here.'))}`;
}

function profileView() {
  const user = state.user;
  const collegeOptions = (state.data?.collegeCampuses || []).map((item) => `<option value="${escapeHtml(item)}" ${user.campusName === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
  const courseOptions = (state.data?.studentCourses || []).map((item) => `<option value="${escapeHtml(item)}" ${user.course === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
  const languageOptions = (state.data?.studentLanguages || []).map((item) => `<option value="${escapeHtml(item)}" ${user.language === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
  const currentSemester = semesterValue(user.yearSemester);
  const semesterOptions = SEMESTER_OPTIONS.map((item) => `<option value="${escapeHtml(item)}" ${currentSemester === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
  const studentFields = user.role === 'student' ? `
    <label>UUCMS ID <small>(optional if not assigned yet)</small><input name="uucmsId" maxlength="40" value="${escapeHtml(user.uucmsId)}" /></label>
    <label>Date of birth<input name="dateOfBirth" type="date" max="${todayInput()}" required value="${escapeHtml(user.dateOfBirth)}" /></label>
    <label>Student phone<input name="phone" type="tel" maxlength="24" required value="${escapeHtml(user.phone)}" /></label>
    <label>Parent / guardian name<input name="parentName" maxlength="120" required value="${escapeHtml(user.parentName)}" /></label>
    <label>Parent / guardian phone<input name="parentPhone" type="tel" maxlength="24" required value="${escapeHtml(user.parentPhone)}" /></label>
    <label>College / campus<select name="campusName" required><option value="">Choose your college</option>${collegeOptions}</select></label>
    <label class="profile-full">Course<select name="course" required><option value="">Choose your course</option>${courseOptions}</select></label>
    <label class="profile-full">Language<select name="language" required><option value="">Choose Kannada or Hindi</option>${languageOptions}</select></label>
    <label class="profile-full">Semester<select name="yearSemester" required><option value="">Choose semester</option>${semesterOptions}</select></label>
    <label>PIN code<input name="pincode" type="text" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required value="${escapeHtml(user.pincode)}" /></label>
    <label>Landmark<input name="landmark" maxlength="200" required value="${escapeHtml(user.landmark)}" placeholder="Nearby landmark" /></label>
    <label class="profile-full">Home address<textarea name="address" rows="3" maxlength="500" required placeholder="House, street, area, city">${escapeHtml(user.address)}</textarea></label>
  ` : '';
  const teacherFields = user.role === 'teacher' ? `<label>Contact phone <small>(optional)</small><input name="phone" type="tel" maxlength="24" value="${escapeHtml(user.phone)}" /></label><label>Class stream<input value="${escapeHtml(user.stream || 'Not assigned')}" readonly /></label><label>Department<input value="${escapeHtml(user.department || 'Not assigned')}" readonly /></label>` : '';
  return `
    ${panel('Edit profile', 'YOUR ACCOUNT', `<form class="portal-form profile-form" data-form="update-profile"><label>Full name<input name="name" required maxlength="120" value="${escapeHtml(user.name)}" /></label><label>Email address<input name="email" type="email" required maxlength="190" value="${escapeHtml(user.email)}" /></label>${studentFields}${teacherFields}<label>Account type<input value="${escapeHtml(roleName(user.role))}" readonly /></label>${user.className ? `<label>Class / section<input value="${escapeHtml(user.className)}" readonly /></label>` : ''}<button class="primary-action" type="submit">Save profile ${icon('i-check')}</button></form>`)}
    ${panel('Password settings', 'ACCOUNT SECURITY', `<details class="password-disclosure"><summary class="secondary-action">Change password ${icon('i-shield')}</summary><form class="portal-form security-form" data-form="change-password"><p class="password-guidance">Enter your current password, then choose and confirm a new password. Passwords must be at least 12 characters.</p><label>Current password<div class="input-wrap"><span class="input-leading">●</span><input id="profile-current-password" name="currentPassword" type="password" autocomplete="current-password" required /><button class="password-toggle" type="button" data-toggle-password="profile-current-password" aria-label="Show current password">Show</button></div></label><label>New password<div class="input-wrap"><span class="input-leading">●</span><input id="profile-new-password" name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required /><button class="password-toggle" type="button" data-toggle-password="profile-new-password" aria-label="Show new password">Show</button></div></label><label>Confirm new password<div class="input-wrap"><span class="input-leading">●</span><input id="profile-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required /><button class="password-toggle" type="button" data-toggle-password="profile-confirm-password" aria-label="Show confirmed password">Show</button></div></label><button class="primary-action" type="submit">Update password ${icon('i-shield')}</button></form></details>`)}
    ${panel('Sign out', 'SESSION', `<p class="profile-signout-copy">Sign out of Class Flow on this device.</p><button class="secondary-action" type="button" data-logout>${icon('i-logout')} Sign out</button>`)}
  `;
}

function renderNoticeList(notices) {
  if (!notices?.length) return emptyState('No notices yet', 'Announcements for your campus will appear here.');
  const canDelete = state.user?.role === 'admin';
  return `<div class="notice-feed">${notices.map((notice) => `<article class="notice-feed-item"><span class="notice-symbol">${icon('i-bell')}</span><div class="notice-feed-copy"><div class="notice-feed-title"><div class="notice-feed-heading-copy"><strong>${escapeHtml(notice.title)}</strong><small>${escapeHtml(notice.audience === 'class' ? notice.class_name || 'Class notice' : notice.audience)} · ${dateLabel(notice.created_at)}</small></div>${canDelete ? `<button class="notice-delete-button" type="button" data-delete-notice="${notice.id}" aria-label="Delete notification: ${escapeHtml(notice.title)}">Delete</button>` : ''}</div><p>${escapeHtml(notice.body)}</p>${notice.attachment_name ? attachmentLink(`/api/notices/${notice.id}/attachment`, notice.attachment_name, 'View brochure or notice file') : ''}${notice.author_name ? `<small class="notice-author">Posted by ${escapeHtml(notice.author_name)}</small>` : ''}</div></article>`).join('')}</div>`;
}

function attachmentLink(url, name, label = 'Open attachment') {
  return `<a class="attachment-link" href="${url}" target="_blank" rel="noopener noreferrer"><span class="attachment-link-icon">${icon('i-book')}</span><span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(name)}</small></span>${icon('i-arrow')}</a>`;
}

async function refreshDashboard() {
  state.data = await request('/api/dashboard');
  state.user = state.data.user;
  renderPortal();
}

async function boot() {
  try {
    const result = await request('/api/me');
    const registerPath = window.location.pathname.replace(/\/+$/, '') === '/register';
    if (result.user) {
      if (registerPath) window.history.replaceState(null, '', '/');
      state.user = result.user;
      state.csrfToken = result.csrfToken;
      await refreshDashboard();
    } else if (registerPath) {
      const options = await request('/api/register/options');
      renderRegister('', options.colleges || [], options.courses || [], options.languages || []);
    } else {
      renderLogin();
    }
  } catch (error) {
    renderLogin('The portal server could not be reached. Start Class Flow with node server.js, then reload this page.');
  }
}

async function handleSubmit(event) {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const kind = form.dataset.form;
  const values = Object.fromEntries(new FormData(form).entries());
  const submit = form.querySelector('[type="submit"]');
  if (submit) { submit.disabled = true; submit.classList.add('is-loading'); }
  try {
    if (kind === 'login') {
      const result = await request('/api/login', { method: 'POST', body: { email: values.email, password: values.password } });
      state.user = result.user;
      state.csrfToken = result.csrfToken;
      state.view = 'overview';
      state.editUserId = null;
      state.editUserDraft = null;
      state.teacherCreateDraft = null;
      state.passwordResetUserId = null;
      state.flash = { type: 'success', message: `Welcome, ${result.user.name.split(' ')[0]}.` };
      await refreshDashboard();
      return;
    }
    if (kind === 'register') {
      if (values.password !== values.confirmPassword) throw new Error('The passwords do not match.');
      await request('/api/register', {
        method: 'POST',
        body: {
          name: values.name,
          email: values.email,
          uucmsId: values.uucmsId,
          dateOfBirth: values.dateOfBirth,
          phone: values.phone,
          parentName: values.parentName,
          parentPhone: values.parentPhone,
          address: values.address,
          pincode: values.pincode,
          landmark: values.landmark,
          campusName: values.campusName,
          course: values.course,
          yearSemester: values.yearSemester,
          language: values.language,
          password: values.password,
        },
      });
      window.history.replaceState(null, '', '/');
      renderLogin('Registration received. The college administrator must approve your account before you can sign in.', 'success');
      return;
    }
    if (kind === 'assign-student-class') await request('/api/users/class', { method: 'POST', body: values });
    else if (kind === 'create-user') {
      state.teacherCreateDraft = { name: values.name, email: values.email, phone: values.phone, stream: values.stream, department: values.department };
      await request('/api/users', { method: 'POST', body: values });
      state.teacherCreateDraft = null;
    }
    else if (kind === 'update-teacher') {
      state.editUserDraft = values;
      await request('/api/users/teacher', { method: 'POST', body: values });
      state.editUserId = null;
      state.editUserDraft = null;
    }
    else if (kind === 'admin-reset-password') {
      if (values.newPassword !== values.confirmPassword) throw new Error('The new passwords do not match.');
      await request('/api/users/password', { method: 'POST', body: values });
      state.passwordResetUserId = null;
    }
    else if (kind === 'create-class') await request('/api/classes', { method: 'POST', body: values });
    else if (kind === 'create-subject') await request('/api/subjects', { method: 'POST', body: values });
    else if (kind === 'assign-teacher') await request('/api/subject-assignment', { method: 'POST', body: values });
    else if (kind === 'create-slot') await request('/api/timetable', { method: 'POST', body: values });
    else if (kind === 'create-notice') await requestUpload('/api/notices', new FormData(form));
    else if (kind === 'create-assignment') await requestUpload('/api/assignments', new FormData(form));
    else if (kind === 'submit-assignment') await request('/api/submissions', { method: 'POST', body: values });
    else if (kind === 'change-password') {
      if (values.newPassword !== values.confirmPassword) throw new Error('The new passwords do not match.');
      await request('/api/password', { method: 'POST', body: { currentPassword: values.currentPassword, newPassword: values.newPassword } });
    }
    else if (kind === 'update-profile') {
      const profile = { name: values.name, email: values.email };
      if (state.user.role === 'student') {
        Object.assign(profile, {
          uucmsId: values.uucmsId,
          dateOfBirth: values.dateOfBirth,
          phone: values.phone,
          parentName: values.parentName,
          parentPhone: values.parentPhone,
          address: values.address,
          pincode: values.pincode,
          landmark: values.landmark,
          campusName: values.campusName,
          course: values.course,
          yearSemester: values.yearSemester,
          language: values.language,
        });
      } else if (state.user.role === 'teacher') {
        profile.phone = values.phone;
      }
      const result = await request('/api/profile', { method: 'POST', body: profile });
      state.user = result.user;
    }
    else if (kind === 'mark-attendance') {
      const records = [...form.querySelectorAll('[data-student-id]')].map((select) => ({
        studentId: select.dataset.studentId,
        status: select.value,
      }));
      await request('/api/attendance', {
        method: 'POST',
        body: { subjectId: form.dataset.subjectId, date: values.date, records },
      });
    }
    const successMessages = {
      'assign-student-class': 'Student class assigned.',
      'create-user': 'Teacher login created and active. Assign class subjects before the teacher posts assignments, then give the teacher the college email and temporary password directly.',
      'update-teacher': 'Teacher details updated.',
      'admin-reset-password': 'Password updated. The account has been signed out on other devices.',
      'create-class': 'Class created.',
      'create-subject': 'Subject created and teacher assignment saved.',
      'assign-teacher': 'Teacher assignment saved.',
      'create-slot': 'Timetable slot added.',
      'create-notice': 'Notice published.',
      'create-assignment': 'Assignment posted to the class.',
      'submit-assignment': 'Your response was submitted.',
      'change-password': 'Password updated. Your current session stays active.',
      'update-profile': 'Profile updated.',
      'mark-attendance': 'Attendance saved for the selected class date.',
    };
    state.flash = { type: 'success', message: successMessages[kind] || 'Saved.' };
    await refreshDashboard();
  } catch (error) {
    state.flash = { type: 'error', message: error.message };
    if (state.user && state.data) renderPortal();
    else if (kind === 'register') {
      showRegistrationError(error.message);
      if (submit) { submit.disabled = false; submit.classList.remove('is-loading'); }
    }
    else renderLogin(error.message);
  }
}

app.addEventListener('submit', handleSubmit);
app.addEventListener('input', (event) => {
  if (event.target.matches('[data-account-search]')) applyAdminAccountFilters();
});
app.addEventListener('change', (event) => {
  if (event.target.matches('[data-account-stream], [data-account-role]')) applyAdminAccountFilters();
});

app.addEventListener('click', async (event) => {
  const menuToggle = event.target.closest('[data-menu-toggle]');
  if (menuToggle) {
    const menu = document.getElementById('portal-menu');
    const open = menuToggle.getAttribute('aria-expanded') === 'true';
    menuToggle.setAttribute('aria-expanded', String(!open));
    menuToggle.setAttribute('aria-label', open ? 'Open navigation menu' : 'Close navigation menu');
    menu.hidden = open;
    return;
  }

  const refreshButton = event.target.closest('[data-refresh-dashboard]');
  if (refreshButton && state.user?.role === 'admin') {
    refreshButton.disabled = true;
    try {
      await refreshDashboard();
      state.flash = { type: 'success', message: 'Student registrations refreshed.' };
      renderPortal();
    } catch (error) {
      state.flash = { type: 'error', message: error.message };
      if (state.user && state.data) renderPortal();
      else renderLogin(error.message);
    }
    return;
  }

  const viewButton = event.target.closest('[data-view]');
  if (viewButton && state.user) {
    event.preventDefault();
    const requestedView = viewButton.dataset.view;
    const availableViews = (viewsByRole[state.user.role] || []).map(([key]) => key);
    if (!availableViews.includes(requestedView)) return;
    state.view = requestedView;
    state.editUserId = null;
    state.editUserDraft = null;
    state.teacherCreateDraft = null;
    state.passwordResetUserId = null;
    state.flash = null;
    renderPortal();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const editUserButton = event.target.closest('[data-edit-user]');
  if (editUserButton && state.user?.role === 'admin') {
    state.editUserId = Number(editUserButton.dataset.editUser);
    state.editUserDraft = null;
    renderPortal();
    return;
  }

  if (event.target.closest('[data-cancel-edit-user]') && state.user?.role === 'admin') {
    state.editUserId = null;
    state.editUserDraft = null;
    renderPortal();
    return;
  }

  const resetPasswordButton = event.target.closest('[data-open-password-reset]');
  if (resetPasswordButton && state.user?.role === 'admin') {
    state.passwordResetUserId = Number(resetPasswordButton.dataset.openPasswordReset);
    renderPortal();
    return;
  }

  if (event.target.closest('[data-cancel-password-reset]') && state.user?.role === 'admin') {
    state.passwordResetUserId = null;
    renderPortal();
    return;
  }

  const passwordToggle = event.target.closest('[data-toggle-password]');
  if (passwordToggle) {
    const field = document.getElementById(passwordToggle.dataset.togglePassword || 'login-password');
    if (field) {
      const visible = field.type === 'password';
      field.type = visible ? 'text' : 'password';
      passwordToggle.textContent = visible ? 'Hide' : 'Show';
      passwordToggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    }
    return;
  }

  if (event.target.closest('[data-logout]')) {
    try { await request('/api/logout', { method: 'POST', body: {} }); } catch {}
    state.user = null;
    state.data = null;
    state.csrfToken = '';
    state.view = 'overview';
    state.flash = null;
    state.editUserId = null;
    state.editUserDraft = null;
    state.passwordResetUserId = null;
    renderLogin();
    return;
  }

  const deleteNoticeButton = event.target.closest('[data-delete-notice]');
  if (deleteNoticeButton && state.user?.role === 'admin') {
    event.preventDefault();
    if (!window.confirm('Delete this notification for everyone? This cannot be undone.')) return;
    deleteNoticeButton.disabled = true;
    deleteNoticeButton.textContent = 'Deleting…';
    try {
      await request(`/api/notices/${deleteNoticeButton.dataset.deleteNotice}`, { method: 'DELETE' });
      state.flash = { type: 'success', message: 'Notification deleted.' };
      await refreshDashboard();
    } catch (error) {
      const isOldServer = error.message.toLowerCase().includes('api route does not exist');
      state.flash = {
        type: 'error',
        message: isOldServer
          ? 'The Class Flow server needs a restart to enable notification deletion. Stop it with Ctrl+C, run node server.js again, then refresh this page.'
          : error.message,
      };
      renderPortal();
    }
    return;
  }

  const statusButton = event.target.closest('[data-user-status]');
  if (statusButton && state.user?.role === 'admin') {
    const active = statusButton.dataset.active === 'true';
    try {
      await request('/api/users/status', { method: 'POST', body: { userId: statusButton.dataset.userStatus, active } });
      state.flash = { type: 'success', message: active ? 'Account approved and access enabled.' : 'Account deactivated and sessions cleared.' };
      await refreshDashboard();
    } catch (error) {
      state.flash = { type: 'error', message: error.message };
      renderPortal();
    }
    return;
  }

  const deleteSlot = event.target.closest('[data-delete-slot]');
  if (deleteSlot && ['admin', 'teacher'].includes(state.user?.role)) {
    try {
      await request(`/api/timetable/${deleteSlot.dataset.deleteSlot}`, { method: 'DELETE' });
      state.flash = { type: 'success', message: 'Timetable slot removed.' };
      await refreshDashboard();
    } catch (error) {
      state.flash = { type: 'error', message: error.message };
      renderPortal();
    }
  }
});

document.addEventListener('click', (event) => {
  const menu = document.getElementById('portal-menu');
  const toggle = document.querySelector('[data-menu-toggle]');
  if (!menu || menu.hidden || menu.contains(event.target) || toggle?.contains(event.target)) return;
  menu.hidden = true;
  toggle?.setAttribute('aria-expanded', 'false');
  toggle?.setAttribute('aria-label', 'Open navigation menu');
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const menu = document.getElementById('portal-menu');
  const toggle = document.querySelector('[data-menu-toggle]');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  toggle?.setAttribute('aria-expanded', 'false');
  toggle?.setAttribute('aria-label', 'Open navigation menu');
  toggle?.focus();
});

boot();
