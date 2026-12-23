import { alertUser } from "./push.js";
import { prisma } from "./lib.js";
import { APP_URL, sendMail } from "./mailer.js";
import { addDays, dateOnly, localDate, localTime, prettyDate, ymd } from "./time.js";

/** What happens when staff are late or miss sessions. The limits are on the settings page. */
export const attendanceSettings = () => prisma.setting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** Minutes after the reporting time. 0 when on time. Saturday and Sunday clock-ins are never late: weekend classes keep their own hours. */
export const minutesLate = (at: Date, workStart: string) => ([0, 6].includes(dateOnly(localDate(at)).getUTCDay()) ? 0 : Math.max(0, minutes(localTime(at)) - minutes(workStart)));
/** 08:00 itself is already late, so the last good minute is 07:59. */
export const isLate = (at: Date, workStart: string) => ![0, 6].includes(dateOnly(localDate(at)).getUTCDay()) && localTime(at) >= workStart;

type Place = { lat: number | null; lng: number | null };
/** Staff this close to a school's saved point count as being there. Wide enough for a large compound. */
const AT_SCHOOL_M = 300;

/**
 * The nearest of the day's schools when someone clocked in away from all of them, or null. A rough reading gets the benefit
 * of the doubt, and nobody is flagged on a day when one of their schools has no saved location.
 */
export function awayFrom(at: Place & { accuracy: number | null }, schools: (Place & { name: string })[]) {
  if (at.lat === null || at.lng === null || !schools.length) return null;
  const rad = Math.PI / 180, { lat, lng } = at;
  const far = [];
  for (const s of schools) {
    if (s.lat === null || s.lng === null) return null;
    const a = Math.sin(((s.lat - lat) * rad) / 2) ** 2 + Math.cos(lat * rad) * Math.cos(s.lat * rad) * Math.sin(((s.lng - lng) * rad) / 2) ** 2;
    far.push({ school: s.name, metres: Math.round(12_742_000 * Math.asin(Math.sqrt(a))) });
  }
  const nearest = far.sort((a, b) => a.metres - b.metres)[0]!;
  return nearest.metres > AT_SCHOOL_M + (at.accuracy ?? 0) ? nearest : null;
}

export const monthOf = (date: Date) => ({ gte: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)), lt: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)) });
const times = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** The notice one day's mark deserves, or null. A "reminder" is sent but doesn't go on the person's record. */
async function noticeFor(userId: string, date: Date) {
  const mark = await prisma.staffAttendance.findUnique({ where: { userId_date: { userId, date } } });
  if (mark?.status !== "LATE" && mark?.status !== "ABSENT") return null;
  const s = await attendanceSettings();
  const inMonth = { userId, status: mark.status, date: { gte: monthOf(date).gte, lte: date } };
  const day = prettyDate(date);
  if (mark.status === "LATE") {
    const count = await prisma.staffAttendance.count({ where: inMonth });
    const by = mark.clockedAt ? minutesLate(mark.clockedAt, s.workStart) : 0;
    const what = `You were late on ${day}${mark.clockedAt ? `: you clocked in at ${localTime(mark.clockedAt)} and reporting closes at ${s.workStart}` : ""}. That is ${times(count, "late day")} this month.`;
    if (by >= s.lateInviteMinutes || count % s.lateInviteCount === 0) return { kind: "OFFICE" as const, reason: `${what} Please come to the head office to explain.` };
    return { kind: "WARNING" as const, reason: `${what} ${s.lateInviteCount} late days in a month, or being ${s.lateInviteMinutes} minutes late once, means an invitation to the head office.` };
  }
  const held = { instructorId: userId, status: { not: "CANCELLED" as const } };
  const today = await prisma.session.count({ where: { ...held, date } });
  if (!today) return null;
  const absent = await prisma.staffAttendance.findMany({ where: inMonth, select: { date: true } });
  const missed = await prisma.session.count({ where: { ...held, date: { in: absent.map((a) => a.date) } } });
  const reason = `You missed ${times(today, "session")} on ${day}. That is ${missed} this month.`;
  return missed >= s.missedWarnCount ? { kind: "WARNING" as const, reason: `${reason} If this is wrong, tell an administrator or appeal here.` } : { kind: "REMINDER" as const, reason };
}

/** Brings the notice for one person's day in line with their mark. Safe to repeat. */
export async function applyAttendanceRules(userId: string, date: Date) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.active || user.role === "ADMIN") return;
  const rule = `attendance:${ymd(date)}`;
  const notice = await noticeFor(userId, date);
  const old = await prisma.sanction.findFirst({ where: { userId, rule } });
  if (!notice || notice.kind === "REMINDER") await prisma.sanction.deleteMany({ where: { userId, rule } }); // the mark was corrected
  if (!notice || (old && notice.kind === old.kind) || old?.lifted) return;
  if (notice.kind !== "REMINDER") {
    const data = { kind: notice.kind, reason: notice.reason, until: notice.kind === "WARNING" ? addDays(new Date(), 30) : null };
    if (old) await prisma.sanction.update({ where: { id: old.id }, data });
    else await prisma.sanction.create({ data: { ...data, userId, rule, givenBy: "Attendance rules" } });
  }
  await sendMail({
    to: user.email,
    subject: { OFFICE: "Please come to the head office", WARNING: "Attendance warning", REMINDER: "Attendance reminder" }[notice.kind],
    text: `Hi ${user.name.split(" ")[0]},\n\n${notice.reason}`,
    kind: "attendance",
    dedupeKey: `${rule}:${userId}:${notice.kind}`,
    link: { url: APP_URL, label: "Open the app" },
  });
  // Neutral words, because alerts show on a locked phone.
  await alertUser(userId, { title: "You have an attendance notice", url: "/" });
  if (notice.kind === "OFFICE") {
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
    await Promise.all(admins.map((a) => alertUser(a.id, { title: `${user.name} has been invited to the head office`, url: "/moderation" })));
  }
}

/**
 * Marks people absent for past days when they had sessions but never clocked in. Looks back a week in case a run was missed,
 * but never to before the register was first used, so nobody is punished for days when there was no clock-in.
 */
export async function closePastDays(now = new Date()) {
  const first = await prisma.staffAttendance.findFirst({ orderBy: { date: "asc" }, select: { date: true } });
  if (!first) return;
  const today = dateOnly(localDate(now));
  const from = new Date(Math.max(first.date.getTime(), addDays(today, -7).getTime()));
  const sessions = await prisma.session.findMany({
    where: { date: { gte: from, lt: today }, status: { not: "CANCELLED" }, instructor: { active: true, role: "INSTRUCTOR" } },
    select: { instructorId: true, date: true },
    orderBy: { date: "asc" },
  });
  const marks = await prisma.staffAttendance.findMany({ where: { date: { gte: from, lt: today } }, select: { userId: true, date: true } });
  const have = new Set(marks.map((m) => m.userId + ymd(m.date)));
  for (const s of sessions) {
    const key = s.instructorId! + ymd(s.date);
    if (have.has(key)) continue;
    have.add(key);
    await prisma.staffAttendance.create({ data: { userId: s.instructorId!, date: s.date, status: "ABSENT", note: "Didn't clock in", markedBy: "Attendance rules" } });
    await applyAttendanceRules(s.instructorId!, s.date);
  }
}
