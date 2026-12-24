import { createHash } from "node:crypto";
import { type Prisma, PrismaClient, Role } from "@prisma/client";
import type { NextFunction, Request, Response, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { z, ZodError, type ZodTypeAny } from "zod";

export const prisma = new PrismaClient();
// Connect while the server starts, not on the first request. A failure shows up on that request instead.
prisma.$connect().catch(() => {});

const JWT_SECRET = process.env.JWT_SECRET ?? "";

/**
 * Settings the API can't run without. Checked per request (see app.ts) rather than at start-up,
 * so a missing variable gives a clear error message instead of a crashed function.
 */
export function configProblems() {
  const missing: string[] = [];
  if (!JWT_SECRET || JWT_SECRET.length < 16) missing.push("JWT_SECRET (at least 16 characters)");
  if (!process.env.DATABASE_URL) missing.push("DATABASE_URL");
  return missing;
}
if (configProblems().length) console.error(`Missing settings: ${configProblems().join(", ")}. Set them in server/.env or the hosting environment.`);

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export type AuthUser = { id: string; role: Role; name: string; email: string };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Wraps async route handlers so thrown errors reach the error middleware. */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) =>
    fn(req, res).catch(next);

export const parse = <T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> => schema.parse(data);

/** Changes whenever the password does, so every token issued before a password change stops working. */
const passwordStamp = (passwordHash: string) => createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);

export function signToken(user: { id: string; passwordHash: string }) {
  return jwt.sign({ sub: user.id, pw: passwordStamp(user.passwordHash) }, JWT_SECRET, { expiresIn: "12h" });
}

async function loadUser(req: Request) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new HttpError(401, "Not signed in");
  let claims: { sub: string; pw?: string };
  try {
    claims = jwt.verify(token, JWT_SECRET) as typeof claims;
  } catch {
    throw new HttpError(401, "Session expired, please sign in again");
  }
  const user = await prisma.user.findUnique({ where: { id: claims.sub } });
  if (!user || !user.active) throw new HttpError(401, "Account not active");
  if (claims.pw !== passwordStamp(user.passwordHash)) throw new HttpError(401, "Please sign in again");
  req.user = { id: user.id, role: user.role, name: user.name, email: user.email };
}

export const authenticate: RequestHandler = (req, _res, next) => {
  loadUser(req).then(() => next(), next);
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== "ADMIN") return next(new HttpError(403, "Admins only"));
  next();
};

export const isAdmin = (req: Request) => req.user?.role === "ADMIN";

/** Classes a user works in: as lead instructor or as an assistant. Use inside a Class `where`. */
export const classesOf = (userId: string) => ({ OR: [{ instructorId: userId }, { assistants: { some: { id: userId } } }] });

/** Students this user may add to a class: everyone for admins; for instructors, their own and those of their schools. */
export async function enrollableBy(req: Request): Promise<Prisma.StudentWhereInput> {
  if (isAdmin(req)) return {};
  const mine = await prisma.class.findMany({ where: classesOf(req.user!.id), select: { school: { select: { name: true } } } });
  const schools = [...new Set(mine.flatMap((c) => (c.school ? [c.school.name] : [])))];
  return {
    OR: [
      { school: "", enrollments: { none: {} } }, // just registered, not placed anywhere yet
      { enrollments: { some: { class: classesOf(req.user!.id) } } },
      ...schools.map((name) => ({ school: { equals: name, mode: "insensitive" as const } })),
    ],
  };
}

/** Instructors see events open to everyone and those they're picked for. Use inside an Event `where`. */
export const eventsVisibleTo = (req: Request) => (isAdmin(req) ? {} : { OR: [{ forEveryone: true }, { instructors: { some: { id: req.user!.id } } }] });

/** Penalties that count right now. No end date means until an admin lifts it. */
export const activeSanctions = (userId: string) =>
  prisma.sanction.findMany({
    where: { userId, lifted: false, OR: [{ until: null }, { until: { gt: new Date() } }] },
    orderBy: { createdAt: "desc" },
  });

/** Refuses posting, commenting, chat and picture uploads while an admin has paused this person. */
export async function assertCanPost(req: Request) {
  const pause = (await activeSanctions(req.user!.id)).find((s) => s.kind === "PAUSE");
  if (pause) throw new HttpError(403, `You can't post or chat ${pause.until ? `until ${pause.until.toISOString().slice(0, 10)}` : "for now"}. Reason: ${pause.reason} You can appeal on the News feed page.`);
}

/** Throws unless the user is an admin, the class's lead instructor or one of its assistants. */
export async function assertClassAccess(req: Request, classId: string) {
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      instructorId: true,
      resultsStatus: true,
      term: { select: { status: true } },
      assistants: { where: { id: req.user!.id }, select: { id: true } },
    },
  });
  if (!cls) throw new HttpError(404, "Class not found");
  const role = isAdmin(req) ? "admin" : cls.instructorId === req.user!.id ? "lead" : cls.assistants.length ? "assistant" : null;
  if (!role) throw new HttpError(403, "Not your class");
  return { ...cls, role };
}

/** For changes to the class itself (details, deleting it): admins and the lead instructor only. */
export async function assertClassLead(req: Request, classId: string) {
  const cls = await assertClassAccess(req, classId);
  if (cls.role === "assistant") throw new HttpError(403, "Only the lead instructor or an admin can change this class's details");
  return cls;
}

/**
 * Why a class's records (sessions, attendance, assessments, grades, remarks) can't be changed, or null.
 * Closed term: nobody. Published results: nobody until an admin returns them to draft.
 * Submitted for approval: only admins.
 */
export function lockReason(
  cls: { resultsStatus: string; term: { status: string } | null },
  admin: boolean,
): string | null {
  if (cls.term?.status === "CLOSED") return "This term is closed. An admin must reopen it before records can change.";
  if (cls.resultsStatus === "PUBLISHED") return "Results for this class are published. An admin must return them to draft first.";
  if (cls.resultsStatus === "SUBMITTED" && !admin) return "Results were submitted for approval. Ask an admin to return them if changes are needed.";
  return null;
}

/** Access check plus lock check, for anything that changes a class's records. */
export async function assertClassEditable(req: Request, classId: string) {
  const cls = await assertClassAccess(req, classId);
  const reason = lockReason(cls, isAdmin(req));
  if (reason) throw new HttpError(423, reason);
  return cls;
}

export const errorHandler = (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ") });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  const code = (err as { code?: string })?.code;
  if (code === "P2002") return res.status(409).json({ error: "That record already exists" });
  if (code === "P2025") return res.status(404).json({ error: "Not found" });
  // P2003 (SQL foreign key) / P2014 (relation check done by Prisma on MongoDB)
  if (code === "P2003" || code === "P2014") return res.status(409).json({ error: "This record is still in use by other records" });
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
};

// Common field schemas
export const zDate = z.coerce.date();
export const zOptDate = z.union([z.coerce.date(), z.literal("").transform(() => null), z.null()]).optional();
export const zId = z.string().min(1).max(64);
/** Every free-text field has a limit, so one bad paste can't break pages, exports or report cards. */
export const zName = z.string().trim().min(1).max(120);
export const zShort = z.string().trim().max(200);
export const zLong = z.string().max(5000);
export const zEmail = z.string().trim().email().max(200);
