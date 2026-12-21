import { Router } from "express";
import { z } from "zod";
import { assertClassAccess, assertClassEditable, h, HttpError, parse, prisma, zId, zOptDate } from "../lib.js";

export const progressRouter = Router();

const assessmentInput = z.object({
  title: z.string().trim().min(1),
  moduleId: zId.nullable().optional(),
  categoryId: zId.nullable().optional(),
  maxScore: z.coerce.number().positive().default(100),
  date: zOptDate,
});

async function assessmentClassId(id: string) {
  const a = await prisma.assessment.findUnique({ where: { id }, select: { classId: true } });
  if (!a) throw new HttpError(404, "Assessment not found");
  return a.classId;
}

async function assertModuleInClass(classId: string, moduleId: string | null | undefined) {
  if (!moduleId) return;
  const cls = await prisma.class.findUniqueOrThrow({ where: { id: classId }, select: { levelId: true } });
  if (!(await prisma.module.count({ where: { id: moduleId, levelId: cls.levelId } }))) {
    throw new HttpError(400, "That module isn't part of this class's level");
  }
}

progressRouter.get(
  "/classes/:id/assessments",
  h(async (req, res) => {
    await assertClassAccess(req, req.params.id);
    res.json(
      await prisma.assessment.findMany({
        where: { classId: req.params.id },
        orderBy: [{ date: "asc" }, { title: "asc" }],
        include: { module: { select: { id: true, name: true } }, category: { select: { id: true, name: true, weight: true } }, grades: true },
      }),
    );
  }),
);

progressRouter.post(
  "/classes/:id/assessments",
  h(async (req, res) => {
    await assertClassEditable(req, req.params.id);
    const d = parse(assessmentInput, req.body);
    await assertModuleInClass(req.params.id, d.moduleId);
    res.status(201).json(await prisma.assessment.create({ data: { ...d, classId: req.params.id } }));
  }),
);

progressRouter.patch(
  "/assessments/:id",
  h(async (req, res) => {
    const classId = await assessmentClassId(req.params.id);
    await assertClassEditable(req, classId);
    const d = parse(assessmentInput.partial(), req.body);
    await assertModuleInClass(classId, d.moduleId);
    res.json(await prisma.assessment.update({ where: { id: req.params.id }, data: d }));
  }),
);

progressRouter.delete(
  "/assessments/:id",
  h(async (req, res) => {
    await assertClassEditable(req, await assessmentClassId(req.params.id));
    await prisma.assessment.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

progressRouter.put(
  "/assessments/:id/grades",
  h(async (req, res) => {
    const classId = await assessmentClassId(req.params.id);
    await assertClassEditable(req, classId);
    const assessment = await prisma.assessment.findUniqueOrThrow({ where: { id: req.params.id } });
    const { grades } = parse(
      z.object({
        grades: z.array(
          z.object({ studentId: zId, score: z.number().min(0).nullable(), comment: z.string().default("") }),
        ),
      }),
      req.body,
    );
    const over = grades.find((g) => g.score !== null && g.score > assessment.maxScore);
    if (over) throw new HttpError(400, `Scores can't be above the maximum of ${assessment.maxScore}`);
    const enrolled = new Set(
      (await prisma.enrollment.findMany({ where: { classId }, select: { studentId: true } })).map((e) => e.studentId),
    );
    if (grades.some((g) => !enrolled.has(g.studentId))) throw new HttpError(400, "A student in the list isn't enrolled in this class");

    await prisma.$transaction(
      grades.map((g) =>
        g.score === null
          ? prisma.grade.deleteMany({ where: { assessmentId: req.params.id, studentId: g.studentId } })
          : prisma.grade.upsert({
              where: { assessmentId_studentId: { assessmentId: req.params.id, studentId: g.studentId } },
              create: { assessmentId: req.params.id, studentId: g.studentId, score: g.score, comment: g.comment },
              update: { score: g.score, comment: g.comment },
            }),
      ),
    );
    res.json({ ok: true });
  }),
);

/** Progress report: curriculum coverage for the class plus per-student attendance and grades. */
progressRouter.get(
  "/classes/:id/progress",
  h(async (req, res) => {
    await assertClassAccess(req, req.params.id);
    const cls = await prisma.class.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        level: { include: { modules: { orderBy: { position: "asc" }, include: { lessons: { select: { id: true } } } } } },
        enrollments: { include: { student: { select: { id: true, firstName: true, lastName: true } } } },
        sessions: { select: { lessonId: true, attendance: { select: { studentId: true, status: true } } } },
        assessments: { select: { id: true, maxScore: true, grades: { select: { studentId: true, score: true } } } },
      },
    });

    const covered = new Set(cls.sessions.map((s) => s.lessonId).filter(Boolean) as string[]);
    const modules = cls.level.modules.map((m) => ({
      id: m.id,
      name: m.name,
      totalLessons: m.lessons.length,
      coveredLessons: m.lessons.filter((l) => covered.has(l.id)).length,
    }));
    const totalLessons = modules.reduce((s, m) => s + m.totalLessons, 0);

    const students = cls.enrollments.map((e) => {
      const marks = cls.sessions.flatMap((s) => s.attendance.filter((a) => a.studentId === e.studentId));
      const attended = marks.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;
      const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 } as Record<string, number>;
      marks.forEach((a) => counts[a.status]++);
      const pct = cls.assessments.flatMap((a) =>
        a.grades.filter((g) => g.studentId === e.studentId).map((g) => g.score / a.maxScore),
      );
      return {
        enrollmentId: e.id,
        status: e.status,
        student: e.student,
        attendance: { ...counts, recorded: marks.length, rate: marks.length ? attended / marks.length : null },
        assessmentsGraded: pct.length,
        averageGrade: pct.length ? pct.reduce((a, b) => a + b, 0) / pct.length : null,
      };
    });
    students.sort((a, b) => a.student.lastName.localeCompare(b.student.lastName));

    res.json({
      sessions: cls.sessions.length,
      assessments: cls.assessments.length,
      coverage: { covered: covered.size, total: totalLessons, modules },
      students,
    });
  }),
);
