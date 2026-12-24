import { Router } from "express";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin, zId } from "../lib.js";
import { applyAttendanceRules, attendanceSettings, awayFrom, isLate, minutesLate, monthOf } from "../attendanceRules.js";
import { dateOnly, localDate, localTime } from "../time.js";
import { checkFingerprint, checkOptions, phoneAnswer } from "../passkeys.js";

/** The staff register. Only admins see or change it; instructors clock themselves in and see their own day. */
export const staffAttendanceRouter = Router();

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => dateOnly(d).toJSON()?.startsWith(d), "isn't a real date");
const zStatus = z.enum(["PRESENT", "LATE", "ABSENT", "EXCUSED"]);

staffAttendanceRouter.get(
  "/staff-attendance",
  requireAdmin,
  h(async (req, res) => {
    const day = parse(zDay, req.query.date ?? localDate());
    const date = dateOnly(day);
    const [marks, totals, sessions, { workStart }] = await Promise.all([
      prisma.staffAttendance.findMany({ where: { date } }),
      prisma.staffAttendance.groupBy({ by: ["userId", "status"], where: { date: monthOf(date) }, _count: true }),
      prisma.session.findMany({
        where: { date, status: { not: "CANCELLED" }, instructorId: { not: null } },
        orderBy: { startTime: "asc" },
        select: { instructorId: true, class: { select: { school: { select: { name: true, lat: true, lng: true } } } } },
      }),
      attendanceSettings(),
    ]);
    const people = await prisma.user.findMany({
      where: { OR: [{ active: true }, { id: { in: marks.map((m) => m.userId) } }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    });
    res.json({
      date: day,
      today: localDate(),
      workStart,
      people: people.map((p) => {
        const mark = marks.find((m) => m.userId === p.id);
        const schools = [...new Map(sessions.flatMap((s) => (s.instructorId === p.id && s.class.school ? [[s.class.school.name, s.class.school] as const] : []))).values()];
        return {
          ...p,
          status: mark?.status ?? null,
          note: mark?.note ?? "",
          markedBy: mark?.markedBy ?? "",
          clock: mark?.clockedAt ? { time: localTime(mark.clockedAt), late: minutesLate(mark.clockedAt, workStart), lat: mark.lat, lng: mark.lng, accuracy: mark.accuracy, away: awayFrom(mark, schools) } : null,
          schools: schools.map((s) => s.name),
          month: Object.fromEntries(totals.filter((t) => t.userId === p.id).map((t) => [t.status, t._count])),
        };
      }),
    });
  }),
);

/** Saves one day. A null status clears that person's mark. */
staffAttendanceRouter.put(
  "/staff-attendance",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(z.object({ date: zDay, marks: z.array(z.object({ userId: zId, status: zStatus.nullable(), note: z.string().trim().max(300).default("") })).max(500) }), req.body);
    if (d.date > localDate()) throw new HttpError(400, "You can't mark attendance for a day that hasn't come yet.");
    const ids = [...new Set(d.marks.map((m) => m.userId))];
    if (ids.length !== d.marks.length || (await prisma.user.count({ where: { id: { in: ids } } })) !== ids.length) throw new HttpError(400, "Someone in the list isn't on the staff");
    const date = dateOnly(d.date);
    await prisma.$transaction(
      d.marks.map(({ userId, status, note }) => {
        // Clearing a mark removes the clock-in too, so the person can clock in again.
        if (!status) return prisma.staffAttendance.deleteMany({ where: { userId, date } });
        const data = { status, note, markedBy: req.user!.name };
        return prisma.staffAttendance.upsert({ where: { userId_date: { userId, date } }, create: { userId, date, ...data }, update: data });
      }),
    );
    for (const id of ids) await applyAttendanceRules(id, date);
    res.status(204).end();
  }),
);

const mine = async (userId: string) => {
  const date = dateOnly(localDate());
  const [mark, late, { workStart }, fingerprints] = await Promise.all([
    prisma.staffAttendance.findUnique({ where: { userId_date: { userId, date } } }),
    prisma.staffAttendance.count({ where: { userId, status: "LATE", date: monthOf(date) } }),
    attendanceSettings(),
    prisma.passkey.count({ where: { userId } }),
  ]);
  return { fingerprint: fingerprints > 0, time: mark?.clockedAt ? localTime(mark.clockedAt) : null, status: mark?.status ?? null, late, workStart };
};

staffAttendanceRouter.get(
  "/clock-in",
  h(async (req, res) => {
    res.json(await mine(req.user!.id));
  }),
);

staffAttendanceRouter.post(
  "/clock-in/fingerprint-options",
  h(async (req, res) => {
    res.json(await checkOptions(req, req.user!.id));
  }),
);

/** Uses the server's clock, never the phone's. Anyone who has set up a fingerprint must give it. */
staffAttendanceRouter.post(
  "/clock-in",
  h(async (req, res) => {
    const d = parse(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(1e7) }), req.body);
    const { fingerprint } = parse(z.object({ fingerprint: phoneAnswer.optional() }), req.body);
    const userId = req.user!.id, now = new Date(), date = dateOnly(localDate(now));
    const place = { ...d, accuracy: Math.round(d.accuracy), clockedAt: now };
    const { workStart } = await attendanceSettings();
    const saved = await prisma.staffAttendance.findUnique({ where: { userId_date: { userId, date } } });
    if (saved?.clockedAt) throw new HttpError(409, `You already clocked in at ${localTime(saved.clockedAt)}.`);
    if (await prisma.passkey.count({ where: { userId } })) {
      if (!fingerprint) throw new HttpError(403, "Refresh the page, then clock in with your fingerprint.");
      if ((await checkFingerprint(req, fingerprint)) !== userId) throw new HttpError(403, "That fingerprint belongs to someone else's account.");
    }
    // A mark an admin already made for today stays as they made it.
    if (saved) await prisma.staffAttendance.update({ where: { id: saved.id }, data: place });
    else await prisma.staffAttendance.create({ data: { ...place, userId, date, status: isLate(now, workStart) ? "LATE" : "PRESENT", markedBy: req.user!.name } });
    await applyAttendanceRules(userId, date);
    res.status(201).json(await mine(userId));
  }),
);
