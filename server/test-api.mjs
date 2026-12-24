// End to end checks against a throwaway database. Never point this at real data: it fills the database with test records.
// DATABASE_URL="mongodb://127.0.0.1:27017/bestem_test?replicaSet=rs0" JWT_SECRET=... node server/test-api.mjs
import "dotenv/config";
import assert from "node:assert/strict";
if (!/127\.0\.0\.1|localhost/.test(process.env.DATABASE_URL ?? "")) throw new Error("Refusing to run: DATABASE_URL must be a local test database.");
// Made-up keys and a fake sender, so alerts can be checked without leaving this computer.
const { default: webpush } = await import("web-push"), keys = webpush.generateVAPIDKeys(), alerts = [];
Object.assign(process.env, { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey });
webpush.sendNotification = async (to, text) => void alerts.push([to.endpoint, JSON.parse(text).title]);
const { default: app } = await import("./dist/app.js");
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const call = async (token, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, d: t ? JSON.parse(t) : null };
};
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[1]} ${a[2]} gave ${r.status} ${JSON.stringify(r.d)}`); return r.d; };
const refused = async (status, ...a) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} ${a[2]} gave ${r.status} ${JSON.stringify(r.d)}`); return r.d; };
const login = (email, password) => ok(null, "POST", "/auth/login", { email, password }).then((r) => r.token);
const run = Date.now().toString(36);
const done = (t) => console.log("PASS", t);

