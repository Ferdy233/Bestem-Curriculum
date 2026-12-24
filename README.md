# BeSTEM Management System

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
- **Admin tools:** instructor leaderboard (Excel and PDF), overdue alerts, monthly instructor report, backup and restore, and a term lock with a written override. Same-day missed clock-in alerts need the reminders endpoint called every few minutes (see below).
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
| Create classes | ✓ | own classes, at schools they already teach at |
| Enrol students, register new students | ✓ | own classes, students of their own schools |
| Import, export and delete student records | ✓ | — |
| Write session reports | ✓ | own sessions |
| Review session reports, send reminders | ✓ | — |
| Sessions, attendance, assessments, grades, remarks | all classes | own classes only |
| Submit results for approval | ✓ | own classes |
| Approve & publish / return results to draft, write head's remark | ✓ | — |
| See students | all | those in own classes |


## Community

- **News feed** (`/feed`): any staff member posts text and pictures; everyone can comment.
- **Chat** (`/chat`): private messages between two staff members. Admins can read a message only if someone it was sent to reports it.
- **Events** hold up to 30 pictures. The first is the cover. The administrator chooses whether all members can see an event or only the staff picked for it. Anyone who can see it can add photos.
- **Reports and penalties** (`/moderation`, admins): delete reported items, and give a warning, a posting ban or an account block for any number of days or with no end date. The instructor can appeal once, on the news feed or, if blocked, while signing in. An admin's verdict keeps or removes the penalty.

- Admins' posts show how many people have **seen** them; admins also see who.
- Admins can edit any post, comment or penalty. Changed posts say who edited them. Private messages can't be edited by anyone.
- **Clock-in**: instructors clock in on their front page, which saves the server's time and their location once. Weekdays from 08:00 count as late. Every late day brings a warning; 45 minutes late once, or every third late day in a month, brings an invitation to the head office. An instructor with sessions who never clocks in is marked absent when the next reminder run happens, and gets a reminder, then warnings from 3 missed sessions in a month. The limits are under Grading & settings. Save each school's map location (edit the school) and anyone who clocks in more than 300 m from the schools they teach at that day is flagged to admins; it carries no penalty. Rules in `server/src/attendanceRules.ts`.
- **Fingerprint** (passkeys, `server/src/passkeys.ts`): anyone can set up their phone's fingerprint, face or screen lock under My account, with their password. They can then sign in with it, and must use it to clock in. The site stores a public key, never a fingerprint. It works only on the address it was set up on, and changing a password removes it.
- **Staff attendance** (`/attendance`, admins only): who clocked in, when and where. Correcting a mark also takes back the warning it caused.
- **Phone alerts** for new messages, new posts, classes about to start, clock-in and attendance notices: set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (make them with `npx web-push generate-vapid-keys`), then each person turns alerts on in Chat or My account. Everyone picks up to 4 class reminders of their own under My account; the clock-in ones (20 minutes before, and once late) are automatic. On an iPhone the site must first be added to the Home Screen. Changing the keys means everyone turns alerts on again.

Pictures are shrunk in the browser and stored like lesson files, so production needs the Blob store. This version adds collections: run `npm run -w server db:push` once after deploying.

## Results workflow and locking

1. **Draft:** the instructor records attendance, enters grades and writes remarks.
2. **Submitted:** the instructor clicks *Submit for approval*. The class is then read-only for the instructor, but admins can still edit it.
3. **Published:** an admin clicks *Approve & publish*. Scores, grades, positions and attendance are frozen as they stand, so later changes to grades or weights don't alter them. Nobody can edit the class until an admin clicks *Return to draft*.
4. **Term ended:** when every class in a term is published, an admin ends the term under Terms, which locks all of it. Reopening is possible.
5. **Next term started:** the same button then starts the next term (First, Second, Third, then First again) and copies the classes and their students across. When First Term starts again, numbered classes move up one (Class 1 to Class 2). Timetable slots are not copied.

