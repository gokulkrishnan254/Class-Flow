# Class Flow

Class Flow is a campus portal for Vijaya College with administrator, teacher, and student access.

## Run locally

Install Node.js 24 or later. No npm packages are required.

On the first start, set the administrator login in PowerShell. The password is stored in the database as a scrypt hash. Replace the example values with the credentials supplied for your college setup:

```powershell
$env:CLASSFLOW_ADMIN_EMAIL = "admin@yourcollege.local"
$env:CLASSFLOW_ADMIN_PASSWORD = "replace-with-a-unique-password-of-12-or-more-characters"
node server.js
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000). After the admin account has been created, you can start the app with `node server.js` in later sessions; the account remains in `data/classflow.sqlite`.

If you already ran an older Class Flow version, the first start after this update removes the old local sample teacher and student accounts and their sample class data. Set the new admin email and password in PowerShell for that first start so the old local admin account can be replaced.

## Accounts and setup

- The sign-in page’s **Register here** link opens the separate `/register` page. Student registration collects name, date of birth, phone, parent or guardian contact, email, address, six-digit PIN code, landmark, college campus, course, language, and semester I through VI. UUCMS ID is optional if the student has not received one yet. Courses are BSC, BCA, B.COM, and BBA; language choices are Kannada and Hindi. Students can register even before their class exists; new accounts stay pending until the administrator approves them in **People & accounts**. A class can be assigned before or after approval.
- Teacher accounts are created by the administrator, who selects a Science or Commerce stream and a department such as Physics, Mathematics, Computer Science, Genetics, or Chemistry. Teachers do not have a public registration link.
- Create class sections in **Classes & subjects** whenever they are ready. New student sign-ups appear in the admin home page’s **Student approvals** queue and in **People & accounts**. The administrator can approve directly from the queue or the **Student approval** column, then assign a class when it is available. The account directory can be searched by name, course, or language and filtered by role or Science / Commerce stream. Teacher details include contact phone and assigned subjects.
- Administrators assign subjects to teachers. Each teacher can publish and remove timetable slots for their assigned subjects; students in the matching class see those slots in their timetable. Administrators can also manage the complete timetable.
- Administrators and teachers can attach PDFs or common image formats to notices. Teachers can attach the same file types to assignments. Students can open files attached to notices and assignments for their class. Uploads are limited to 8 MB per file.
- Administrators can publish and delete college notifications and manage accounts. Teachers can record attendance, post assignments, add timetable slots for their subjects, and share class notices. Students can view attendance and assignments, submit written responses, and read notices.
- The student home page links to the [UUCMS portal](https://uucms.karnataka.gov.in/) and [Bengaluru City University](https://www.bcu.ac.in/).

## Data and access

- The Node.js HTTP server serves the front end and JSON API on the same origin.
- SQLite stores account and student registration details, classes, attendance, assignments and their attachments, submissions, notices and their attachments, timetable entries, and sessions in `data/classflow.sqlite`; a separate database service is not needed for this local version.
- Passwords are stored as scrypt hashes. Session cookies are HTTP only and same site; state-changing requests require a CSRF token.
- The server checks account roles before returning data or accepting changes. Student sign-up can create only student accounts; teacher accounts require an administrator.
- Assignment responses are written text. Email or push delivery, marks, and fees are not implemented yet.

For a multi-server deployment with real college data, move the database to PostgreSQL, configure HTTPS and `CLASSFLOW_SECURE_COOKIE=true`, and use unique account credentials.
