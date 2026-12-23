import { Router } from "express";
import { z } from "zod";
import { classesOf, h, HttpError, isAdmin, parse, prisma, requireAdmin, zEmail, zLong, zName, zOptDate, zShort, enrollableBy } from "../lib.js";

export const studentsRouter = Router();

const studentInput = z.object({
  admissionNo: z.string().trim().max(40).optional(),
  firstName: zName,
  lastName: zName,
  gender: z.enum(["FEMALE", "MALE", "UNSPECIFIED"]).default("UNSPECIFIED"),
  status: z.enum(["ACTIVE", "INACTIVE", "GRADUATED"]).default("ACTIVE"),
  dateOfBirth: zOptDate,
  school: zShort.default(""),
  guardianName: zShort.default(""),
  guardianPhone: zShort.default(""),
  guardianEmail: zEmail.or(z.literal("")).default(""),
  notes: zLong.default(""),
});

/** Next free admission number for this year: BST-2026-0001, BST-2026-0002, ... */
async function nextAdmissionNos(count: number) {
  const prefix = `BST-${new Date().getFullYear()}-`;
  const existing = await prisma.student.findMany({ where: { admissionNo: { startsWith: prefix } }, select: { admissionNo: true } });
  let n = existing.reduce((max, s) => Math.max(max, parseInt(s.admissionNo!.slice(prefix.length), 10) || 0), 0);
  return Array.from({ length: count }, () => `${prefix}${String(++n).padStart(4, "0")}`);
}

/** Instructors only see students enrolled in one of their classes. */
const visibleTo = (req: Parameters<typeof isAdmin>[0]) =>
  isAdmin(req) ? {} : { enrollments: { some: { class: classesOf(req.user!.id) } } };

studentsRouter.get(
  "/students",
  h(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const status = String(req.query.status ?? "");
    const search = q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" as const } },
            { lastName: { contains: q, mode: "insensitive" as const } },
            { guardianName: { contains: q, mode: "insensitive" as const } },
            { admissionNo: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {};
    const statusFilter = ["ACTIVE", "INACTIVE", "GRADUATED"].includes(status) ? { status: status as "ACTIVE" } : {};
    const students = await prisma.student.findMany({
      where: { AND: [visibleTo(req), search, statusFilter] },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      include: {
        enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { id: true, name: true } } } },
      },
    });
    res.json(students);
  }),
);

