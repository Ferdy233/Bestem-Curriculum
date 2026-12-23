import type { Request } from "express";
import { Router } from "express";
import { z } from "zod";
import { h, HttpError, isAdmin, parse, prisma, requireAdmin, zDate, zId, zShort } from "../lib.js";
import { sendSessionReminder } from "../reminders.js";
import { clearFutureSlotSessions, findClashes, futureSlotDates, regenerateSlot } from "../schedule.js";
import { addDays, dateOnly, localDate, toMinutes, ymd } from "../time.js";

export const timetableRouter = Router();

const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, e.g. 09:30");
const zYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");

const timesOk = (t: { startTime: string; endTime: string }) => toMinutes(t.endTime) > toMinutes(t.startTime);

const slotInput = z
  .object({
    classId: zId,
    instructorId: zId.nullable().optional(),
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: zTime,
    endTime: zTime,
    startDate: zDate.optional(),
    endDate: zDate.optional(),
    location: zShort.default(""),
    force: z.boolean().optional(),
  })
  .refine(timesOk, { message: "End time must be after start time", path: ["endTime"] });

const slotInclude = {
  class: {
    select: {
      id: true,
      name: true,
      school: { select: { id: true, name: true } },
      level: { select: { name: true } },
      term: { select: { id: true, name: true, academicYear: true } },
      instructor: { select: { id: true, name: true } },
    },
  },
  instructor: { select: { id: true, name: true } },
  _count: { select: { sessions: true } },
} as const;

/** Throw 409 with the clash list unless the admin chose to schedule anyway. */
function rejectClashes(clashes: Awaited<ReturnType<typeof findClashes>>, force?: boolean) {
  if (clashes.length && !force) {
    const list = clashes.slice(0, 5).map((c) => `${c.date} ${c.startTime}–${c.endTime} ${c.className}${c.school ? ` (${c.school})` : ""}`).join("; ");
    const e = new HttpError(409, `The instructor is already booked: ${list}${clashes.length > 5 ? ` and ${clashes.length - 5} more` : ""}.`, "CLASH");
    throw e;
  }
}

/** Slot dates default to the class's term, then the class's own dates. */
async function resolveSlotDates(classId: string, startDate?: Date, endDate?: Date) {
  const cls = await prisma.class.findUnique({ where: { id: classId }, include: { term: true } });
  if (!cls) throw new HttpError(404, "Class not found");
  const start = startDate ?? cls.term?.startDate ?? cls.startDate;
  const end = endDate ?? cls.term?.endDate ?? cls.endDate;
  if (!end) throw new HttpError(400, "Give an end date: the class has no term or end date to repeat until");
  const s = dateOnly(ymd(start)), e = dateOnly(ymd(end));
  if (e < s) throw new HttpError(400, "End date must be after start date");
  if ((e.getTime() - s.getTime()) / 86400000 > 400) throw new HttpError(400, "A slot can repeat for at most about a year");
  return { cls, start: s, end: e };
}

// ---------- Weekly slots ----------

/** Slots someone teaches: assigned to them, inheriting their class's lead, or on a class they assist. */
const teaches = (userId: string) => ({
  OR: [{ instructorId: userId }, { instructorId: null, class: { instructorId: userId } }, { class: { assistants: { some: { id: userId } } } }],
});

timetableRouter.get(
  "/timetable/slots",
  h(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const slots = await prisma.timetableSlot.findMany({
      where: {
        AND: [
          ...(isAdmin(req) ? [] : [teaches(req.user!.id)]),
          ...(q.instructorId ? [teaches(q.instructorId)] : []),
          ...(q.schoolId ? [{ class: { schoolId: q.schoolId } }] : []),
          ...(q.termId ? [{ class: { termId: q.termId } }] : []),
        ],
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.current === "true" ? { endDate: { gte: dateOnly(localDate()) } } : {}),
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      include: slotInclude,
    });
    res.json(slots);
  }),
);

