import { Prisma } from "@prisma/client";
import { resultWrites } from "./bulk.js";
import { prisma } from "./lib.js";

export type Band = { grade: string; minScore: number; remark: string };

export const bandFor = (score: number | null, bands: Band[]) =>
  score === null ? null : [...bands].sort((a, b) => b.minScore - a.minScore).find((b) => score >= b.minScore - 1e-9) ?? null;

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * How results are worked out (shown to staff on the Results tab):
 * - Each graded assessment is converted to a percentage.
 * - A student's score in a category is the average of their percentages in that category's assessments.
 *   Ungraded assessments are left out and reported as "missing" so staff can fill them in.
 * - The final score is the weighted average of the category scores, using the weights from Settings,
 *   over the categories this class actually used. A student with nothing recorded in one of those
 *   categories is Incomplete: no final score, grade or position until it is marked. Assessments without a category only count
 *   when the class has no categorised assessments at all.
 * - Positions rank students by final score; equal scores share a position (1, 2, 2, 4).
 * - Attendance rate counts Present and Late as attended.
 */
export const gradingRules = () =>
  Promise.all([prisma.assessmentCategory.findMany({ orderBy: { position: "asc" } }), prisma.gradeBand.findMany({ orderBy: { minScore: "desc" } })]);

export async function computeClassResults(classId: string, rules = gradingRules()) {
  const [cls, [allCategories, bands]] = await Promise.all([
    prisma.class.findUniqueOrThrow({
      where: { id: classId },
      include: {
        term: true,
        school: { select: { id: true, name: true } },
        instructor: { select: { id: true, name: true } },
        level: { select: { id: true, name: true, program: { select: { id: true, name: true } } } },
        enrollments: {
          where: { status: { not: "WITHDRAWN" } },
          include: { student: { select: { id: true, firstName: true, lastName: true, admissionNo: true, gender: true } } },
        },
        assessments: {
          orderBy: [{ date: "asc" }, { title: "asc" }],
          include: { grades: true, category: true, module: { select: { name: true } } },
        },
        sessions: { select: { attendance: { select: { studentId: true, status: true } } } },
        results: true,
      },
    }),
    rules,
  ]);

  const categorised = cls.assessments.filter((a) => a.categoryId);
  const useGeneral = categorised.length === 0 && cls.assessments.length > 0;
  const groups = [
    ...allCategories
      .filter((c) => cls.assessments.some((a) => a.categoryId === c.id))
      .map((c) => ({ id: c.id, name: c.name, weight: c.weight })),
    ...(useGeneral ? [{ id: "general", name: "Assessments", weight: 100 }] : []),
  ];
  const uncountedAssessments = useGeneral ? 0 : cls.assessments.filter((a) => !a.categoryId).length;
  const groupOf = (a: { categoryId: string | null }) => a.categoryId ?? (useGeneral ? "general" : null);

  const rows = cls.enrollments.map((e) => {
    const sid = e.studentId;
    const assessments = cls.assessments.map((a) => {
      const g = a.grades.find((x) => x.studentId === sid);
      return {
        id: a.id,
        title: a.title,
        category: a.category?.name ?? null,
        module: a.module?.name ?? null,
        score: g ? g.score : null,
        maxScore: a.maxScore,
        percent: g ? (g.score / a.maxScore) * 100 : null,
        comment: g?.comment ?? "",
      };
    });
    const categories = groups.map((grp) => {
      const pcts = cls.assessments
        .filter((a) => groupOf(a) === grp.id)
        .map((a) => assessments.find((x) => x.id === a.id)!.percent)
        .filter((p): p is number => p !== null);
      return { id: grp.id, name: grp.name, weight: grp.weight, score: pcts.length ? round1(pcts.reduce((s, p) => s + p, 0) / pcts.length) : null };
    });
    const scored = categories.filter((c) => c.score !== null && c.weight > 0);
    const wsum = scored.reduce((s, c) => s + c.weight, 0);
    const incomplete = categories.some((c) => c.weight > 0 && c.score === null) && scored.length > 0;
    const finalScore = wsum > 0 && !incomplete ? round1(scored.reduce((s, c) => s + c.weight * c.score!, 0) / wsum) : null;
    const marks = cls.sessions.flatMap((s) => s.attendance.filter((a) => a.studentId === sid));
    const attended = marks.filter((m) => m.status === "PRESENT" || m.status === "LATE").length;
    const band = bandFor(finalScore, bands);
    const saved = cls.results.find((r) => r.studentId === sid);
    return {
      student: e.student,
      enrollmentStatus: e.status,
      assessments,
      categories,
      missing: assessments.filter((a) => a.score === null && (groupOf(cls.assessments.find((x) => x.id === a.id)!) !== null)).length,
      finalScore,
      incomplete,
      grade: band?.grade ?? null,
      gradeRemark: band?.remark ?? null,
      position: null as number | null,
      classSize: 0,
      attendanceRate: marks.length ? attended / marks.length : null,
      attendanceRecorded: marks.length,
      instructorRemark: saved?.instructorRemark ?? "",
      adminRemark: saved?.adminRemark ?? "",
    };
  });

  // Positions, with ties sharing a rank.
  const ranked = rows.filter((r) => r.finalScore !== null).sort((a, b) => b.finalScore! - a.finalScore!);
  ranked.forEach((r, i) => {
    r.position = i > 0 && ranked[i - 1].finalScore === r.finalScore ? ranked[i - 1].position : i + 1;
  });
  rows.forEach((r) => (r.classSize = ranked.length));
  rows.sort((a, b) => a.student.lastName.localeCompare(b.student.lastName) || a.student.firstName.localeCompare(b.student.firstName));

  const finals = ranked.map((r) => r.finalScore!);
  return {
    classInfo: {
      id: cls.id,
      name: cls.name,
      resultsStatus: cls.resultsStatus,
      submittedAt: cls.submittedAt,
      publishedAt: cls.publishedAt,
      term: cls.term,
      level: cls.level,
      school: cls.school,
      instructor: cls.instructor,
    },
    groups,
    uncountedAssessments,
    assessmentCount: cls.assessments.length,
    classAverage: finals.length ? round1(finals.reduce((a, b) => a + b, 0) / finals.length) : null,
    rows,
    savedResults: cls.results,
  };
}

