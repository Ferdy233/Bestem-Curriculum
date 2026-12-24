import { prisma } from "./lib.js";
import { attendanceSettings, closePastDays } from "./attendanceRules.js";
import { adminAlerts } from "./adminAlerts.js";
import { alertUser } from "./push.js";
import { APP_URL, markSkipped, sendMail } from "./mailer.js";
import { addDays, dateOnly, localDate, localTime, prettyDate, toMinutes, ymd, zonedInstant } from "./time.js";

type SessionLine = {
  date: Date;
  startTime: string | null;
  endTime: string | null;
  class: { name: string; location: string; school: { name: string } | null; level: { name: string } };
  slot?: { location: string } | null;
  lesson?: { title: string } | null;
};

export const describeSession = (s: SessionLine) =>
  [
    s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : "Time not set",
    `${s.class.name} (${s.class.level.name})`,
    s.class.school ? `at ${s.class.school.name}` : null,
    s.slot?.location || s.class.location ? `· ${s.slot?.location || s.class.location}` : null,
  ]
    .filter(Boolean)
    .join(" ");

const sessionInclude = {
  class: { select: { name: true, location: true, school: { select: { name: true } }, level: { select: { name: true } } } },
  lesson: { select: { title: true } },
  slot: { select: { location: true } },
} as const;

/** Sessions an instructor still owes a report for (past or today, not cancelled, no report yet). */
export function outstandingReportsWhere(instructorId: string) {
  return { instructorId, status: "SCHEDULED" as const, date: { lte: dateOnly(localDate()) }, report: { is: null } };
}

/** Build and send one person's morning digest. Returns what happened to the email. */
export async function sendDigest(
  user: { id: string; name: string; email: string; role: string },
  opts: { dedupeKey?: string; force?: boolean; now?: Date } = {},
) {
  const settings = await prisma.setting.findUnique({ where: { id: 1 } });
  const today = dateOnly(localDate(opts.now));
  const [todays, owed, sentBack, toReview] = await Promise.all([
    prisma.session.findMany({
      where: { OR: [{ instructorId: user.id }, { class: { assistants: { some: { id: user.id } } } }], date: today, status: { not: "CANCELLED" } },
      orderBy: { startTime: "asc" },
      include: sessionInclude,
    }),
    settings?.reportReminders === false && !opts.force
      ? Promise.resolve([])
      : prisma.session.findMany({
          where: { ...outstandingReportsWhere(user.id), date: { lt: today } },
          orderBy: { date: "asc" },
          include: sessionInclude,
        }),
    prisma.sessionReport.count({ where: { status: "CHANGES_REQUESTED", session: { instructorId: user.id } } }),
    user.role === "ADMIN" ? prisma.sessionReport.count({ where: { status: "SUBMITTED" } }) : Promise.resolve(0),
  ]);
  if (!todays.length && !owed.length && !sentBack && !toReview && !opts.force) {
    if (opts.dedupeKey) await markSkipped(opts.dedupeKey, user.email, "digest");
    return "SKIPPED" as const;
  }

  const first = user.name.split(" ")[0];
  const parts: string[] = [opts.dedupeKey ? `Good morning ${first},` : `Hi ${first},`];
  if (todays.length) parts.push(`Your sessions today, ${prettyDate(today)}:`, todays.map((s) => `• ${describeSession(s)}`).join("\n"));
  else parts.push("You have no sessions scheduled today.");
  if (todays.length && opts.dedupeKey && user.role === "INSTRUCTOR") parts.push(`Remember to clock in before ${settings?.workStart ?? "08:00"} on the app's front page.`);
  if (owed.length) {
    parts.push(
      `You have ${owed.length} session report${owed.length === 1 ? "" : "s"} still to submit:`,
      owed.slice(0, 10).map((s) => `• ${prettyDate(s.date)}: ${describeSession(s)}`).join("\n") + (owed.length > 10 ? `\n• …and ${owed.length - 10} more` : ""),
    );
  }
  if (sentBack) parts.push(`${sentBack} of your reports ${sentBack === 1 ? "was" : "were"} sent back with comments. Please update and resubmit.`);
  if (toReview) parts.push(`${toReview} instructor report${toReview === 1 ? " is" : "s are"} waiting for your review.`);

  const subject = todays.length
    ? `Today: ${todays.length} session${todays.length === 1 ? "" : "s"}${owed.length ? ` · ${owed.length} report${owed.length === 1 ? "" : "s"} due` : ""}`
    : owed.length
      ? `${owed.length} session report${owed.length === 1 ? "" : "s"} due`
      : "Your BeSTEM update";
  return sendMail({
    to: user.email,
    subject,
    text: parts.join("\n\n"),
    kind: "digest",
    dedupeKey: opts.dedupeKey,
    link: { url: `${APP_URL}/reports`, label: owed.length || sentBack ? "Write reports" : "Open the app" },
  });
}

export async function sendSessionReminder(sessionId: string, dedupeKey?: string, now = new Date()) {
  const s = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    include: { ...sessionInclude, instructor: { select: { name: true, email: true, active: true } } },
  });
  if (!s.instructor?.active) return "NO_INSTRUCTOR" as const;
  const when = ymd(s.date) === localDate(now) ? "today" : prettyDate(s.date);
  return sendMail({
    to: s.instructor.email,
    subject: `Reminder: ${s.class.name} ${when}${s.startTime ? ` at ${s.startTime}` : ""}`,
    text: [
      `Hi ${s.instructor.name.split(" ")[0]},`,
      `This is a reminder of your session ${when}:`,
      `• ${describeSession(s)}`,
      "After the session, please submit your report of what you taught.",
    ].join("\n\n"),
    kind: "session-reminder",
    dedupeKey,
    link: { url: `${APP_URL}/reports/session/${s.id}`, label: "Open session report" },
  });
}

