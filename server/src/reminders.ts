import { prisma } from "./lib.js";
import { attendanceSettings, closePastDays } from "./attendanceRules.js";
import { alertUser } from "./push.js";
import { APP_URL, markSkipped, sendMail } from "./mailer.js";
import { dateOnly, localDate, localTime, prettyDate, ymd, zonedInstant } from "./time.js";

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

    // 1. Morning digest, once per person per day, at or after the configured time.
    if (time >= settings.dailyDigestTime) {
      const users = await prisma.user.findMany({ where: { active: true, emailReminders: true } });
      for (const u of users) {
        const key = `digest:${u.id}:${today}`;
        if (await prisma.emailLog.findUnique({ where: { dedupeKey: key } })) continue;
        await sendDigest(u, { dedupeKey: key, now });
        if (u.role === "INSTRUCTOR" && time < settings.workStart && (await prisma.session.count({ where: { instructorId: u.id, date: dateOnly(today), status: "SCHEDULED" } }))) {
          await alertUser(u.id, { title: `Clock in before ${settings.workStart} today`, url: "/" });
        }
      }
    }

    // 2. "Starting soon" reminder for each of today's sessions.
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
