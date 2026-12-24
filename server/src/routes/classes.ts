import { Router } from "express";
import { z } from "zod";
import { attendanceWrites } from "../bulk.js";
import { assertClassAccess, assertClassEditable, assertClassLead, classesOf, h, HttpError, isAdmin, lockReason, parse, prisma, zDate, zId, zLong, zName, zOptDate, zShort, enrollableBy } from "../lib.js";

export const classesRouter = Router();

const classInput = z.object({
  name: zName,
  termId: zId,
  schoolId: zId,
  levelId: zId,
  instructorId: zId.nullable().optional(),
  startDate: zDate,
  endDate: zOptDate,
  schedule: zShort.default(""),
  location: zShort.default(""),
  type: z.enum(["REGULAR", "SATURDAY", "SUMMER", "HOLIDAY"]).default("REGULAR"),
  /** Admins only. */
  assistantIds: z.array(zId).max(20).optional(),
});

/** Assistants as a Prisma relation write; the lead instructor is never also an assistant. */
const assistantsData = (ids: string[] | undefined, leadId: string | null | undefined, mode: "connect" | "set") =>
  ids === undefined ? {} : { assistants: { [mode]: [...new Set(ids)].filter((id) => id !== leadId).map((id) => ({ id })) } };

const people = { select: { id: true, name: true }, orderBy: { name: "asc" as const } };

classesRouter.get(
  "/classes",
  h(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const classes = await prisma.class.findMany({
      where: {
        ...(q.termId ? { termId: q.termId } : {}),
        ...(q.schoolId ? { schoolId: q.schoolId } : {}),
        ...(q.type ? { type: q.type as "REGULAR" } : {}),
        AND: [
          ...(q.instructorId ? [classesOf(q.instructorId)] : []),
          ...(isAdmin(req) ? [] : [classesOf(req.user!.id)]), // instructors only ever see their own classes
        ],
      },
      orderBy: [{ term: { startDate: "desc" } }, { name: "asc" }],
      include: {
        term: { select: { id: true, name: true, academicYear: true, status: true } },
        school: { select: { id: true, name: true } },
        level: { select: { id: true, name: true, program: { select: { id: true, name: true } } } },
        instructor: { select: { id: true, name: true } },
        assistants: people,
        slots: { select: { dayOfWeek: true, startTime: true, endTime: true }, orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
        _count: { select: { enrollments: { where: { status: "ACTIVE" } }, sessions: { where: { status: "COMPLETED" } } } },
      },
    });
    res.json(classes);
  }),
);

classesRouter.get(
  "/classes/:id",
  h(async (req, res) => {
    const access = await assertClassAccess(req, req.params.id);
    const cls = await prisma.class.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        term: true,
        school: { select: { id: true, name: true } },
        level: {
          include: {
            program: { select: { id: true, name: true } },
            modules: { orderBy: { position: "asc" }, include: { lessons: { orderBy: { position: "asc" } } } },
          },
        },
        instructor: { select: { id: true, name: true } },
        assistants: people,
        enrollments: {
          include: { student: { select: { id: true, firstName: true, lastName: true, guardianName: true, guardianPhone: true } } },
          orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
        },
      },
    });
    res.json({ ...cls, myRole: access.role, lockReason: lockReason(cls, isAdmin(req)) });
  }),
);

async function assertOpenTerm(termId: string | undefined) {
  if (!termId) return;
  const t = await prisma.term.findUnique({ where: { id: termId } });
  if (!t) throw new HttpError(400, "Unknown term");
  if (t.status === "CLOSED") throw new HttpError(400, "That term is closed");
}

/**
 * Instructors pick up new classes only at schools they already teach at. Otherwise anyone could open a class
 * at another school and enrol its students to read their guardians' contact details.
 */
async function assertOwnSchool(req: Parameters<typeof isAdmin>[0], schoolId: string | undefined) {
  if (isAdmin(req) || !schoolId) return;
  if (!(await prisma.class.count({ where: { AND: [{ schoolId }, classesOf(req.user!.id)] } }))) {
    throw new HttpError(403, "You don't teach at this school yet. Ask an admin to set up your first class there.");
  }
}

/** Admins create any class; instructors create classes they teach themselves. */
classesRouter.post(
  "/classes",
  h(async (req, res) => {
    const { assistantIds, ...d } = parse(classInput, req.body);
    await assertOpenTerm(d.termId);
    await assertOwnSchool(req, d.schoolId);
    if (!isAdmin(req)) {
      if (assistantIds?.length) throw new HttpError(403, "Only admins can add assistant instructors");
      d.instructorId = req.user!.id;
    }
    res.status(201).json(await prisma.class.create({ data: { ...d, ...assistantsData(assistantIds, d.instructorId, "connect") } }));
  }),
);