Submitting or publishing with ungraded assessments asks for confirmation first, because those students' results are worked out without the missing assessments. A student with nothing recorded in a whole category (e.g. a missed exam) is shown as **Incomplete**, with no final score, grade or position. Enter 0 if it should count as zero.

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
server/   Express + TypeScript API, Prisma ORM, MongoDB (Atlas)
web/      React + Vite + Tailwind admin app
docker-compose.yml   the old local PostgreSQL (no longer used; kept for reference)
```

## Getting started

Requirements: Node 20+ and a MongoDB database (e.g. a MongoDB Atlas cluster). Atlas must allow your IP address under **Network Access**.

```sh
npm install
cp server/.env.example server/.env      # then set DATABASE_URL, JWT_SECRET (a long random string) and SEED_ADMIN_PASSWORD
npm run setup                           # creates the collections and indexes, seeds the curriculum + first admin
npm run dev                             # API on :4000, app on http://localhost:5174
```

Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `server/.env`. There is no default password: the setup stops until you set a private one of at least 12 characters.

The seed loads the levels and modules shown on the website today. Lesson titles are placeholders such as "Week 1: Introduction to Science — session 1"; rename them and fill in the lesson plans in the app.

To add sample students, a demo instructor and a class for trying things out:

```sh
npm run -w server db:seed -- --demo
```

Other useful commands:

```sh
npm run -w server db:studio     # browse the database in Prisma Studio
npm run -w server db:push       # after editing server/prisma/schema.prisma (MongoDB has no SQL migrations)
npm run build                   # production build of both packages
npm run -w server test          # end to end checks; needs a throwaway local MongoDB replica set and a build first
```

## Connecting the public website

The website (`bestem-ignite-future-main`) reads `GET /api/public/curriculum`. That endpoint returns only programs marked **Show on the public website**: their levels and modules, with no student data.

In the website project, create `.env.local`:

```
VITE_CURRICULUM_API_URL=http://localhost:4000
```

Then add the website's origin to `CORS_ORIGINS` in `server/.env`. If the API is unreachable or nothing is published, the website falls back to its built-in curriculum content.

## Deploying on Vercel

The repo deploys as one Vercel project: the web app is served as static files from `web/dist`, and the API runs as a Vercel Function (`api/index.js` → `server/src/app.ts`). `vercel.json` sets the build, the rewrites and a daily cron job.

1. **Import the repo** in Vercel (New Project). Leave the root directory as the repo root and the framework preset as "Other". `vercel.json` supplies the build and output settings.
2. **Create a Blob store** (Storage → Blob, choose **Private** access) and connect it to the project. This adds `BLOB_STORE_ID` (or, on older stores, `BLOB_READ_WRITE_TOKEN`), which switches lesson files to Vercel Blob after the next deploy. Browsers upload straight to Blob through a presigned link from the API, so files up to `UPLOAD_MAX_MB` work despite the 4.5 MB request limit on Functions. Opening a file gives a signed link that expires after 10 minutes.
3. **Set environment variables** (Settings → Environment Variables):

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Atlas connection string, including `/bestem_curriculum`. The `mongodb+srv://` form works on Vercel. |
   | `JWT_SECRET` | A long random string (at least 16 characters). |
   | `APP_URL` | The site's address, e.g. `https://bestem.vercel.app`, used for links in emails. |
   | `CRON_SECRET` | A long random string. Vercel Cron sends it automatically. |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Phone alerts. Optional. See Community. |
   | `APP_TIMEZONE` | `Africa/Accra` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Outgoing email. Without `SMTP_HOST`, emails are only logged. Use port 587 or 465 (port 25 is blocked). |

   `CORS_ORIGINS` is only needed if another site (e.g. the public website) calls the API.
4. **Allow Vercel to reach Atlas.** Vercel Functions don't have fixed IP addresses, so in Atlas → Network Access, allow `0.0.0.0/0` and rely on a strong database password.
5. **Deploy.** The first build runs `prisma generate`, compiles the API and builds the web app. The database already has its collections; after a schema change, run `npm run -w server db:push` once from your machine.

**Reminder emails on Vercel.** There is no always-running process, so `/api/cron/reminders` replaces the 5-minute timer.
- `vercel.json` calls it once a day in the 07:00 UTC hour, which is after the default 06:30 digest time. That sends the morning digest. On the Hobby plan, a daily cron fires at some point within its hour. If you set the digest later than 07:00, move the cron too.
- The "session starting soon" and "not clocked in yet" reminders need the endpoint called every few minutes. Either change the schedule to `*/5 * * * *` (Vercel Pro), or use a free external cron such as cron-job.org to call `GET https://<your-site>/api/cron/reminders` every 5 minutes with the header `Authorization: Bearer <CRON_SECRET>`. Repeat calls are safe, because each email and alert is only sent once.

### Updating a site that is already live

1. Take a backup of the Atlas database.
2. Deploy this repo to the **same** Vercel project, so the domain and environment variables stay.
3. Add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (phone alerts) and `CRON_SECRET` if they are missing, and check a Blob store is connected. Redeploy after changing any of them.
4. From your own machine, with `DATABASE_URL` set to the live database, run `npm install && npm run -w server db:push` once. It adds the new collections and indexes. Read what it prints first: never accept a change that says data will be lost.
5. Open `/api/health`. It should answer `{"ok":true}`; otherwise it names what is missing.
6. Everyone signs in again once. Then, as an admin, add each school's logo and map location (Schools, Edit).

The server runs in Cape Town (`regions` in `vercel.json`), close to the database. Moving it away makes every page slower.

Clock-in needs `https` and the `Permissions-Policy` header in `vercel.json` (`geolocation=(self)`). Late rules apply from the first clock-in, so nobody is marked absent for earlier days.

## Deploying elsewhere (a server with a disk)

- Run the API anywhere Node runs (a VPS, Render, Railway…). Set `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` and `PORT`, then run `npm run -w server db:deploy && npm run -w server build && npm run -w server start`. `db:deploy` syncs the collections and indexes with the schema. Reminders run on a built-in 5-minute timer, and lesson files are kept in `server/uploads` unless a Blob store is configured.
- `web/dist` is static. Serve it from any static host. Set `VITE_API_URL=https://your-api.example.com/api` at build time if the API is on a different domain.

## Data safety

- Turn on backups in MongoDB Atlas, because the database holds children's records. Where the server has a fixed IP, restrict Atlas Network Access to it. Back up `server/uploads` too if lesson files are kept on disk.
- Prisma enforces the relations and cascading deletes between records, not MongoDB, so always change data through the app or Prisma rather than editing collections by hand.