timetableRouter.post(
  "/timetable/slots",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(slotInput, req.body);
    const { cls, start, end } = await resolveSlotDates(d.classId, d.startDate, d.endDate);
    const instructorId = d.instructorId === undefined ? cls.instructorId : d.instructorId;
    const dates = futureSlotDates({ dayOfWeek: d.dayOfWeek, startDate: start, endDate: end });
    rejectClashes(await findClashes({ instructorId, dates, startTime: d.startTime, endTime: d.endTime }), d.force);
    const slot = await prisma.timetableSlot.create({
      data: { classId: d.classId, instructorId, dayOfWeek: d.dayOfWeek, startTime: d.startTime, endTime: d.endTime, startDate: start, endDate: end, location: d.location },
    });
    const created = await regenerateSlot(slot.id);
    res.status(201).json({ ...slot, sessionsCreated: created });
  }),
);

timetableRouter.patch(
  "/timetable/slots/:id",
  requireAdmin,
  h(async (req, res) => {
    const current = await prisma.timetableSlot.findUniqueOrThrow({ where: { id: req.params.id } });
    const d = parse(slotInput.innerType().partial().omit({ classId: true }), req.body);
    const next = {
      instructorId: d.instructorId === undefined ? current.instructorId : d.instructorId,
      dayOfWeek: d.dayOfWeek ?? current.dayOfWeek,
      startTime: d.startTime ?? current.startTime,
      endTime: d.endTime ?? current.endTime,
      startDate: d.startDate ? dateOnly(ymd(d.startDate)) : current.startDate,
      endDate: d.endDate ? dateOnly(ymd(d.endDate)) : current.endDate,
      location: d.location ?? current.location,
    };
    if (!timesOk(next)) throw new HttpError(400, "End time must be after start time");
    if (next.endDate < next.startDate) throw new HttpError(400, "End date must be after start date");
    const dates = futureSlotDates(next);
    rejectClashes(await findClashes({ ...next, dates, excludeSlotId: current.id }), d.force);
    const slot = await prisma.timetableSlot.update({ where: { id: current.id }, data: next });
    const created = await regenerateSlot(slot.id);
    res.json({ ...slot, sessionsCreated: created });
  }),
);