/** Instructors may edit their own classes but not hand them to someone else. */
classesRouter.patch(
  "/classes/:id",
  h(async (req, res) => {
    const cls = await assertClassLead(req, req.params.id);
    const { assistantIds, ...d } = parse(classInput.partial(), req.body);
    if (!isAdmin(req)) {
      if (d.instructorId !== undefined && d.instructorId !== req.user!.id) throw new HttpError(403, "Only admins can reassign a class");
      if (assistantIds !== undefined) throw new HttpError(403, "Only admins can change assistant instructors");
      delete d.instructorId;
    }
    if (d.termId) await assertOpenTerm(d.termId);
    await assertOwnSchool(req, d.schoolId);
    const lead = d.instructorId !== undefined ? d.instructorId : cls.instructorId;
    // A new lead who was an assistant stops being one.
    const assistants =
      assistantIds !== undefined
        ? assistantsData(assistantIds, lead, "set")
        : lead
          ? { assistants: { disconnect: [{ id: lead }] } }
          : {};
    res.json(await prisma.class.update({ where: { id: req.params.id }, data: { ...d, ...assistants } }));
  }),
);

/** Admins delete any class; lead instructors only an empty class they created by mistake. */
classesRouter.delete(
  "/classes/:id",
  h(async (req, res) => {
    await assertClassLead(req, req.params.id);
    if (!isAdmin(req)) {
      const c = await prisma.class.findUniqueOrThrow({
        where: { id: req.params.id },
        select: { _count: { select: { enrollments: true, assessments: true, sessions: { where: { OR: [{ report: { isNot: null } }, { attendance: { some: {} } }] } } } } },
      });
      if (c._count.enrollments || c._count.assessments || c._count.sessions) {
        throw new HttpError(409, "This class already has students or records. Ask an admin to remove it.");
      }
    }
    // MongoDB keeps many-to-many links as id lists on both sides: unlink first so no stale ids are left behind.
    await prisma.$transaction([
      prisma.class.update({ where: { id: req.params.id }, data: { assistants: { set: [] } } }),
      prisma.class.delete({ where: { id: req.params.id } }),
    ]);
    res.status(204).end();
  }),
);

// ---------- Enrolment (admin or the class's instructor) ----------

classesRouter.post(
  "/classes/:id/enrollments",
  h(async (req, res) => {
    await assertClassEditable(req, req.params.id);
    const { studentIds } = parse(z.object({ studentIds: z.array(zId).min(1).max(1000) }), req.body);
    if (!isAdmin(req)) {
      const wanted = [...new Set(studentIds)];
      const allowed = await prisma.student.count({ where: { AND: [{ id: { in: wanted } }, await enrollableBy(req)] } });
      if (allowed !== wanted.length) throw new HttpError(403, "You can only enrol students from the schools you teach at. Ask an admin to add the others.");
    }
    // Only add students who aren't enrolled yet (MongoDB has no "skip duplicates" on insert).
    const already = new Set(
      (await prisma.enrollment.findMany({ where: { classId: req.params.id, studentId: { in: studentIds } }, select: { studentId: true } })).map((e) => e.studentId),
    );
    const fresh = [...new Set(studentIds)].filter((id) => !already.has(id));
    if (fresh.length) await prisma.enrollment.createMany({ data: fresh.map((studentId) => ({ classId: req.params.id, studentId })) });
    // Re-activate anyone previously withdrawn.
    await prisma.enrollment.updateMany({
      where: { classId: req.params.id, studentId: { in: studentIds }, status: "WITHDRAWN" },
      data: { status: "ACTIVE" },
    });
    res.status(201).json({ ok: true });
  }),
);
async function assertEnrollmentAccess(req: Parameters<typeof isAdmin>[0], enrollmentId: string) {
  const e = await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { classId: true } });
  if (!e) throw new HttpError(404, "Enrolment not found");
  // Once results are submitted or published the roster is part of the record.
  await assertClassEditable(req, e.classId);
}

