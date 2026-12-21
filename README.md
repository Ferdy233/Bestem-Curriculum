# BeSTEM Curriculum Manager

The staff system for BeSTEM Innovation Hub, used by admins and instructors.

- **Curriculum:** programs → levels → modules → lessons, each lesson with objectives, activities and materials.
- **Terms:** an academic calendar. Every class belongs to a term, and closing a term locks its records.
- **Students:** admission numbers (BST-2026-0001, …), gender, status (active/inactive/graduated), guardian details, CSV import and export.
- **Schools:** the partner schools and centres where BeSTEM teaches, with a contact person, each school's classes, instructors and weekly timetable.
- **Classes:** a cohort at one school taking one level in one term, with an instructor and enrolled students. Instructors add the classes they teach themselves; admins see every class.
- **Timetable:** admins set weekly slots, e.g. *Wednesdays 14:00–15:30, Lab 2*. Each slot creates a dated session every week until the end of the term.
  - Admins can cancel, reschedule or reassign (cover) a single session, or add a one-off.
  - Double-booking an instructor is flagged, and the admin can override it.
- **Email reminders:** instructors get a morning summary (today's sessions, reports due, reports sent back) and a reminder before each session. Admins can also send a reminder by hand.
- **Session reports:** after each session the instructor reports the lesson taught, a summary, challenges, next steps and attendance.
  - Admins approve each report or send it back with a comment, which is emailed to the instructor.
  - Missing reports are listed per instructor.
- **Sessions & attendance:** record each class meeting and the lesson taught, then mark present, late, absent or excused.
- **Assessments & grades:** quizzes, projects and exams, each in a weighted category such as Classwork 30%, Projects 30%, End-of-term 40%.
- **Results:** weighted final scores, letter grades, class positions and remarks, worked out automatically.
  - Workflow: the instructor **submits**, then an admin **approves & publishes**. Published results are frozen.
- **Report cards:** printable A4 report card per student (print or save as PDF), plus CSV export of class results.
- **Website feed:** published programs appear in the public website's curriculum section.

## Roles

| | Admin | Instructor |
|---|---|---|
| View curriculum | ✓ | ✓ |
| Edit curriculum, terms, grading settings, staff accounts | ✓ | — |
| Schools, timetable slots, cancel/reschedule sessions | ✓ | view own timetable |
| Create classes | ✓ | own classes (school is required) |
| Enrol students, register new students | ✓ | own classes |
| Import, export and delete student records | ✓ | — |
| Write session reports | ✓ | own sessions |
| Review session reports, send reminders | ✓ | — |
| Sessions, attendance, assessments, grades, remarks | all classes | own classes only |
| Submit results for approval | ✓ | own classes |
| Approve & publish / return results to draft, write head's remark | ✓ | — |
| See students | all | those in own classes |

## Results workflow and locking

1. **Draft:** the instructor records attendance, enters grades and writes remarks.
2. **Submitted:** the instructor clicks *Submit for approval*. The class is then read-only for the instructor, but admins can still edit it.
3. **Published:** an admin clicks *Approve & publish*. Scores, grades, positions and attendance are frozen as they stand, so later changes to grades or weights don't alter them. Nobody can edit the class until an admin clicks *Return to draft*.
4. **Term closed:** when every class in a term is published, an admin can close the term, which locks all of it. Reopening is possible.

Submitting or publishing with ungraded assessments asks for confirmation first, because those students' results are worked out without the missing assessments.

Grading (Admin → Grading & settings):
- Assessment categories and weights, which must add up to 100%.
- The grade scale. Default: A 80+, B 70+, C 60+, D 50+, E 40+, F below 40.
- Whether report cards show class positions.
- The name, address and footnote printed on report cards.

## Timetable, reminders and reports

- **Slots and sessions.** A slot repeats weekly between its start and end dates (the class's term by default). Editing a slot re-creates only the future sessions nobody has touched. Sessions that were cancelled, moved, given attendance or reported are kept.
- **Times.** Session dates and times are local to `APP_TIMEZONE` (default `Africa/Accra`).
- **Reminders.** The server checks every 5 minutes. It sends:
  - the morning summary at the time set under *Grading & settings → Instructor reminders* (default 06:30);
  - each session reminder the set number of minutes before it starts (default 60).
  - Each email is sent once. Every email is listed under *Recent emails* on the same page.
- **Email setup.** Until SMTP is configured in `server/.env`, emails are only printed to the server console and logged; nothing is sent. Use *Send me a test email* to check the setup.
- **Reports.** A report can be written on the day of the session or later. Editing a report sends it back for review. An approved report can only be changed by an admin.

## Structure

```
server/   Express + TypeScript API, Prisma ORM, PostgreSQL
web/      React + Vite + Tailwind admin app
docker-compose.yml   local PostgreSQL on port 5433
```

## Getting started

Requirements: Node 20+, Docker.

```sh
npm install
cp server/.env.example server/.env      # then set JWT_SECRET to a long random string
npm run setup                           # starts Postgres, runs migrations, seeds the curriculum + first admin
npm run dev                             # API on :4000, app on http://localhost:5174
```

Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `server/.env`. The defaults are `admin@bestem.local` / `ChangeMe123!`. **Change the password under "My account" straight away.**

The seed loads the levels and modules shown on the website today. Lesson titles are placeholders such as "Week 1: Introduction to Science — session 1"; rename them and fill in the lesson plans in the app.

To add sample students, a demo instructor and a class for trying things out:

```sh
npm run -w server db:seed -- --demo
```

Other useful commands:

```sh
npm run -w server db:studio     # browse the database in Prisma Studio
npm run -w server db:migrate    # after editing server/prisma/schema.prisma
npm run build                   # production build of both packages
```

## Connecting the public website

The website (`bestem-ignite-future-main`) reads `GET /api/public/curriculum`. That endpoint returns only programs marked **Show on the public website**: their levels and modules, with no student data.

In the website project, create `.env.local`:

```
VITE_CURRICULUM_API_URL=http://localhost:4000
```

Then add the website's origin to `CORS_ORIGINS` in `server/.env`. If the API is unreachable or nothing is published, the website falls back to its built-in curriculum content.

## Deploying

- Run the API anywhere Node runs (Render, Railway, a VPS…). Set `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` and `PORT`, then run `npm run -w server db:deploy && npm run -w server build && npm run -w server start`.
- `web/dist` is static. Serve it from any static host. Set `VITE_API_URL=https://your-api.example.com/api` at build time if the API is on a different domain.
- Use a managed PostgreSQL in production and keep regular backups, because the database holds children's records.
