import { prisma } from "./lib.js";
import { APP_URL, sendMail } from "./mailer.js";
import { leaderboard, reportDeadline, resultsDue } from "./performance.js";
import { alertUser } from "./push.js";
import { addDays, dateOnly, localDate, localTime, prettyDate, ymd } from "./time.js";

type Admin = { id: string; email: string; name: string };

/** One email and one phone alert per admin per key. The app shows the same items on the Leaderboard page. */
async function tell(admins: Admin[], key: string, subject: string, lines: string[]) {
  for (const a of admins) {
    const sent = await sendMail({
      to: a.email,
      subject,
      text: `Hi ${a.name.split(" ")[0]},\n\n${lines.join("\n")}`,
      kind: "admin-alert",
      dedupeKey: `${key}:${a.id}`,
      link: { url: `${APP_URL}/leaderboard`, label: "Open the app" },
    });
    // Neutral words, because alerts show on a locked phone.
    if (sent !== "DUPLICATE") await alertUser(a.id, { title: subject, url: "/leaderboard" });
  }
}

/** Missed clock-ins, late reports, overdue results and, early each month, last month's instructor report. */
export async function adminAlerts(now: Date, workStart: string, digestTime: string) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, email: true, name: true } });
  const today = localDate(now), time = localTime(now), date = dateOnly(today);

  if (time >= workStart && ![0, 6].includes(date.getUTCDay())) {
    const missing = await prisma.user.findMany({
      where: { role: "INSTRUCTOR", active: true, sessions: { some: { date, status: { not: "CANCELLED" } } }, attendance: { none: { date } } },
      select: { name: true },
    });
    if (missing.length) await tell(admins, `noclock:${today}`, "Missed clock-ins today", missing.map((m) => `• ${m.name} has not clocked in`));
  }
  if (time < digestTime) return;

  const term = await prisma.term.findFirst({ where: { isCurrent: true, status: "OPEN" } });
  const absent = await prisma.staffAttendance.findMany({ where: { date: addDays(date, -1), status: "ABSENT" }, select: { user: { select: { name: true } } } });
  const lines = absent.map((a) => `• ${a.user.name} did not clock in yesterday`);
  if (term) {
    const open = await prisma.session.findMany({
      where: { class: { termId: term.id }, status: "SCHEDULED", date: { lte: date }, report: { is: null } },
      orderBy: { date: "asc" },
      select: { date: true, startTime: true, endTime: true, class: { select: { name: true } }, instructor: { select: { name: true } } },
    });
    lines.push(...open.filter((s) => reportDeadline(s) < now).map((s) => `• Late report: ${s.class.name}, ${prettyDate(s.date)}${s.instructor ? ` (${s.instructor.name})` : ""}`));
    if (resultsDue(term) < date) {
      const due = await prisma.class.findMany({ where: { termId: term.id, resultsStatus: { not: "PUBLISHED" }, enrollments: { some: {} } }, select: { name: true } });
      lines.push(...due.map((c) => `• Results overdue: ${c.name}`));
    }
  }
  if (lines.length) await tell(admins, `overdue:${today}`, "Items overdue", lines.slice(0, 40));

  // Only in the first week, so switching this on mid-month doesn't send one straight away.
  if (date.getUTCDate() <= 7) {
    const to = addDays(date, -date.getUTCDate()), from = dateOnly(`${ymd(to).slice(0, 7)}-01`);
    const month = ymd(from).slice(0, 7);
    if (await prisma.emailLog.count({ where: { dedupeKey: { startsWith: `monthly:${month}:` } } })) return;
    const { rows } = await leaderboard(from, to, now);
    if (!rows.length) return;
    const show = (v: number | null) => (v === null ? "no data" : String(v));
    await tell(admins, `monthly:${month}`, `Instructor report for ${from.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}`,
      rows.map((r) => `• ${r.name}: ${r.schools.value} school(s), ${r.hours.value} of ${r.hours.possible} hours, activity ${r.activity.value} of ${r.activity.possible}, job quality ${show(r.quality.value)}${r.quality.value === null ? "" : "%"}`));
  }
}