classesRouter.patch(
  "/enrollments/:id",
  h(async (req, res) => {
    await assertEnrollmentAccess(req, req.params.id);
    const { status } = parse(z.object({ status: z.enum(["ACTIVE", "COMPLETED", "WITHDRAWN"]) }), req.body);
    res.json(await prisma.enrollment.update({ where: { id: req.params.id }, data: { status } }));
  }),
);
classesRouter.delete(
  "/enrollments/:id",
  h(async (req, res) => {
    await assertEnrollmentAccess(req, req.params.id);
    // Removing someone deletes their records for this class; instructors must withdraw instead once there's data.
    if (!isAdmin(req)) {
      const e = await prisma.enrollment.findUniqueOrThrow({ where: { id: req.params.id } });
      const data =
        (await prisma.attendance.count({ where: { studentId: e.studentId, session: { classId: e.classId } } })) +
        (await prisma.grade.count({ where: { studentId: e.studentId, assessment: { classId: e.classId } } }));
      if (data) throw new HttpError(409, "This student has attendance or grades in this class. Set them to Withdrawn instead.");
    }
    await prisma.enrollment.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

// ---------- Sessions & attendance (admin or the class instructor) ----------

const sessionInput = z.object({
  date: zDate,
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  lessonId: zId.nullable().optional(),
  notes: zLong.default(""),
});

async function assertLessonInClass(classId: string, lessonId: string | null | undefined) {
  if (!lessonId) return;
  const cls = await prisma.class.findUniqueOrThrow({ where: { id: classId }, select: { levelId: true } });
  const ok = await prisma.lesson.count({ where: { id: lessonId, module: { levelId: cls.levelId } } });
  if (!ok) throw new HttpError(400, "That lesson isn't part of this class's level");
}

async function sessionClassId(sessionId: string) {
  const s = await prisma.session.findUnique({ where: { id: sessionId }, select: { classId: true } });
  if (!s) throw new HttpError(404, "Session not found");
  return s.classId;
}

classesRouter.get(
  "/classes/:id/sessions",
  h(async (req, res) => {
    await assertClassAccess(req, req.params.id);
    res.json(
      await prisma.session.findMany({
        where: { classId: req.params.id },
        orderBy: { date: "desc" },
        include: {
          lesson: { select: { id: true, title: true, module: { select: { name: true } } } },
          attendance: true,
          instructor: { select: { id: true, name: true } },
          report: { select: { id: true, status: true } },
        },
      }),
    );
  }),
);

classesRouter.post(
  "/classes/:id/sessions",
  h(async (req, res) => {
    await assertClassEditable(req, req.params.id);
    const d = parse(sessionInput, req.body);
    await assertLessonInClass(req.params.id, d.lessonId);
    res.status(201).json(await prisma.session.create({ data: { ...d, classId: req.params.id, instructorId: req.user!.id, isException: true } }));
  }),
);

classesRouter.patch(
  "/sessions/:id",
  h(async (req, res) => {
    const classId = await sessionClassId(req.params.id);
    await assertClassEditable(req, classId);
    const d = parse(sessionInput.partial(), req.body);
    await assertLessonInClass(classId, d.lessonId);
    // The timetable is the admin's: instructors fill in what happened, not when it happens.
    if (!isAdmin(req)) {
      const now = await prisma.session.findUniqueOrThrow({ where: { id: req.params.id } });
      const moved = (d.date && +d.date !== +now.date) || (d.startTime !== undefined && d.startTime !== now.startTime) || (d.endTime !== undefined && d.endTime !== now.endTime);
      if (moved && !now.isException) throw new HttpError(403, "Only an admin can change the timetable");
    }
    res.json(await prisma.session.update({ where: { id: req.params.id }, data: d }));
  }),
);

classesRouter.delete(
  "/sessions/:id",
  h(async (req, res) => {
    await assertClassEditable(req, await sessionClassId(req.params.id));
    if (!isAdmin(req) && (await prisma.session.count({ where: { id: req.params.id, slotId: { not: null } } }))) throw new HttpError(403, "Only an admin can change the timetable");
    await prisma.session.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

classesRouter.put(
  "/sessions/:id/attendance",
  h(async (req, res) => {
    const classId = await sessionClassId(req.params.id);
    await assertClassEditable(req, classId);
    const { records } = parse(
      z.object({
        records: z.array(z.object({ studentId: zId, status: z.enum(["PRESENT", "LATE", "ABSENT", "EXCUSED"]).nullable() })),
      }),
      req.body,
    );
    const enrolled = new Set(
      (await prisma.enrollment.findMany({ where: { classId }, select: { studentId: true } })).map((e) => e.studentId),
    );
    const bad = records.find((r) => !enrolled.has(r.studentId));
    if (bad) throw new HttpError(400, "A student in the list isn't enrolled in this class");

    await prisma.$transaction(await attendanceWrites(req.params.id, records));
    res.json({ ok: true });
  }),
);