try {
  const A = await login(process.env.SEED_ADMIN_EMAIL, process.env.SEED_ADMIN_PASSWORD);
  const user = async (n) => { const email = `${n}-${run}@test.local`; const u = await ok(A, "POST", "/users", { name: n, email, role: "INSTRUCTOR", password: "Password-123" }); return { id: u.id, email, token: await login(email, "Password-123") }; };
  const gl = await user("Gladys"), se = await user("Selassie");
  const today = new Date().toISOString().slice(0, 10), shift = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const term = await ok(A, "POST", "/terms", { name: `T ${run}`, academicYear: "2026/2027", startDate: shift(-80), endDate: shift(20) });
  await ok(A, "POST", `/terms/${term.id}/make-current`, {});
  const s1 = await ok(A, "POST", "/schools", { name: `North School ${run}` }), s2 = await ok(A, "POST", "/schools", { name: `South School ${run}` });
  const level = (await ok(A, "GET", "/levels"))[0];
  const mk = (name, schoolId, instructorId) => ok(A, "POST", "/classes", { name, termId: term.id, schoolId, levelId: level.id, instructorId, startDate: shift(-80), endDate: shift(20) });
  const c1 = await mk("North 1", s1.id, gl.id), c2 = await mk("South 1", s2.id, se.id);

  const kids = Array.from({ length: 336 }, (_, i) => ({ firstName: `Kid${i}`, lastName: `Test ${run}`, school: i % 2 ? s1.name : s2.name, guardianPhone: "+233 20 000 0000", admissionNo: `${run}-${i}` }));
  const t0 = Date.now();
  assert.equal((await ok(A, "POST", "/students/import", { students: kids })).created, 336);
  done(`imports 336 pupils at once (${Date.now() - t0} ms)`);
  await refused(400, A, "POST", "/students/import", { students: [kids[0]] });
  await refused(400, A, "POST", "/students", { firstName: "A", lastName: "x".repeat(5000) });
  await refused(400, A, "POST", "/schools", { name: "x".repeat(5000) });
  done("refuses duplicates and very long names");

  const all = await ok(A, "GET", `/students?q=${encodeURIComponent(run)}&status=`);
  const north = all.filter((s) => s.school === s1.name), south = all.filter((s) => s.school === s2.name);
  await refused(403, gl.token, "POST", `/classes/${c1.id}/enrollments`, { studentIds: [south[0].id] });
  await refused(403, gl.token, "POST", "/classes", { name: "Sneaky", termId: term.id, schoolId: s2.id, levelId: level.id, startDate: today });
  await refused(403, gl.token, "PATCH", `/classes/${c1.id}`, { schoolId: s2.id });
  await refused(404, gl.token, "GET", `/students/${south[0].id}`);
  assert.equal((await ok(gl.token, "GET", `/students/lookup?q=${run}`)).some((s) => s.school === s2.name), false);
  await ok(gl.token, "POST", `/classes/${c1.id}/enrollments`, { studentIds: north.slice(0, 20).map((s) => s.id) });
  await ok(gl.token, "POST", "/classes", { name: "North 2", termId: term.id, schoolId: s1.id, levelId: level.id, startDate: today });
  await ok(A, "POST", `/classes/${c2.id}/enrollments`, { studentIds: south.slice(0, 15).map((s) => s.id) });
  done("instructors reach only their own schools' pupils");
  for (const p of ["/users", "/email-log", `/terms/${term.id}/results`]) await refused(403, gl.token, "GET", p);
  await refused(403, gl.token, "GET", `/classes/${c2.id}/results`);
  await refused(403, gl.token, "POST", `/classes/${c1.id}/results/publish`, {});
  done("admin pages and other classes stay closed to instructors");

  const cats = (await ok(A, "GET", "/settings")).categories;
  const roster = north.slice(0, 20).map((s) => s.id);
  const work = await ok(gl.token, "POST", `/classes/${c1.id}/assessments`, { title: "Quiz", categoryId: cats[0].id, maxScore: 10 });
  const exam = await ok(gl.token, "POST", `/classes/${c1.id}/assessments`, { title: "Exam", categoryId: cats[2].id, maxScore: 100 });
  const put = (a, rows) => ok(gl.token, "PUT", `/assessments/${a.id}/grades`, { grades: rows });
  await put(work, roster.map((studentId) => ({ studentId, score: 8, comment: "ok" })));
  await put(exam, roster.slice(1).map((studentId, i) => ({ studentId, score: 50 + i, comment: "" })));
  await put(exam, [{ studentId: roster[1], score: 99, comment: "changed" }, { studentId: roster[2], score: null }]);
  await refused(400, gl.token, "PUT", `/assessments/${exam.id}/grades`, { grades: [{ studentId: roster[1], score: 101 }] });
  let r = await ok(gl.token, "GET", `/classes/${c1.id}/results`);
  const row = (id) => r.rows.find((x) => x.student.id === id);
  assert.equal(row(roster[1]).assessments.find((a) => a.id === exam.id).score, 99);
  for (const id of [roster[0], roster[2]]) assert.deepEqual([row(id).incomplete, row(id).finalScore, row(id).grade, row(id).position], [true, null, null, null]);
  const w = [cats[0].weight, cats[2].weight];
  assert.equal(row(roster[1]).finalScore, Math.round(((80 * w[0] + 99 * w[1]) / (w[0] + w[1])) * 10) / 10);
  done("grades save, change and clear; a missed exam is Incomplete");

  const past = await ok(gl.token, "POST", `/classes/${c1.id}/sessions`, { date: shift(-7) });
  await ok(gl.token, "PUT", `/sessions/${past.id}/attendance`, { records: roster.map((studentId) => ({ studentId, status: "PRESENT" })) });
  await ok(gl.token, "PUT", `/sessions/${past.id}/attendance`, { records: [{ studentId: roster[0], status: "ABSENT" }, { studentId: roster[1], status: null }, { studentId: roster[2], status: "LATE" }] });
  const marks = Object.fromEntries((await ok(gl.token, "GET", `/classes/${c1.id}/sessions`))[0].attendance.map((a) => [a.studentId, a.status]));
  assert.deepEqual([marks[roster[0]], marks[roster[1]], marks[roster[2]], marks[roster[3]], Object.keys(marks).length], ["ABSENT", undefined, "LATE", "PRESENT", 19]);
  await ok(A, "POST", "/timetable/slots", { classId: c1.id, dayOfWeek: new Date(Date.now() + 864e5).getUTCDay(), startTime: "09:00", endTime: "10:00", startDate: shift(1), endDate: shift(20) });
  assert.equal((await ok(A, "GET", `/classes/${c1.id}/progress`)).sessions, 1);
  assert.equal((await ok(A, "GET", "/dashboard")).termClasses.find((c) => c.id === c1.id)._count.sessions, 1);
  await ok(gl.token, "PUT", `/sessions/${past.id}/report`, { lessonId: null, summary: "We built a circuit today.", attendance: [{ studentId: roster[1], status: "PRESENT" }] });
  done("attendance saves; upcoming sessions are not counted as held");

  await ok(gl.token, "PUT", `/classes/${c1.id}/results/remarks`, { remarks: roster.map((studentId) => ({ studentId, instructorRemark: "Good", adminRemark: "not allowed" })) });
  await ok(A, "PUT", `/classes/${c1.id}/results/remarks`, { remarks: [{ studentId: roster[3], adminRemark: "Well done" }] });
  await refused(409, gl.token, "POST", `/classes/${c1.id}/results/submit`, {});
  await ok(gl.token, "POST", `/classes/${c1.id}/results/submit`, { allowMissing: true });
  await refused(423, gl.token, "PUT", `/assessments/${exam.id}/grades`, { grades: [{ studentId: roster[1], score: 1 }] });
  await ok(A, "POST", `/classes/${c1.id}/results/publish`, { allowMissing: true });
  r = await ok(gl.token, "GET", `/classes/${c1.id}/results`);
  assert.deepEqual([row(roster[3]).instructorRemark, row(roster[3]).adminRemark, row(roster[4]).adminRemark, row(roster[0]).incomplete, row(roster[1]).position], ["Good", "Well done", "", true, 1]);
  const en = (await ok(A, "GET", `/classes/${c1.id}`)).enrollments[0];
  await refused(423, gl.token, "PATCH", `/enrollments/${en.id}`, { status: "WITHDRAWN" });
  await refused(423, A, "DELETE", `/enrollments/${en.id}`);
  await ok(A, "POST", `/classes/${c1.id}/results/return`, {});
  await ok(A, "POST", `/classes/${c1.id}/results/publish`, { allowMissing: true });
  done("remarks survive submit and publish; published classes are locked");

  const m = await ok(A, "GET", "/dashboard/metrics");
  assert.deepEqual([m.sessions.held, m.results.published, m.reports.waiting, m.grades.reduce((s, g) => s + g.count, 0)], [1, 1, 1, 18]);
  assert.equal(m.attendance, 19 / 20);
  const mg = await ok(gl.token, "GET", "/dashboard/metrics");
  assert.deepEqual(mg.schools.map((s) => s.name), [s1.name]);
  done("dashboard metrics add up, and instructors see only their schools");

  assert.deepEqual((({ ok: o, result }) => [o, result])(await ok(A, "POST", `/instructors/${gl.id}/remind`, {})), [false, "LOGGED"]);
  done("a reminder that was not emailed says so");

  // Pictures, news feed, chat and penalties
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const upload = async (token, bytes = png) => {
    const form = new FormData();
    form.append("picture", new Blob([bytes]), "x.png");
    const r = await fetch(`${base}/pictures`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: r.status, id: (await r.json()).id };
  };
  const seen = (token, id) => fetch(`${base}/pictures/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => (await r.arrayBuffer(), r.status));
  assert.equal((await upload(A, Buffer.from("<script>alert(1)</script>"))).status, 400);
  const p1 = (await upload(A)).id, p2 = (await upload(A)).id;
  const event = await ok(A, "POST", "/events", { title: `Fair ${run}`, date: shift(5), instructorIds: [gl.id], pictureIds: [p2, p1] });
  assert.deepEqual(event.pictures.map((p) => p.id), [p2, p1]);
  assert.deepEqual([await seen(gl.token, p1), await seen(se.token, p1)], [200, 404]);
  const p3 = (await upload(gl.token)).id;
  await refused(404, se.token, "POST", `/events/${event.id}/pictures`, { pictureIds: [p3] });
  await ok(gl.token, "POST", `/events/${event.id}/pictures`, { pictureIds: [p3] });
  await refused(404, gl.token, "DELETE", `/pictures/${p1}`);
  assert.deepEqual((await ok(A, "PUT", `/events/${event.id}`, { title: "Fair", date: shift(5), instructorIds: [gl.id], pictureIds: [p3, p1] })).pictures.map((p) => p.id), [p3, p1]);
  assert.equal(await seen(A, p2), 404);
  const sees = async (who) => [(await ok(who.token, "GET", "/events?when=upcoming")).some((e) => e.id === event.id), (await ok(who.token, "GET", "/dashboard/metrics")).events.some((e) => e.id === event.id), (await call(who.token, "GET", `/events/${event.id}`)).status];
  const show = (forEveryone) => ok(A, "PUT", `/events/${event.id}`, { title: "Fair", date: shift(5), instructorIds: [gl.id], forEveryone });
  assert.deepEqual([await sees(se), await sees(gl)], [[false, false, 404], [true, true, 200]], "only the people picked");
  await show(true); assert.deepEqual([await sees(se), await sees(gl)], [[true, true, 200], [true, true, 200]], "all members");
  await show(false); assert.deepEqual(await sees(se), [false, false, 404], "closed again");
  await ok(A, "DELETE", `/events/${event.id}`);
  assert.equal(await seen(A, p1), 404);
  done("event pictures keep their order, respect invitations and go when the event goes");

  await refused(400, gl.token, "POST", "/posts", { body: "  " });
  const pic = (await upload(gl.token)).id;
  await refused(400, se.token, "POST", "/posts", { body: "not mine", pictureIds: [pic] });
  const post = await ok(gl.token, "POST", "/posts", { body: "<b>Hi</b>", pictureIds: [pic] });
  const note = await ok(se.token, "POST", `/posts/${post.id}/comments`, { body: "Nice" });
  const top = (await ok(se.token, "GET", "/posts"))[0];
  assert.deepEqual([top.id, top.body, top.pictures.length, top.comments[0].body], [post.id, "<b>Hi</b>", 1, "Nice"]);
  const word = await ok(A, "POST", "/posts", { body: "From the office" });
  const read = async (t) => (await ok(t, "GET", "/posts")).find((p) => p.id === word.id);
  await read(se.token);
  assert.deepEqual([(await read(se.token)).seen, (await read(se.token)).seenNames, top.seen], [1, undefined, undefined]);
  assert.deepEqual([(await read(A)).seen, (await read(A)).seenNames], [1, ["Selassie"]]);
  const device = { endpoint: `https://fcm.googleapis.com/fcm/send/${run}`, keys: { p256dh: "a", auth: "b" } };
  for (const endpoint of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com:8443/x"]) await refused(400, se.token, "POST", "/alerts", { ...device, endpoint });
  await ok(se.token, "POST", "/alerts", device);
  await ok(se.token, "POST", "/alerts", device);
  const mine = () => alerts.filter(([to]) => to === device.endpoint).map(([, title]) => title);
  await ok(se.token, "POST", "/posts", { body: "My own post" });
  assert.deepEqual(mine(), [], "nobody is alerted about their own post");
  await ok(gl.token, "POST", "/posts", { body: "Secret plans" });
  assert.deepEqual(mine(), ["New post from Gladys"]);
  await ok(se.token, "POST", "/alerts/off", { endpoint: device.endpoint });
  done("admin posts count who saw them; alerts only go to real browser services");
  await refused(403, se.token, "DELETE", `/posts/${post.id}`);
  await refused(403, gl.token, "DELETE", `/comments/${note.id}`);
  const dm = await ok(gl.token, "POST", `/chat/${se.id}`, { body: "Hello" });
  assert.equal((await ok(se.token, "GET", "/community/me")).unread, 1);
  assert.equal((await ok(se.token, "GET", `/chat/${gl.id}`)).length, 1);
  assert.equal((await ok(se.token, "GET", "/community/me")).unread, 0);
  const adminId = (await ok(A, "GET", "/auth/me")).user.id;
  assert.equal(((await ok(A, "GET", `/chat/${gl.id}`)).length), 0);
  done("posts, comments and private chat reach the right people only");

  await refused(404, A, "POST", "/community/flags", { target: "MESSAGE", targetId: dm.id, reason: "x" });
  for (const [target, targetId] of [["POST", post.id], ["MESSAGE", dm.id]]) await ok(se.token, "POST", "/community/flags", { target, targetId, reason: "Not right" });
  await refused(409, se.token, "POST", "/community/flags", { target: "POST", targetId: post.id, reason: "Again" });
  for (const [m, p, b] of [["GET", "/community/flags"], ["GET", "/community/sanctions"], ["POST", "/community/sanctions", { userId: se.id, kind: "BLOCK", days: null, reason: "x" }]]) await refused(403, gl.token, m, p, b);
  const flags = (await ok(A, "GET", "/community/flags")).filter((f) => f.open && [post.id, dm.id].includes(f.targetId));
  assert.equal(flags.length, 2);
  for (const f of flags) await ok(A, "POST", `/community/flags/${f.id}/close`, { remove: true });
  assert.deepEqual([(await ok(A, "GET", "/posts")).some((x) => x.id === post.id), await seen(A, pic), (await ok(se.token, "GET", `/chat/${gl.id}`)).length], [false, 404, 0]);
  const give = (kind, days = null) => ok(A, "POST", "/community/sanctions", { userId: gl.id, kind, days, reason: "Rule 1" });
  const verdict = (s, accept) => ok(A, "POST", `/community/sanctions/${s.id}/verdict`, { accept, verdict: "Heard" });
  await refused(400, A, "POST", "/community/sanctions", { userId: adminId, kind: "BLOCK", days: null, reason: "x" });
  await give("WARNING");
  assert.equal((await ok(gl.token, "GET", "/community/me")).sanctions.length, 1);
  await ok(gl.token, "POST", "/posts", { body: "A warning alone stops nothing" });
  for (const days of [3, null]) {
    const pause = await give("PAUSE", days);
    await refused(403, gl.token, "POST", "/posts", { body: "x" });
    await refused(403, gl.token, "POST", `/chat/${se.id}`, { body: "x" });
    assert.equal((await upload(gl.token)).status, 403);
    await refused(400, se.token, "POST", `/community/sanctions/${pause.id}/appeal`, { appeal: "Not mine" });
    await ok(gl.token, "POST", `/community/sanctions/${pause.id}/appeal`, { appeal: "I can explain" });
    await refused(400, gl.token, "POST", `/community/sanctions/${pause.id}/appeal`, { appeal: "Twice" });
    await refused(403, gl.token, "POST", `/community/sanctions/${pause.id}/verdict`, { accept: true, verdict: "x" });
    await verdict(pause, true);
    await ok(gl.token, "POST", "/posts", { body: "Back" });
  }
  const signIn = (extra) => call(null, "POST", "/auth/login", { email: gl.email, password: "Password-123", ...extra });
  const block = await give("BLOCK");
  await refused(401, gl.token, "GET", "/posts");
  assert.equal((await signIn()).d.code, "BLOCKED_CAN_APPEAL");
  assert.equal((await signIn({ appeal: "Please" })).d.code, "BLOCKED");
  await verdict(block, false);
  assert.match((await signIn()).d.error, /turned down: Heard/);
  await ok(A, "POST", `/community/sanctions/${block.id}/lift`, {});
  assert.equal((await signIn()).status, 200);
  await give("BLOCK", 1);
  assert.equal((await signIn()).status, 403);
  const realNow = Date.now;
  Date.now = () => realNow() + 2 * 864e5;
  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(RealDate.now()); } };
  assert.equal((await signIn()).status, 200);
  globalThis.Date = RealDate;
  Date.now = realNow;
  done("reports reach admins only; warnings, bans, blocks, appeals and verdicts work, and a timed block ends by itself");

  {
    const edited = await ok(gl.token, "POST", "/posts", { body: "Teh robots" });
    const note = await ok(gl.token, "POST", `/posts/${edited.id}/comments`, { body: "Nice" });
    for (const p of [`/posts/${edited.id}`, `/comments/${note.id}`]) {
      await refused(403, se.token, "PATCH", p, { body: "Hijacked", pictureIds: [] });
      await ok(A, "PATCH", p, { body: "The robots", pictureIds: [] });
    }
    const now = (await ok(se.token, "GET", "/posts")).find((x) => x.id === edited.id);
    assert.deepEqual([now.body, now.comments[0].body, now.author.id, now.editedBy === now.comments[0].editedBy && !!now.editedBy], ["The robots", "The robots", gl.id, true]);
    const long = await give("PAUSE", 30);
    await refused(403, gl.token, "PATCH", `/community/sanctions/${long.id}`, { reason: "x", days: 1 });
    const kept = await ok(A, "PATCH", `/community/sanctions/${long.id}`, { reason: "Rule 2" });
    assert.deepEqual([kept.reason, kept.until], ["Rule 2", long.until]);
    assert.ok(new Date((await ok(A, "PATCH", `/community/sanctions/${long.id}`, { reason: "Rule 2", days: 2 })).until) < new Date(long.until));
    assert.equal((await ok(A, "PATCH", `/community/sanctions/${long.id}`, { reason: "Rule 2", days: null })).until, null);
    await ok(A, "POST", `/community/sanctions/${long.id}/lift`);
    await refused(409, A, "PATCH", `/community/sanctions/${long.id}`, { reason: "x" });
    const crest = "data:image/png;base64,iVBORw0KGgo=";
    const place = await ok(A, "POST", "/schools", { name: `Logo School ${Date.now()}`, logo: crest });
    await refused(403, gl.token, "PATCH", `/schools/${place.id}`, { logo: null });
    for (const logo of ["data:image/svg+xml;base64,AAAA", "https://example.com/x.png", "data:image/png;base64," + "A".repeat(200_001)]) await refused(400, A, "PATCH", `/schools/${place.id}`, { logo });
    assert.equal((await ok(gl.token, "GET", "/schools")).find((s) => s.id === place.id).logo, crest);
    assert.equal((await ok(A, "PATCH", `/schools/${place.id}`, { logo: null })).logo, null);
  }
  done("admins can edit any post, comment, penalty and school logo; others can't, and edits show who made them");

  {
    const mark = (token, date, status, who = gl.id) => call(token, "PUT", "/staff-attendance", { date, marks: [{ userId: who, status, note: "8:10" }] });
    for (const r of [await mark(gl.token, today, "PRESENT"), await call(gl.token, "GET", "/staff-attendance")]) assert.equal(r.status, 403);
    for (const r of [await mark(A, shift(2), "PRESENT"), await mark(A, "2026-02-31", "PRESENT"), await mark(A, today, "PRESENT", "nobody")]) assert.equal(r.status, 400);
    const row = async () => (await ok(A, "GET", `/staff-attendance?date=${today}`)).people.find((p) => p.id === gl.id);
    await mark(A, today, "PRESENT");
    await mark(A, today, "LATE");
    assert.deepEqual([(await row()).status, (await row()).note, (await row()).month], ["LATE", "8:10", { LATE: 1 }]);
    await mark(A, today, null);
    assert.equal((await row()).status, null);
  }
  done("only admins can see or mark staff attendance; a day can be corrected or cleared");

  {
    const { closePastDays } = await import("./dist/attendanceRules.js");
    const { PrismaClient } = await import("@prisma/client");
    const db = new PrismaClient(), Real = Date;
    // Midday on the 5th, so that this month has no earlier marks and the 6th to 9th are in it.
    const at = (day, time) => { const t = Real.parse(`2031-04-${day}T${time}:00Z`); globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(t); } static now() { return t; } }; };
    const late = await user("Kofi");
    // Signed in again on each pretend day, because the sign-in would have run out by 2031.
    const clock = async (day, time) => { at(day, time); late.token = await login(late.email, "Password-123"); return call(late.token, "POST", "/clock-in", { lat: 5.65, lng: -0.15, accuracy: 12.4 }); };
    const notices = async () => (await ok(late.token, "GET", "/community/me")).sanctions.map((s) => s.kind);
    try {
      // 2031-04-07 is a Monday.
      assert.equal((await clock("07", "07:59")).d.status, "PRESENT");
      assert.equal((await clock("07", "09:00")).status, 409);
      assert.equal((await call(late.token, "POST", "/clock-in", { lat: 500, lng: 0, accuracy: 1 })).status, 400);
      assert.equal((await clock("08", "08:00")).d.status, "LATE");
      assert.deepEqual(await notices(), ["WARNING"]);
      await clock("09", "08:44");
      assert.deepEqual(await notices(), ["WARNING", "WARNING"]);
      await clock("10", "08:01");
      assert.deepEqual((await notices()).sort(), ["OFFICE", "WARNING", "WARNING"], "third late day");
      assert.equal((await clock("12", "11:00")).d.status, "PRESENT", "Saturday is never late");
      const A2 = await login(process.env.SEED_ADMIN_EMAIL, process.env.SEED_ADMIN_PASSWORD);
      const seenBy = (await ok(A2, "GET", "/staff-attendance?date=2031-04-10")).people.find((p) => p.id === late.id);
      assert.deepEqual(seenBy.clock, { time: "08:01", late: 1, lat: 5.65, lng: -0.15, accuracy: 12, away: null });
      await ok(A2, "PUT", "/staff-attendance", { date: "2031-04-10", marks: [{ userId: late.id, status: "EXCUSED" }] });
      assert.deepEqual(await notices(), ["WARNING", "WARNING"], "a corrected mark takes its notice away");
      await clock("14", "08:45");
      assert.ok((await notices()).includes("OFFICE"), "45 minutes late");
      // Two sessions missed on the 15th (reminder only), two more on the 16th (warning).
      const cls = await db.class.findFirst({ where: { id: c1.id } });
      for (const d of ["15", "15", "16", "16"]) await db.session.create({ data: { classId: cls.id, instructorId: late.id, date: new Real(`2031-04-${d}T00:00:00Z`) } });
      at("16", "07:00"); await closePastDays();
      assert.equal(await db.sanction.count({ where: { userId: late.id, rule: "attendance:2031-04-15" } }), 0);
      at("17", "07:00"); await closePastDays(); await closePastDays();
      const missed = await db.sanction.findMany({ where: { userId: late.id, rule: "attendance:2031-04-16" } });
      assert.deepEqual(missed.map((m) => m.kind), ["WARNING"]);
      assert.match(missed[0].reason, /missed 2 sessions.*4 this month/);

      const { runReminders } = await import("./dist/reminders.js"), phone = `https://fcm.googleapis.com/fcm/send/late-${run}`;
      await db.device.create({ data: { userId: late.id, endpoint: phone, p256dh: "a", auth: "b" } });
      await db.user.update({ where: { id: late.id }, data: { emailReminders: false } });
      const pass = async (day, time) => { const n = alerts.length; at(day, time); await runReminders(); return alerts.slice(n).filter(([to, title]) => to === phone && title !== "You have an attendance notice").map(([, title]) => title); };
      const teach = (day, startTime, status) => db.session.create({ data: { classId: cls.id, instructorId: late.id, date: new Real(`2031-04-${day}T00:00:00Z`), startTime, status } });
      await teach("21", "09:00"); await teach("21", "11:00", "CANCELLED"); await teach("26", "10:00"); // a Monday and a Saturday
      assert.deepEqual(await pass("21", "05:55"), []);
      assert.deepEqual(await pass("21", "06:00"), ["Today: 1 class, first at 09:00"]);
      assert.deepEqual(await pass("21", "07:35"), []);
      assert.deepEqual(await pass("21", "07:40"), ["Almost time: clock in before 08:00"]);
      assert.deepEqual(await pass("21", "08:00"), ["North 1 starts at 09:00", "It's past 08:00 and you haven't clocked in"]);
      assert.deepEqual(await pass("21", "08:05"), [], "each alert goes once");
      assert.deepEqual(await pass("21", "10:30"), [], "none for a cancelled class");

      at("25", "17:00"); late.token = await login(late.email, "Password-123");
      const choose = (alertTimes) => call(late.token, "PATCH", "/auth/profile", { alertTimes });
      assert.deepEqual((await ok(late.token, "GET", "/auth/me")).user.alertTimes, ["day@06:00", "before@60"]);
      for (const bad of [["day@25:00"], ["before@4"], ["before@721"], ["x,y"], Array(5).fill("day@06:00")]) assert.equal((await choose(bad)).status, 400, String(bad));
      assert.deepEqual((await choose(["eve@18:00", "before@20", "before@20"])).d.alertTimes, ["eve@18:00", "before@20"]);
      assert.deepEqual(await pass("25", "17:55"), []);
      assert.deepEqual(await pass("25", "18:00"), ["Tomorrow: 1 class, first at 10:00"]);
      assert.deepEqual(await pass("26", "08:30"), [], "their own choice replaces the usual ones; weekends don't use the weekday time");
      await clock("26", "09:30");
      assert.deepEqual(await pass("26", "09:40"), ["North 1 starts at 10:00"], "clocked in, so not chased");
      await teach("27", "10:00"); assert.deepEqual((await choose([])).d.alertTimes, []);
      assert.deepEqual(await pass("27", "09:45"), ["Almost time: clock in before 10:00"], "the clock-in alerts can't be turned off");
      assert.deepEqual(await pass("27", "10:01"), ["It's past 10:00 and you haven't clocked in"]);
    } finally {
      globalThis.Date = Real;
      await db.$disconnect();
    }
  }
  done("phone alerts: each person's own reminders, plus automatic clock-in ones, once each");
  done("clock-in: 07:59 is on time, 08:00 warns, 45 minutes or a third late day invites, missed sessions remind then warn");

  {
    // A stand-in for a phone: it holds a private key and signs what the site asks, the way the browser would.
    const { generateKeyPairSync, createHash, sign } = await import("node:crypto"), { PrismaClient } = await import("@prisma/client"), db = new PrismaClient();
    const sha = (b) => createHash("sha256").update(b).digest(), origin = base.replace("/api", "");
    const phone = async (userId) => {
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" }), { x, y } = publicKey.export({ format: "jwk" }), id = Buffer.from(`${run}-${userId}`).toString("base64url");
      const cose = Buffer.concat([Buffer.from("a5010203262001215820", "hex"), Buffer.from(x, "base64url"), Buffer.from("225820", "hex"), Buffer.from(y, "base64url")]);
      await db.passkey.create({ data: { id, userId, publicKey: cose.toString("base64url"), counter: 0 } });
      return ({ challenge }, { from = origin, flags = 5, site = "127.0.0.1" } = {}) => {
        const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: from })), auth = Buffer.concat([sha(site), Buffer.from([flags, 0, 0, 0, 0])]);
        return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: client.toString("base64url"), authenticatorData: auth.toString("base64url"), signature: sign("sha256", Buffer.concat([auth, sha(client)]), privateKey).toString("base64url") } };
      };
    };
    const ann = await user("Ann"), ben = await user("Ben"), annPhone = await phone(ann.id), benPhone = await phone(ben.id);
    const ask = () => ok(null, "POST", "/auth/fingerprint/options"), enter = (answer) => call(null, "POST", "/auth/fingerprint/login", answer);
    const good = annPhone(await ask()), first = await enter(good);
    assert.deepEqual([first.status, first.d.user.id], [200, ann.id]);
    assert.equal((await ok(first.d.token, "GET", "/auth/me")).user.fingerprints, 1);
    assert.equal((await enter(good)).status, 400, "the same answer can't be used twice");
    assert.equal((await enter(annPhone({ challenge: Buffer.from("made up").toString("base64url") }))).status, 400, "a question we never asked");
    assert.equal((await enter(annPhone(await ask(), { from: "https://evil.example" }))).status, 400, "answered on another site");
    assert.equal((await enter(annPhone(await ask(), { site: "evil.example" }))).status, 400);
    assert.equal((await enter(annPhone(await ask(), { flags: 1 }))).status, 400, "phone unlocked, but no fingerprint given");
    assert.equal((await enter({ ...benPhone(await ask()), id: good.id, rawId: good.id })).status, 400, "Ben's phone signing as Ann");
    assert.equal((await enter({ id: "x" })).status, 400);
    const old = await ask(); await db.challenge.update({ where: { id: old.challenge }, data: { expiresAt: new Date(0) } });
    assert.equal((await enter(annPhone(old))).status, 400, "too late");

    const here = { lat: 5.65, lng: -0.15, accuracy: 10 }, clockAsk = () => ok(ann.token, "POST", "/clock-in/fingerprint-options");
    assert.deepEqual((await clockAsk()).allowCredentials.map((c) => c.id), [good.id]);
    await refused(403, ann.token, "POST", "/clock-in", here);
    await refused(403, ann.token, "POST", "/clock-in", { ...here, fingerprint: benPhone(await clockAsk()) });
    assert.equal((await ok(ann.token, "GET", "/clock-in")).time, null);
    await ok(ann.token, "POST", "/clock-in", { ...here, fingerprint: annPhone(await clockAsk()) });
    assert.ok((await ok(ann.token, "GET", "/clock-in")).time);

    await refused(400, ann.token, "POST", "/auth/fingerprint/set-up-options", { currentPassword: "guess" });
    await refused(400, ann.token, "POST", "/auth/fingerprint/off", { currentPassword: "guess" });
    await refused(401, null, "POST", "/auth/fingerprint/set-up-options", { currentPassword: "Password-123" });
    await ok(A, "PATCH", `/users/${ben.id}`, { active: false });
    assert.equal((await enter(benPhone(await ask()))).status, 400, "switched-off account");
    await ok(A, "PATCH", `/users/${ben.id}`, { active: true, password: "Password-456" });
    assert.equal(await db.passkey.count({ where: { userId: ben.id } }), 0, "a new password removes fingerprints");
    await ok(ann.token, "POST", "/auth/fingerprint/off", { currentPassword: "Password-123" });
    assert.equal((await enter(annPhone(await ask()))).status, 400, "turned off");
    await db.$disconnect();
  }
  done("fingerprint: signs in and is needed to clock in; reused, forged, late and other people's are refused");

  {
    const { awayFrom } = await import("./dist/attendanceRules.js");
    const near = { name: "Near", lat: 5.65, lng: -0.15 }, far = { name: "Far", lat: 5.75, lng: -0.15 }, at = (lat, accuracy = 10) => ({ lat, lng: -0.15, accuracy });
    assert.equal(awayFrom(at(5.652), [near]), null, "222 m away is at school");
    assert.equal(awayFrom(at(5.75), [near, far]), null, "at either of the day's schools");
    const off = awayFrom(at(5.66), [far, near]);
    assert.ok(off.school === "Near" && Math.abs(off.metres - 1112) < 3, JSON.stringify(off));
    assert.equal(awayFrom(at(5.66, 1000), [near]), null, "a rough reading isn't flagged");
    assert.equal(awayFrom(at(5.66), [near, { name: "Unknown", lat: null, lng: null }]), null);
    assert.equal(awayFrom(at(5.66), []), null);
    await refused(400, A, "PATCH", `/schools/${s1.id}`, { lat: 95, lng: 0 });
    await ok(A, "PATCH", `/schools/${s1.id}`, { lat: 5.65, lng: -0.15 });
    await ok(A, "POST", `/classes/${c1.id}/results/return`, {});
    await ok(gl.token, "POST", `/classes/${c1.id}/sessions`, { date: today });
    await call(gl.token, "POST", "/clock-in", { lat: 5.66, lng: -0.15, accuracy: 10 });
    assert.equal((await ok(A, "GET", "/staff-attendance")).people.find((p) => p.id === gl.id).clock.away?.school, s1.name);
  }
  done("a clock-in away from the day's schools is flagged with the distance");

  {
    const { promotedName } = await import("./dist/nextTerm.js");
    for (const [a, b] of [["Perfect End Basic 1", "Perfect End Basic 2"], ["Hall of Fame KG 2", "Hall of Fame Class 1"], ["Hall of Fame Class 6", "Hall of Fame Form 1"], ["Form 1", "Form 2"], ["Saturday Robotics", null]]) assert.equal(promotedName(a), b);
    const y = 3000 + (Date.now() % 5000), year = `${y}/${y + 1}`, levels = (await ok(A, "GET", "/levels")).filter((l) => l.program.id === level.program.id);
    const mkTerm = (name, a, b) => ok(A, "POST", "/terms", { name, academicYear: year, startDate: `${y + 1}-${a}`, endDate: `${y + 1}-${b}` });
    const t2 = await mkTerm("Second Term", "01-11", "04-02");
    await refused(409, A, "POST", `/terms/${t2.id}/make-current`, {});
    await refused(409, A, "POST", `/terms/${term.id}/close`, { override: true, reason: "no" });
    await ok(A, "POST", `/terms/${t2.id}/make-current`, { override: true, reason: "Test override reason" });
    assert.equal((await ok(A, "GET", "/terms")).find((t) => t.id === term.id).overrideReason, "Test override reason");
    done("a term with open items can't be left without an admin's written reason");
    await refused(409, A, "POST", "/terms/start-next", {});
    const ids = (await ok(A, "GET", "/students?q=&status=ACTIVE")).filter((s) => s.lastName === `Test ${run}`).slice(0, 6).map((s) => s.id);
    const add = async (name, lv, students) => { const c = await ok(A, "POST", "/classes", { name, termId: t2.id, schoolId: s1.id, levelId: lv, instructorId: gl.id, startDate: `${y + 1}-01-11`, type: name.startsWith("Sat") ? "SATURDAY" : "REGULAR" }); await ok(A, "POST", `/classes/${c.id}/enrollments`, { studentIds: students }); return c; };
    await add("Class 1", levels[0].id, ids.slice(0, 2)); await add("Class 9", levels.at(-1).id, ids.slice(2, 4)); await add("Saturday Club", levels[0].id, ids.slice(4, 6));
    const { PrismaClient } = await import("@prisma/client"), db = new PrismaClient();
    const end = async (id) => { await db.class.updateMany({ where: { termId: id }, data: { resultsStatus: "PUBLISHED" } }); await ok(A, "POST", `/terms/${id}/close`, { override: true, reason: "Test penalties left open" }); };
    const now = async () => (await ok(A, "GET", "/terms")).find((t) => t.isCurrent), inTerm = async (id) => (await ok(A, "GET", `/classes?termId=${id}`)).map((c) => `${c.name}/${c.level.name}/${c._count.enrollments}`).sort();
    await end(t2.id);
    await refused(403, gl.token, "POST", "/terms/start-next", {});
    let r = await ok(A, "POST", "/terms/start-next", {});
    const t3 = await now();
    assert.ok(t3.name === "Third Term" && t3.academicYear === year && r.classes === 3 && r.students === 6 && !r.newYear, JSON.stringify(r));
    assert.deepEqual(await inTerm(t3.id), await inTerm(t2.id));
    await refused(409, A, "POST", "/terms/start-next", {});
    await end(t3.id);
    r = await ok(A, "POST", "/terms/start-next", {});
    const t1 = await now();
    assert.ok(t1.name === "First Term" && t1.academicYear === `${y + 1}/${y + 2}` && r.newYear && r.finished === 2, JSON.stringify(r));
    assert.deepEqual(await inTerm(t1.id), [`Class 2/${levels[1].name}/2`, `Saturday Club/${levels[0].name}/2`]);
    assert.equal((await inTerm(t2.id)).length, 3, "old classes stay as they were");
    await db.$disconnect();
    await ok(A, "POST", `/terms/${term.id}/make-current`, {});
  }
  done("terms go First, Second, Third, First; classes carry over and move up in the new year");

  {
    for (const p of ["/leaderboard", "/open-issues", "/backup", "/backup/user"]) await refused(403, gl.token, "GET", p);
    await refused(403, gl.token, "POST", "/restore/school", { confirm: "RESTORE", rows: [] });
    const board = await ok(A, "GET", "/leaderboard");
    const g = board.rows.find((r) => r.id === gl.id);
    assert.ok(g && g.schools.value >= 1 && g.hours.value <= g.hours.possible && g.activity.value <= g.activity.possible, JSON.stringify(g));
    assert.ok(board.sections.schools.highest <= board.sections.schools.possible && board.trend.length >= 1 && !("score" in g));
    // A session with no instructor of its own belongs to the class instructor.
    const { PrismaClient } = await import("@prisma/client"), pc = new PrismaClient();
    await pc.session.updateMany({ where: { classId: c1.id }, data: { instructorId: null } });
    const inherited = (await ok(A, "GET", "/leaderboard")).rows.find((r) => r.id === gl.id);
    assert.deepEqual([inherited.schools, inherited.hours, inherited.activity], [g.schools, g.hours, g.activity], JSON.stringify(inherited));
    await pc.session.updateMany({ where: { classId: c1.id }, data: { instructorId: gl.id } });
    await pc.$disconnect();
    done("admins get the leaderboard section by section; instructors don't");

    const { rows } = await ok(A, "GET", "/backup/school");
    const kept = rows.find((r) => r.id === s1.id);
    await ok(A, "PATCH", `/schools/${s1.id}`, { name: `Renamed ${run}` });
    await refused(400, A, "POST", "/restore/school", { rows: [kept] });
    assert.deepEqual(await ok(A, "POST", "/restore/school", { confirm: "RESTORE", rows: [kept] }), { restored: 1, skipped: 0 });
    assert.equal((await ok(A, "GET", "/backup/school")).rows.find((r) => r.id === s1.id).name, kept.name);
    for (const m of (await ok(A, "GET", "/backup")).models) {
      const page = await ok(A, "GET", `/backup/${m}`);
      const r = await ok(A, "POST", `/restore/${m}`, { confirm: "RESTORE", rows: page.rows.slice(0, 20) });
      assert.equal(r.skipped, 0, `${m}: ${r.skipped} skipped`);
    }
    await login(process.env.SEED_ADMIN_EMAIL, process.env.SEED_ADMIN_PASSWORD);
    done("a backup downloads and restores every kind of record");

    const slotted = await (await import("@prisma/client")).PrismaClient;
    const db = new slotted();
    const made = await db.session.create({ data: { classId: c1.id, date: new Date(`${shift(-3)}T00:00:00Z`), startTime: "09:00", endTime: "10:00", instructorId: gl.id } });
    await refused(403, gl.token, "PATCH", `/sessions/${made.id}`, { startTime: "11:00" });
    const { adminAlerts } = await import("./dist/adminAlerts.js");
    await adminAlerts(new Date(), "08:00", "00:00");
    await adminAlerts(new Date(), "08:00", "00:00");
    const sent = await db.emailLog.findMany({ where: { kind: "admin-alert" } });
    assert.ok(sent.some((e) => e.dedupeKey.startsWith("overdue:")) && new Set(sent.map((e) => e.dedupeKey)).size === sent.length);
    await db.$disconnect();
    done("the timetable is the admin's, and each alert goes out once");
  }

  const old = se.token;
  const fresh = await ok(old, "POST", "/auth/change-password", { currentPassword: "Password-123", newPassword: "Password-456" });
  await refused(401, old, "GET", "/auth/me");
  await ok(fresh.token, "GET", "/auth/me");
  for (let i = 0; i < 5; i++) await refused(401, null, "POST", "/auth/login", { email: se.email, password: "wrong" });
  await refused(429, null, "POST", "/auth/login", { email: se.email, password: "wrong" });
  done("changing a password signs out other devices; repeated wrong passwords are stopped");
  console.log("ALL PASSED");
} finally {
  server.close();
}
process.exit(0);
