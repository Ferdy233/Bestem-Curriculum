import type { Request } from "express";
import { Router } from "express";
import { z } from "zod";
import { attendanceWrites } from "../bulk.js";
import { h, HttpError, isAdmin, lockReason, parse, prisma, requireAdmin, zId } from "../lib.js";
import { APP_URL, sendMail } from "../mailer.js";
import { describeSession, outstandingReportsWhere, sendDigest } from "../reminders.js";
import { dateOnly, localDate, prettyDate } from "../time.js";

export const reportsRouter = Router();

const sessionSelect = {
  id: true,
  date: true,
  startTime: true,
  endTime: true,
  status: true,
  cancelReason: true,
  notes: true,
  lessonId: true,
  instructorId: true,
  lesson: { select: { id: true, title: true, module: { select: { name: true } } } },
  instructor: { select: { id: true, name: true } },
  class: {
    select: {
      id: true,
      name: true,
      location: true,
      instructorId: true,
      school: { select: { id: true, name: true } },
      level: { select: { id: true, name: true } },
    },
  },
} as const;

/** Instructors can report on sessions assigned to them, or on sessions of a class they lead or assist. */
async function loadSessionForReport(req: Request, sessionId: string) {
  const s = await prisma.session.findUnique({
    where: { id: sessionId },
    include: {
      class: {
        select: {
          instructorId: true,
          resultsStatus: true,
          term: { select: { status: true } },
          assistants: { where: { id: req.user!.id }, select: { id: true } },
        },
      },
    },
  });
  if (!s) throw new HttpError(404, "Session not found");
  if (!isAdmin(req) && s.instructorId !== req.user!.id && s.class.instructorId !== req.user!.id && !s.class.assistants.length) {
    throw new HttpError(403, "This isn't one of your sessions");
  }
  return s;
}

// ---------- Lists ----------

reportsRouter.get(
  "/reports",
  h(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const status = ["SUBMITTED", "APPROVED", "CHANGES_REQUESTED"].includes(q.status ?? "") ? (q.status as "SUBMITTED") : undefined;
    const reports = await prisma.sessionReport.findMany({
      where: {
        ...(status ? { status } : {}),
        session: {
          ...(q.instructorId ? { instructorId: q.instructorId } : {}),
          ...(isAdmin(req) ? {} : { instructorId: req.user!.id }),
          ...(q.schoolId ? { class: { schoolId: q.schoolId } } : {}),
          ...(q.from || q.to
            ? { date: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } }
            : {}),
        },
      },
      orderBy: [{ session: { date: "desc" } }, { submittedAt: "desc" }],
      take: 300,
      include: {
        author: { select: { id: true, name: true } },
        reviewedBy: { select: { name: true } },
        session: { select: { ...sessionSelect, _count: { select: { attendance: { where: { status: { in: ["PRESENT", "LATE"] } } } } } } },
      },
    });
    res.json(reports);
  }),
);

/** Sessions still waiting for a report (past or today), plus reports sent back for changes. */
reportsRouter.get(
  "/reports/due",
  h(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const who = isAdmin(req) ? (q.instructorId ? { instructorId: q.instructorId } : {}) : { instructorId: req.user!.id };
    const today = dateOnly(localDate());
    const [missing, sentBack] = await Promise.all([
      prisma.session.findMany({
        where: { ...who, status: "SCHEDULED", date: { lte: today }, report: { is: null } },
        orderBy: [{ date: "asc" }, { startTime: "asc" }],
        take: 300,
        select: sessionSelect,
      }),
      prisma.sessionReport.findMany({
        where: { status: "CHANGES_REQUESTED", session: who },
        orderBy: { reviewedAt: "asc" },
        include: { session: { select: sessionSelect }, reviewedBy: { select: { name: true } } },
      }),
    ]);
    res.json({ missing, sentBack, today: localDate() });
  }),
);

// ---------- One session's report ----------

reportsRouter.get(
  "/sessions/:id/report",
  h(async (req, res) => {
    await loadSessionForReport(req, req.params.id);
    const s = await prisma.session.findUniqueOrThrow({
      where: { id: req.params.id },
      select: {
        ...sessionSelect,
        attendance: { select: { studentId: true, status: true } },
        report: { include: { author: { select: { name: true } }, reviewedBy: { select: { name: true } } } },
        class: {
          select: {
            ...sessionSelect.class.select,
            resultsStatus: true,
            term: { select: { status: true } },
            enrollments: {
              where: { status: { not: "WITHDRAWN" } },
              orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
              select: { studentId: true, student: { select: { id: true, firstName: true, lastName: true, admissionNo: true } } },
            },
            level: {
              select: {
                id: true,
                name: true,
                modules: { orderBy: { position: "asc" }, select: { id: true, name: true, lessons: { orderBy: { position: "asc" }, select: { id: true, title: true } } } },
              },
            },
          },
        },
      },
    });
    // Lessons this class has already covered, to suggest the next one.
    const covered = await prisma.session.findMany({
      where: { classId: s.class.id, lessonId: { not: null }, id: { not: s.id } },
      select: { lessonId: true },
    });
    res.json({
      ...s,
      coveredLessonIds: [...new Set(covered.map((c) => c.lessonId))],
      attendanceLock: lockReason(s.class, isAdmin(req)),
      isFuture: s.date > dateOnly(localDate()),
    });
  }),
);

