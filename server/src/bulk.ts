import type { AttendanceStatus, Prisma } from "@prisma/client";
import { prisma } from "./lib.js";

/**
 * Saving a register or a mark sheet used to write every student one at a time, which took seconds per class.
 * These work out what actually changed, insert new rows in one go, and touch only the rows that differ.
 * Pass the result to prisma.$transaction so a save is still all or nothing.
 */
type Writes = Prisma.PrismaPromise<unknown>[];

/** Last entry wins if a student is listed twice. */
const byStudent = <T extends { studentId: string }>(rows: T[]) => [...new Map(rows.map((r) => [r.studentId, r])).values()];

export async function attendanceWrites(sessionId: string, input: { studentId: string; status: AttendanceStatus | null }[]): Promise<Writes> {
  const rows = byStudent(input);
  if (!rows.length) return [];
  const old = new Map((await prisma.attendance.findMany({ where: { sessionId, studentId: { in: rows.map((r) => r.studentId) } } })).map((a) => [a.studentId, a]));
  const writes: Writes = [];
  const cleared = rows.filter((r) => r.status === null && old.has(r.studentId)).map((r) => r.studentId);
  if (cleared.length) writes.push(prisma.attendance.deleteMany({ where: { sessionId, studentId: { in: cleared } } }));
  const fresh = rows.filter((r) => r.status !== null && !old.has(r.studentId));
  if (fresh.length) writes.push(prisma.attendance.createMany({ data: fresh.map((r) => ({ sessionId, studentId: r.studentId, status: r.status! })) }));
  for (const status of ["PRESENT", "LATE", "ABSENT", "EXCUSED"] as const) {
    const ids = rows.filter((r) => r.status === status && old.has(r.studentId) && old.get(r.studentId)!.status !== status).map((r) => r.studentId);
    if (ids.length) writes.push(prisma.attendance.updateMany({ where: { sessionId, studentId: { in: ids } }, data: { status } }));
  }
  return writes;
}

export async function gradeWrites(assessmentId: string, input: { studentId: string; score: number | null; comment: string }[]): Promise<Writes> {
  const rows = byStudent(input);
  const old = new Map((await prisma.grade.findMany({ where: { assessmentId, studentId: { in: rows.map((r) => r.studentId) } } })).map((g) => [g.studentId, g]));
  const writes: Writes = [];
  const cleared = rows.filter((r) => r.score === null && old.has(r.studentId)).map((r) => r.studentId);
  if (cleared.length) writes.push(prisma.grade.deleteMany({ where: { assessmentId, studentId: { in: cleared } } }));
  const fresh = rows.filter((r) => r.score !== null && !old.has(r.studentId));
  if (fresh.length) writes.push(prisma.grade.createMany({ data: fresh.map((r) => ({ assessmentId, studentId: r.studentId, score: r.score!, comment: r.comment })) }));
  for (const r of rows) {
    const o = old.get(r.studentId);
    if (r.score !== null && o && (o.score !== r.score || o.comment !== r.comment)) {
      writes.push(prisma.grade.update({ where: { id: o.id }, data: { score: r.score, comment: r.comment } }));
    }
  }
  return writes;
}

/** Remarks and frozen results share one row per student, so only the given fields are changed. */
export async function resultWrites(classId: string, input: (Omit<Prisma.TermResultCreateManyInput, "classId" | "id"> & { studentId: string })[]): Promise<Writes> {
  const rows = byStudent(input);
  const old = new Map((await prisma.termResult.findMany({ where: { classId, studentId: { in: rows.map((r) => r.studentId) } } })).map((t) => [t.studentId, t]));
  const writes: Writes = [];
  const fresh = rows.filter((r) => !old.has(r.studentId));
  if (fresh.length) writes.push(prisma.termResult.createMany({ data: fresh.map((r) => ({ ...r, classId })) }));
  for (const { studentId, ...data } of rows) {
    const o = old.get(studentId) as Record<string, unknown> | undefined;
    if (o && Object.entries(data).some(([k, v]) => o[k] !== v)) writes.push(prisma.termResult.update({ where: { id: o.id as string }, data }));
  }
  return writes;
}