export type ClassResults = Awaited<ReturnType<typeof computeClassResults>>;
export type ResultRow = ClassResults["rows"][number];

/** Freeze current results into TermResult rows (called on publish). */
export async function snapshotResults(classId: string) {
  const r = await computeClassResults(classId);
  const now = new Date();
  await prisma.$transaction([
    ...(await resultWrites(classId, r.rows.map((row) => ({
        studentId: row.student.id,
        finalScore: row.finalScore,
        grade: row.grade,
        gradeRemark: row.gradeRemark,
        position: row.position,
        classSize: row.classSize,
        attendanceRate: row.attendanceRate,
        breakdown: { categories: row.categories, assessments: row.assessments, missing: row.missing, incomplete: row.incomplete } as Prisma.InputJsonValue,
        publishedAt: now,
    })))),
    prisma.class.update({ where: { id: classId }, data: { resultsStatus: "PUBLISHED", publishedAt: now } }),
  ]);
}

/** Results as staff/report cards should see them: the frozen snapshot once published, otherwise live. */
export async function classResultsView(classId: string, rules?: Awaited<ReturnType<typeof gradingRules>>) {
  const r = await computeClassResults(classId, rules ? Promise.resolve(rules) : undefined);
  if (r.classInfo.resultsStatus !== "PUBLISHED") return { ...r, savedResults: undefined, frozen: false };
  const rows = r.rows.map((row) => {
    const s = r.savedResults.find((x) => x.studentId === row.student.id);
    if (!s?.publishedAt) return row;
    const b = (s.breakdown ?? {}) as { categories?: ResultRow["categories"]; assessments?: ResultRow["assessments"]; missing?: number; incomplete?: boolean };
    return {
      ...row,
      categories: b.categories ?? row.categories,
      assessments: b.assessments ?? row.assessments,
      missing: b.missing ?? row.missing,
      incomplete: b.incomplete ?? false,
      finalScore: s.finalScore,
      grade: s.grade,
      gradeRemark: s.gradeRemark,
      position: s.position,
      classSize: s.classSize ?? row.classSize,
      attendanceRate: s.attendanceRate,
    };
  });
  // Column headings and class average must match the frozen numbers, not today's settings.
  const groups = rows[0] ? rows[0].categories.map(({ id, name, weight }) => ({ id, name, weight })) : r.groups;
  const finals = rows.map((x) => x.finalScore).filter((x): x is number => x !== null);
  const classAverage = finals.length ? Math.round((finals.reduce((a, b) => a + b, 0) / finals.length) * 10) / 10 : null;
  return { ...r, groups, classAverage, rows, savedResults: undefined, frozen: true };
}