/** Minimal search for enrolling into a class. Instructors only find students they are allowed to enrol. */
studentsRouter.get(
  "/students/lookup",
  h(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    res.json(
      await prisma.student.findMany({
        where: {
          status: "ACTIVE",
          AND: [await enrollableBy(req)],
          ...(q
            ? {
                OR: [
                  { firstName: { contains: q, mode: "insensitive" } },
                  { lastName: { contains: q, mode: "insensitive" } },
                  { admissionNo: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        take: 50,
        select: { id: true, firstName: true, lastName: true, admissionNo: true, school: true },
      }),
    );
  }),
);

studentsRouter.get(
  "/students/:id",
  h(async (req, res) => {
    const student = await prisma.student.findFirst({
      where: { id: req.params.id, ...visibleTo(req) },
      include: {
        enrollments: {
          orderBy: { enrolledAt: "desc" },
          include: {
            class: {
              select: {
                id: true,
                name: true,
                term: { select: { id: true, name: true, academicYear: true } },
                level: { select: { name: true, program: { select: { name: true } } } },
              },
            },
          },
        },
        results: {
          where: { publishedAt: { not: null } },
          orderBy: { publishedAt: "desc" },
          select: {
            classId: true,
            finalScore: true,
            grade: true,
            position: true,
            classSize: true,
            attendanceRate: true,
            publishedAt: true,
            class: { select: { name: true, term: { select: { name: true, academicYear: true } }, level: { select: { name: true } } } },
          },
        },
      },
    });
    if (!student) throw new HttpError(404, "Student not found");

    // Per-class running summary: attendance rate and average grade.
    const summaries = await Promise.all(
      student.enrollments.map(async (e) => {
        const [att, grades] = await Promise.all([
          prisma.attendance.groupBy({
            by: ["status"],
            where: { studentId: student.id, session: { classId: e.classId } },
            _count: true,
          }),
          prisma.grade.findMany({
            where: { studentId: student.id, assessment: { classId: e.classId } },
            include: { assessment: { select: { maxScore: true } } },
          }),
        ]);
        const total = att.reduce((s, a) => s + a._count, 0);
        const attended = att.filter((a) => a.status === "PRESENT" || a.status === "LATE").reduce((s, a) => s + a._count, 0);
        const avg = grades.length ? grades.reduce((s, g) => s + g.score / g.assessment.maxScore, 0) / grades.length : null;
        return { classId: e.classId, attendanceRate: total ? attended / total : null, sessionsRecorded: total, averageGrade: avg };
      }),
    );
    res.json({ ...student, summaries });
  }),
);

/** Admins and instructors can register students (instructors then enrol them in their class). */
studentsRouter.post(
  "/students",
  h(async (req, res) => {
    const d = parse(studentInput, req.body);
    // Retry once if two people register a student at the same moment and pick the same number.
    for (let attempt = 0; ; attempt++) {
      try {
        const admissionNo = d.admissionNo || (await nextAdmissionNos(1))[0];
        return res.status(201).json(await prisma.student.create({ data: { ...d, admissionNo } }));
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002" || d.admissionNo || attempt > 2) throw e;
      }
    }
  }),
);

/** Bulk import. All rows are checked first; nothing is saved unless every row is valid. */
studentsRouter.post(
  "/students/import",
  requireAdmin,
  h(async (req, res) => {
    const { students } = parse(z.object({ students: z.array(z.unknown()).min(1).max(1000) }), req.body);
    const errors: { row: number; error: string }[] = [];
    const valid = students.flatMap((raw, i) => {
      const r = studentInput.safeParse(raw);
      if (!r.success) {
        errors.push({ row: i + 1, error: r.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
        return [];
      }
      return [r.data];
    });
    const given = valid.map((s) => s.admissionNo).filter(Boolean) as string[];
    if (new Set(given).size !== given.length) errors.push({ row: 0, error: "The file repeats an admission number" });
    const taken = await prisma.student.findMany({ where: { admissionNo: { in: given } }, select: { admissionNo: true } });
    taken.forEach((t) => errors.push({ row: valid.findIndex((v) => v.admissionNo === t.admissionNo) + 1, error: `Admission number ${t.admissionNo} already exists` }));
    if (errors.length) return res.status(400).json({ error: `${errors.length} row(s) have problems; nothing was imported.`, rows: errors });

    const numbers = await nextAdmissionNos(valid.filter((v) => !v.admissionNo).length);
    let k = 0;
    // One write for the whole file: hundreds of single inserts ran past the hosting time limit.
    const [created] = await prisma.$transaction([
      prisma.student.createMany({ data: valid.map((v) => ({ ...v, admissionNo: v.admissionNo || numbers[k++] })) }),
    ]);
    res.status(201).json({ created: created.count });
  }),
);

studentsRouter.patch(
  "/students/:id",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(studentInput.partial(), req.body);
    if (d.admissionNo === "") delete d.admissionNo;
    res.json(await prisma.student.update({ where: { id: req.params.id }, data: d }));
  }),
);

studentsRouter.delete(
  "/students/:id",
  requireAdmin,
  h(async (req, res) => {
    const published = await prisma.termResult.count({ where: { studentId: req.params.id, publishedAt: { not: null } } });
    if (published) {
      throw new HttpError(409, "This student has published results. Set their status to Inactive or Graduated instead of deleting.");
    }
    await prisma.student.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);
