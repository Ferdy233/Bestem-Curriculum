import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertClassAccess, assertClassEditable, h, HttpError, isAdmin, lockReason, parse, prisma, requireAdmin, zId } from "../lib.js";
import { classResultsView, computeClassResults, snapshotResults } from "../results.js";

export const resultsRouter = Router();

resultsRouter.get(
  "/classes/:id/results",
  h(async (req, res) => {
    const cls = await assertClassAccess(req, req.params.id);
    const view = await classResultsView(req.params.id);
    res.json({ ...view, lockReason: lockReason(cls, isAdmin(req)) });
  }),
);

resultsRouter.put(
  "/classes/:id/results/remarks",
  h(async (req, res) => {
    await assertClassEditable(req, req.params.id);
    const { remarks } = parse(
      z.object({
        remarks: z.array(
          z.object({ studentId: zId, instructorRemark: z.string().max(1000).optional(), adminRemark: z.string().max(1000).optional() }),
        ),
      }),
      req.body,
    );
    const enrolled = new Set(
      (await prisma.enrollment.findMany({ where: { classId: req.params.id }, select: { studentId: true } })).map((e) => e.studentId),
    );
    if (remarks.some((r) => !enrolled.has(r.studentId))) throw new HttpError(400, "A student in the list isn't enrolled in this class");
    const admin = isAdmin(req);
    await prisma.$transaction(
      remarks.map((r) => {
        const data = {
          ...(r.instructorRemark !== undefined ? { instructorRemark: r.instructorRemark } : {}),
          // Only admins write the head-of-centre remark.
          ...(admin && r.adminRemark !== undefined ? { adminRemark: r.adminRemark } : {}),
        };
        return prisma.termResult.upsert({
          where: { classId_studentId: { classId: req.params.id, studentId: r.studentId } },
          create: { classId: req.params.id, studentId: r.studentId, ...data },
          update: data,
        });
      }),
    );
    res.json({ ok: true });
  }),
);

/** Refuse to submit/publish with ungraded assessments unless the user has confirmed it. */
function checkMissing(r: Awaited<ReturnType<typeof computeClassResults>>, body: unknown) {
  const allow = (body as { allowMissing?: boolean } | undefined)?.allowMissing === true;
  const missing = r.rows.filter((x) => x.missing > 0);
  if (missing.length && !allow) {
    throw new HttpError(
      409,
      `${missing.length} student(s) have ungraded assessments: ${missing.map((x) => `${x.student.firstName} ${x.student.lastName}`).join(", ")}. ` +
        "Their results would be worked out without those assessments.",
      "MISSING_GRADES",
    );
  }
}

resultsRouter.post(
  "/classes/:id/results/submit",
  h(async (req, res) => {
    const cls = await assertClassEditable(req, req.params.id);
    if (cls.role === "assistant") throw new HttpError(403, "Only the lead instructor or an admin can submit this class's results");
    if (cls.resultsStatus !== "DRAFT") throw new HttpError(409, "Results have already been submitted");
    const r = await computeClassResults(req.params.id);
    if (r.assessmentCount === 0) throw new HttpError(400, "Add at least one assessment with grades before submitting results");
    checkMissing(r, req.body);
    await prisma.class.update({ where: { id: req.params.id }, data: { resultsStatus: "SUBMITTED", submittedAt: new Date() } });
    res.json({ ok: true });
  }),
);

resultsRouter.post(
  "/classes/:id/results/publish",
  requireAdmin,
  h(async (req, res) => {
    const cls = await assertClassAccess(req, req.params.id);
    if (cls.term?.status === "CLOSED") throw new HttpError(423, "This term is closed. Reopen it to publish results.");
    if (cls.resultsStatus === "PUBLISHED") throw new HttpError(409, "Results are already published");
    const r = await computeClassResults(req.params.id);
    if (r.assessmentCount === 0) throw new HttpError(400, "This class has no assessments yet");
    checkMissing(r, req.body);
    await snapshotResults(req.params.id);
    res.json({ ok: true });
  }),
);

resultsRouter.post(
  "/classes/:id/results/return",
  requireAdmin,
  h(async (req, res) => {
    const cls = await assertClassAccess(req, req.params.id);
    if (cls.term?.status === "CLOSED") throw new HttpError(423, "This term is closed. Reopen it first.");
    if (cls.resultsStatus === "DRAFT") throw new HttpError(409, "Results are already in draft");
    await prisma.$transaction([
      prisma.termResult.updateMany({
        where: { classId: req.params.id },
        data: {
          finalScore: null,
          grade: null,
          gradeRemark: null,
          position: null,
          classSize: null,
          attendanceRate: null,
          breakdown: null,
          publishedAt: null,
        },
      }),
      prisma.class.update({ where: { id: req.params.id }, data: { resultsStatus: "DRAFT", submittedAt: null, publishedAt: null } }),
    ]);
    res.json({ ok: true });
  }),
);

/** Admin overview of every class's results in a term. */
resultsRouter.get(
  "/terms/:id/results",
  requireAdmin,
  h(async (req, res) => {
    const classes = await prisma.class.findMany({
      where: { termId: req.params.id },
      orderBy: { name: "asc" },
      select: { id: true },
    });
    const views = await Promise.all(classes.map((c) => classResultsView(c.id)));
    res.json(
      views.map((v) => ({
        ...v.classInfo,
        students: v.rows.length,
        assessments: v.assessmentCount,
        classAverage: v.classAverage,
        missingGrades: v.rows.reduce((s, r) => s + r.missing, 0),
        remarksWritten: v.rows.filter((r) => r.instructorRemark.trim()).length,
      })),
    );
  }),
);