reportsRouter.put(
  "/sessions/:id/report",
  h(async (req, res) => {
    const s = await loadSessionForReport(req, req.params.id);
    if (s.status === "CANCELLED") throw new HttpError(400, "This session was cancelled; there's nothing to report");
    if (s.date > dateOnly(localDate())) throw new HttpError(400, "You can report on a session on the day or after it happens");
    const d = parse(
      z.object({
        lessonId: zId.nullable(),
        summary: z.string().trim().min(10, "please describe what you taught (at least a sentence)").max(5000),
        challenges: z.string().max(3000).default(""),
        nextSteps: z.string().max(3000).default(""),
        attendance: z
          .array(z.object({ studentId: zId, status: z.enum(["PRESENT", "LATE", "ABSENT", "EXCUSED"]) }))
          .optional(),
      }),
      req.body,
    );
    const existing = await prisma.sessionReport.findUnique({ where: { sessionId: s.id } });
    if (existing?.status === "APPROVED" && !isAdmin(req)) throw new HttpError(409, "This report has been approved and can no longer be changed");

    if (d.lessonId) {
      const cls = await prisma.class.findUniqueOrThrow({ where: { id: s.classId }, select: { levelId: true } });
      if (!(await prisma.lesson.count({ where: { id: d.lessonId, module: { levelId: cls.levelId } } }))) {
        throw new HttpError(400, "That lesson isn't part of this class's level");
      }
    }
    const lock = lockReason(s.class, isAdmin(req));
    if (d.attendance?.length && lock) throw new HttpError(423, `Attendance can't be changed: ${lock}`);
    if (d.attendance?.length) {
      const enrolled = new Set((await prisma.enrollment.findMany({ where: { classId: s.classId }, select: { studentId: true } })).map((e) => e.studentId));
      if (d.attendance.some((a) => !enrolled.has(a.studentId))) throw new HttpError(400, "A student in the list isn't enrolled in this class");
    }

    const reportData = { summary: d.summary, challenges: d.challenges, nextSteps: d.nextSteps };
    await prisma.$transaction([
      ...(await attendanceWrites(s.id, d.attendance ?? [])),
      prisma.session.update({ where: { id: s.id }, data: { lessonId: d.lessonId, status: "COMPLETED" } }),
      prisma.sessionReport.upsert({
        where: { sessionId: s.id },
        create: { sessionId: s.id, authorId: req.user!.id, firstSubmittedAt: new Date(), ...reportData },
        // Editing sends it back for review, unless an admin is correcting an approved one.
        update: { ...reportData, ...(existing?.status === "APPROVED" ? {} : { status: "SUBMITTED", firstSubmittedAt: existing?.firstSubmittedAt ?? existing?.submittedAt, submittedAt: new Date() }) },
      }),
    ]);
    res.json({ ok: true });
  }),
);

// ---------- Review (admins) ----------

reportsRouter.post(
  "/reports/:id/review",
  requireAdmin,
  h(async (req, res) => {
    const { action, comment } = parse(
      z.object({ action: z.enum(["approve", "request_changes"]), comment: z.string().max(2000).default("") }),
      req.body,
    );
    if (action === "request_changes" && !comment.trim()) throw new HttpError(400, "Say what needs changing so the instructor knows what to fix");
    const report = await prisma.sessionReport.update({
      where: { id: req.params.id },
      data: {
        status: action === "approve" ? "APPROVED" : "CHANGES_REQUESTED",
        reviewComment: comment,
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
      },
      include: {
        session: {
          include: {
            instructor: { select: { name: true, email: true, active: true, emailReminders: true } },
            class: { select: { name: true, location: true, school: { select: { name: true } }, level: { select: { name: true } } } },
          },
        },
      },
    });
    const who = report.session.instructor;
    if (action === "request_changes" && who?.active) {
      await sendMail({
        to: who.email,
        subject: `Please update your report: ${report.session.class.name}, ${prettyDate(report.session.date)}`,
        text: [
          `Hi ${who.name.split(" ")[0]},`,
          `${req.user!.name} reviewed your report for:`,
          `• ${prettyDate(report.session.date)}: ${describeSession(report.session)}`,
          `Comment: ${comment}`,
          "Please update the report and resubmit it.",
        ].join("\n\n"),
        kind: "report-feedback",
        link: { url: `${APP_URL}/reports/session/${report.sessionId}`, label: "Update report" },
      });
    }
    res.json({ ok: true });
  }),
);

/** Admin nudges an instructor about their outstanding reports (sends their digest now). */
reportsRouter.post(
  "/instructors/:id/remind",
  requireAdmin,
  h(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user || !user.active) throw new HttpError(404, "Instructor not found or inactive");
    const owed = await prisma.session.count({ where: outstandingReportsWhere(user.id) });
    // The page must not claim an email went out when it was only logged.
    const result = await sendDigest(user, { force: true });
    res.json({ ok: result === "SENT", result, outstanding: owed });
  }),
);