/** One phone reminder: "eve@18:00" the evening before, "day@06:00" on the day, "before@60" minutes before each class. */
export const ALERT_TIME = /^((eve|day)@([01]\d|2[0-3]):[0-5]\d|before@([5-9]|[1-9]\d|[1-6]\d\d|7[01]\d|720))$/;
/** What someone gets until they pick their own under My account. */
const USUAL_ALERTS = "day@06:00,before@60";
export const alertTimesOf = (u: { alertTimes: string | null }) => (u.alertTimes ?? USUAL_ALERTS).split(",").filter(Boolean);
/** The automatic "almost time" clock-in alert goes this many minutes before the reporting time. */
const CLOCK_IN_NOTICE = 20;

/** Phone alerts about today's and tomorrow's classes, for people who turned alerts on. Each goes once. */
async function phoneAlerts(now: Date, workStart: string) {
  const today = localDate(now), time = localTime(now), date = dateOnly(today), tomorrow = addDays(date, 1);
  const sessions = await prisma.session.findMany({
    where: { date: { in: [date, tomorrow] }, status: "SCHEDULED", instructor: { active: true, devices: { some: {} } } },
    orderBy: { startTime: "asc" },
    select: {
      id: true, date: true, startTime: true, class: { select: { name: true } },
      instructor: { select: { id: true, email: true, role: true, alertTimes: true, attendance: { where: { date }, select: { id: true } } } },
    },
  });
  for (const who of new Map(sessions.map((s) => [s.instructor!.id, s.instructor!])).values()) {
    const on = (d: Date) => sessions.filter((s) => s.instructor!.id === who.id && +s.date === +d);
    const firstStart = (d: Date) => on(d).find((s) => s.startTime)?.startTime;
    const send = async (key: string, title: string, url = "/") => {
      if (await markSkipped(`alert:${key}`, who.email, "alert")) await alertUser(who.id, { title, url });
    };

    for (const choice of alertTimesOf(who)) {
      const [when, at] = choice.split("@") as [string, string];
      if (when === "before") {
        for (const s of on(date)) {
          const left = s.startTime ? toMinutes(s.startTime) - toMinutes(time) : 0;
          if (left > 0 && left <= +at) await send(`${choice}:${s.id}:${today}:${s.startTime}`, `${s.class.name} starts at ${s.startTime}`, `/reports/session/${s.id}`);
        }
        continue;
      }
      const day = when === "eve" ? tomorrow : date, n = on(day).length, first = firstStart(day);
      if (!n || time < at || (when === "day" && first && time >= first)) continue;
      await send(`${choice}:${who.id}:${today}`, `${when === "eve" ? "Tomorrow" : "Today"}: ${n} class${n === 1 ? "" : "es"}${first ? `, first at ${first}` : ""}`);
    }

    // Clocking in is chased automatically: by the reporting time on weekdays, by the first class at weekends.
    const by = [0, 6].includes(date.getUTCDay()) ? firstStart(date) : workStart;
    if (who.role !== "INSTRUCTOR" || who.attendance.length || !on(date).length || !by) continue;
    const left = toMinutes(by) - toMinutes(time);
    if (left <= 0) await send(`late:${who.id}:${today}`, `It's past ${by} and you haven't clocked in`);
    else if (left <= CLOCK_IN_NOTICE) await send(`clock-in:${who.id}:${today}`, `Almost time: clock in before ${by}`);
  }
}

let running = false;

/** One pass of the automatic reminders. Safe to run often: dedupe keys stop repeats. */
export async function runReminders(now = new Date()) {
  if (running) return;
  running = true;
  try {
    const settings = await attendanceSettings();
    await closePastDays(now);
    if (!settings.remindersEnabled) return;
    const today = localDate(now);
    const time = localTime(now);

    await phoneAlerts(now, settings.workStart); // first: phones don't wait on the mail server
    await adminAlerts(now, settings.workStart, settings.dailyDigestTime);

    // 1. Morning digest, once per person per day, at or after the configured time.
    if (time >= settings.dailyDigestTime) {
      const users = await prisma.user.findMany({ where: { active: true, emailReminders: true } });
      for (const u of users) {
        const key = `digest:${u.id}:${today}`;
        if (await prisma.emailLog.findUnique({ where: { dedupeKey: key } })) continue;
        await sendDigest(u, { dedupeKey: key, now });
      }
    }

    // 2. "Starting soon" email for each of today's sessions.
    if (settings.reminderMinutesBefore > 0) {
      const sessions = await prisma.session.findMany({
        where: { date: dateOnly(today), status: "SCHEDULED", startTime: { not: null }, instructor: { active: true, emailReminders: true } },
        select: { id: true, startTime: true },
      });
      for (const s of sessions) {
        const start = zonedInstant(today, s.startTime!);
        const due = new Date(start.getTime() - settings.reminderMinutesBefore * 60000);
        if (now >= due && now < start) await sendSessionReminder(s.id, `before:${s.id}`, now);
      }
    }
  } catch (e) {
    console.error("Reminder run failed:", e);
  } finally {
    running = false;
  }
}

export function startReminderScheduler() {
  if (process.env.REMINDERS_DISABLED === "true") return;
  setTimeout(() => void runReminders(), 15_000);
  setInterval(() => void runReminders(), 5 * 60_000);
  console.log("Email reminder scheduler running (checks every 5 minutes)");
}
