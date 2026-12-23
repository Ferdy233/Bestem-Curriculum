import type { Term } from "@prisma/client";
import { HttpError, prisma } from "./lib.js";

/** The school year goes round these three. Keep in step with TERM_NAMES in web/src/lib/api.ts. */
const NAMES = ["First Term", "Second Term", "Third Term"];
const DAY = 864e5;
const shiftYear = (year: string, by: number) => year.replace(/\d{4}/g, (y) => String(+y + by));

/**
 * What a class is called a year later: "Class 1" becomes "Class 2", "Class 6" becomes "Form 1".
 * null when the name has no class number (clubs, Saturday groups): those carry on unchanged.
 */
export function promotedName(name: string): string | null {
  const found = [...name.matchAll(/\b(KG|Basic|Class|Primary|Form|JHS|Grade)(\s*)(\d+)\b/gi)].at(-1);
  if (!found) return null;
  const [all, word, gap, digits] = found, n = +digits;
  const next = /^kg$/i.test(word) && n >= 2 ? "Class 1" : /^class$/i.test(word) && n === 6 ? "Form 1" : /^primary$/i.test(word) && n === 6 ? "JHS 1" : `${word}${gap}${n + 1}`;
  return name.slice(0, found.index) + next + name.slice(found.index! + all.length);
}

async function findOrCreate(name: string, academicYear: string, after: Date): Promise<Term> {
  const found = await prisma.term.findFirst({ where: { name, academicYear } });
  if (found) return found;
  // Same dates as last year's term of this name, or the next 13 weeks. An admin can change them.
  const last = await prisma.term.findFirst({ where: { name, academicYear: shiftYear(academicYear, -1) } });
  const later = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate()));
  const dates = last && later(last.startDate) > after
    ? { startDate: later(last.startDate), endDate: later(last.endDate) }
    : { startDate: new Date(+after + 14 * DAY), endDate: new Date(+after + 105 * DAY) };
  return prisma.term.create({ data: { name, academicYear, ...dates } });
}

/**
 * Starts the term after the one that just ended and copies its classes and active students across.
 * After Third Term a new school year begins and numbered classes move up one.
 * Safe to run again if it stops halfway: classes and pupils already there are left alone, and the term becomes current last.
 */
export async function startNextTerm() {
  const ended = await prisma.term.findFirst({ where: { isCurrent: true } });
  if (!ended) throw new HttpError(409, "There is no current term yet. Add one first.");
  if (ended.status === "OPEN") throw new HttpError(409, `End ${ended.name} first.`);
  const i = NAMES.indexOf(ended.name);
  if (i < 0) throw new HttpError(409, `Rename “${ended.name}” to First Term, Second Term or Third Term first.`);
  const newYear = i === 2;
  const term = await findOrCreate(NAMES[(i + 1) % 3], shiftYear(ended.academicYear, newYear ? 1 : 0), ended.endDate);
  if (term.status === "CLOSED") throw new HttpError(409, `${term.name} ${term.academicYear} has already ended. Reopen it first.`);

  const classes = await prisma.class.findMany({
    where: { termId: ended.id, type: { in: ["REGULAR", "SATURDAY"] } },
    include: { level: true, enrollments: { where: { status: "ACTIVE", student: { status: "ACTIVE" } }, select: { studentId: true } } },
  });
  let moved = 0, finished = 0;
  const pupils = new Set<string>();
  for (const c of classes) {
    if (!c.enrollments.length) continue;
    let name = c.name, levelId = c.levelId;
    const up = newYear ? promotedName(c.name) : null;
    if (up) {
      name = up;
      // KG shares the first level with Class 1, so leaving KG keeps the level.
      if (!/\bKG\s*\d/i.test(c.name)) {
        const next = await prisma.level.findFirst({ where: { programId: c.level.programId, position: { gt: c.level.position } }, orderBy: { position: "asc" } });
        if (!next) {
          finished += c.enrollments.length;
          continue;
        }
        levelId = next.id;
      }
    }
    const to =
      (await prisma.class.findFirst({ where: { termId: term.id, schoolId: c.schoolId, name } })) ??
      (await prisma.class.create({
        data: {
          name, levelId, termId: term.id, schoolId: c.schoolId, type: c.type, instructorId: c.instructorId, schedule: c.schedule, location: c.location,
          startDate: term.startDate, endDate: term.endDate, assistants: { connect: c.assistantIds.map((id) => ({ id })) },
        },
      }));
    const there = new Set((await prisma.enrollment.findMany({ where: { classId: to.id }, select: { studentId: true } })).map((e) => e.studentId));
    const data = c.enrollments.filter((e) => !there.has(e.studentId)).map((e) => ({ classId: to.id, studentId: e.studentId }));
    if (data.length) await prisma.enrollment.createMany({ data });
    moved++;
    c.enrollments.forEach((e) => pupils.add(e.studentId));
  }
  await prisma.$transaction([
    prisma.term.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } }),
    prisma.term.update({ where: { id: term.id }, data: { isCurrent: true } }),
  ]);
  return { name: term.name, academicYear: term.academicYear, classes: moved, students: pupils.size, finished, newYear };
}
