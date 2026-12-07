# Restore student and school sign-in securely

## What is confirmed
- Student login, individual student signup, student progress saving and leaderboards are blocked. The website checks student credentials and saves progress directly from the visitor's browser, but student and progress records are now admin-only.
- Institution login and signup are blocked for the same reason. Institution dashboards and student lists also stop loading.
- Simply reopening those records would expose student details, mobile numbers, passwords and institution password hashes to anyone.

## What will change
1. **Sign-in checks happen securely on the server.** Students keep using username or mobile number plus password. Schools and institutions keep using email plus password.
2. **Each successful sign-in gets a real secure session.** The website stops trusting a browser-saved login record.
3. **Existing accounts keep working.** On first successful sign-in, the 24 existing student accounts and 2 institution accounts are linked to secure sign-in accounts. Nobody has to sign up again.
4. **Passwords stop being readable.** Existing plain student passwords are converted to secure password storage, and no screen or download will show them again.
5. **Access stays private:**
   - Students see and save only their own profile, progress, quiz attempts, reading, worksheets and coding work.
   - Institutions see and manage only their own profile, students, course access, payments and reports.
   - Admins keep full access.
   - Course content stays public only when it is published.
6. **Signups go through the server too.** New individual students and institutions are created there, with checks for duplicates and valid details.
7. **Student credentials created by institutions change.** Institutions get a one-time password when they add a student or reset one. That password is not stored as readable text.
8. **Leaderboards get a safe public view.** They show only the details needed to rank students, never contact details or credentials.

## Checks before completion
- A school student signs in, opens a course, saves progress, reloads and still sees the progress.
- An individual student signs up, signs in again, and saves a quiz attempt.
- An institution signs in, sees only its own students, adds a student and opens reports.
- Signed-out visitors and other accounts cannot read private records.
- Admin video and course editing still works.

## Technical details
- Add backend functions for student/institution sign-in, signup and institution-managed student creation/reset. Validate every input, use the service role only on the server, and return Cloud Auth sessions.
- Add owner-link columns from `students` and `institution_accounts` to Cloud Auth user IDs, plus indexes and unique constraints.
- Replace admin-only policies with owner/admin policies on student, progress, coding and institution tables. Use institution membership through `institution_students`.
- Move credential data out of owner-readable rows or block it with column-safe views. Treat `temp_password` and `password_hash` as deprecated readable credentials after migration.
- Update `useStudentAuth`, `useInstitutionAuth`, signup pages, institution student management, leaderboard and progress queries to use the verified session.
- Add focused tests for owner access, cross-account denial and legacy credential sign-in.