timetableRouter.delete(
  "/timetable/slots/:id",
  requireAdmin,
  h(async (req, res) => {
    // Past sessions and anything already recorded stay (detached from the slot).
    await clearFutureSlotSessions(req.params.id);
    await prisma.timetableSlot.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

// ---------- Dated sessions (the calendar) ----------

/** An instructor's calendar: sessions assigned to them, plus every session of a class they assist. */
const mineWhere = (req: Request) =>
  isAdmin(req) ? {} : { AND: [{ OR: [{ instructorId: req.user!.id }, { class: { assistants: { some: { id: req.user!.id } } } }] }] };

timetableRouter.get(
  "/timetable/sessions",
  h(async (req, res) => {
    const q = parse(
      z.object({
        from: zYmd,
        to: zYmd,
        schoolId: z.string().optional(),
        instructorId: z.string().optional(),
        classId: z.string().optional(),
      }),
      req.query,
    );
    const from = dateOnly(q.from), to = dateOnly(q.to);
    if ((to.getTime() - from.getTime()) / 86400000 > 62) throw new HttpError(400, "Ask for at most two months at a time");
    const sessions = await prisma.session.findMany({
      where: {
        date: { gte: from, lte: to },
        ...(q.instructorId ? { instructorId: q.instructorId } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.schoolId ? { class: { schoolId: q.schoolId } } : {}),
        ...mineWhere(req), // last, so an instructor's filter can't widen it
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
      include: {
        class: {
          select: {
            id: true,
            name: true,
            location: true,
            school: { select: { id: true, name: true } },
            level: { select: { name: true } },
          },
        },
        instructor: { select: { id: true, name: true } },
        lesson: { select: { title: true } },
        report: { select: { id: true, status: true } },
        _count: { select: { attendance: true } },
      },
    });
    res.json(sessions);
  }),
);

const oneOffInput = z
  .object({
    classId: zId,
    date: zYmd,
    startTime: zTime,
    endTime: zTime,
    instructorId: zId.nullable().optional(),
    force: z.boolean().optional(),
  })
  .refine(timesOk, { message: "End time must be after start time", path: ["endTime"] });

/** Admin adds a single session (an extra or make-up class). */
timetableRouter.post(
  "/timetable/sessions",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(oneOffInput, req.body);
    const cls = await prisma.class.findUniqueOrThrow({ where: { id: d.classId } });
    const instructorId = d.instructorId === undefined ? cls.instructorId : d.instructorId;
    rejectClashes(await findClashes({ instructorId, dates: [dateOnly(d.date)], startTime: d.startTime, endTime: d.endTime }), d.force);
    res.status(201).json(
      await prisma.session.create({
        data: { classId: d.classId, date: dateOnly(d.date), startTime: d.startTime, endTime: d.endTime, instructorId, isException: true },
      }),
    );
  }),
);

/** Admin changes one occurrence: cancel/reinstate, move it, or give it to another instructor. */
timetableRouter.patch(
  "/timetable/sessions/:id",
  requireAdmin,
  h(async (req, res) => {
    const s = await prisma.session.findUniqueOrThrow({ where: { id: req.params.id }, include: { report: { select: { id: true } } } });
    const d = parse(
      z.object({
        date: zYmd.optional(),
        startTime: zTime.optional(),
        endTime: zTime.optional(),
        instructorId: zId.nullable().optional(),
        status: z.enum(["SCHEDULED", "CANCELLED"]).optional(),
        cancelReason: z.string().max(300).optional(),
        force: z.boolean().optional(),
      }),
      req.body,
    );
    if (d.status === "CANCELLED" && s.report) throw new HttpError(409, "This session already has a report, so it can't be cancelled");
    const next = {
      date: d.date ? dateOnly(d.date) : s.date,
      startTime: d.startTime ?? s.startTime,
      endTime: d.endTime ?? s.endTime,
      instructorId: d.instructorId === undefined ? s.instructorId : d.instructorId,
    };
    if (next.startTime && next.endTime && !timesOk({ startTime: next.startTime, endTime: next.endTime })) {
      throw new HttpError(400, "End time must be after start time");
    }
    if ((d.status ?? s.status) !== "CANCELLED" && next.startTime && next.endTime) {
      rejectClashes(
        await findClashes({ instructorId: next.instructorId, dates: [next.date], startTime: next.startTime, endTime: next.endTime, excludeSessionId: s.id }),
        d.force,
      );
    }
    res.json(
      await prisma.session.update({
        where: { id: s.id },
        data: {
          ...next,
          isException: true,
          ...(d.status ? { status: d.status, cancelReason: d.status === "CANCELLED" ? d.cancelReason ?? "" : "" } : {}),
        },
      }),
    );
  }),
);

/** Admin deletes a one-off or untouched session outright. */
timetableRouter.delete(
  "/timetable/sessions/:id",
  requireAdmin,
  h(async (req, res) => {
    const s = await prisma.session.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { report: { select: { id: true } }, _count: { select: { attendance: true } } },
    });
    if (s.report || s._count.attendance) throw new HttpError(409, "This session has attendance or a report. Cancel it instead.");
    await prisma.session.delete({ where: { id: s.id } });
    res.status(204).end();
  }),
);

timetableRouter.post(
  "/timetable/sessions/:id/remind",
  requireAdmin,
  h(async (req, res) => {
    const s = await prisma.session.findUniqueOrThrow({ where: { id: req.params.id } });
    if (s.status === "CANCELLED") throw new HttpError(400, "This session is cancelled");
    if (s.date < addDays(dateOnly(localDate()), -60)) throw new HttpError(400, "That session is too long ago to remind about");
    const r = await sendSessionReminder(s.id);
    if (r === "NO_INSTRUCTOR") throw new HttpError(400, "No active instructor is assigned to this session");
    res.json({ result: r });
  }),
);
