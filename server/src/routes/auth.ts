import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { activeSanctions, authenticate, h, HttpError, parse, prisma, signToken, zEmail } from "../lib.js";
import { checkFingerprint, checkOptions, phoneAnswer, setUp, setUpOptions } from "../passkeys.js";
import { ALERT_TIME, alertTimesOf } from "../reminders.js";

export const authRouter = Router();

// First line of defence: failed logins per email+IP, in memory.
const failures = new Map<string, { count: number; until: number }>();
// Second: failed logins per account, kept in the database so it holds across serverless instances.
const MAX_ACCOUNT_FAILURES = 15;
const LOCK_MS = 10 * 60_000;

/**
 * For a correct password on an inactive account. Blocked by a penalty: says why, and takes the one appeal.
 * Block has run out: switches the account back on. Switched off for any other reason: false, like a wrong password.
 */
async function blockedOrBack(userId: string, appeal?: string) {
  const block = (await activeSanctions(userId)).find((s) => s.kind === "BLOCK");
  if (block) {
    if (appeal && !block.appeal) {
      await prisma.sanction.update({ where: { id: block.id }, data: { appeal } });
      block.appeal = appeal;
    }
    const length = block.until ? `until ${block.until.toISOString().slice(0, 10)}` : "with no end date";
    const next = block.verdict ? ` Your appeal was turned down: ${block.verdict}` : block.appeal ? " Your appeal has been sent. An administrator will decide." : "";
    throw new HttpError(403, `Your account is blocked ${length}. Reason: ${block.reason}${next}`, block.appeal ? "BLOCKED" : "BLOCKED_CAN_APPEAL");
  }
  const over = await prisma.sanction.updateMany({ where: { userId, kind: "BLOCK", lifted: false }, data: { lifted: true } });
  if (over.count) await prisma.user.update({ where: { id: userId }, data: { active: true } });
  return over.count > 0;
}

authRouter.post(
  "/login",
  h(async (req, res) => {
    const { email, password, appeal } = parse(z.object({ email: zEmail, password: z.string().min(1).max(200), appeal: z.string().trim().max(5000).optional() }), req.body);
    const key = `${email.toLowerCase()}|${req.ip}`;
    const f = failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) throw new HttpError(429, "Too many attempts, try again in a few minutes");

    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    const windowOpen = user?.loginFailedAt && Date.now() - user.loginFailedAt.getTime() < LOCK_MS;
    if (user && windowOpen && (user.loginFailures ?? 0) >= MAX_ACCOUNT_FAILURES) throw new HttpError(429, "Too many attempts, try again in a few minutes");
    const known = user && (await bcrypt.compare(password, user.passwordHash));
    const ok = known && (user.active || (await blockedOrBack(user.id, appeal)));
    if (!ok) {
      const count = (f && f.until > Date.now() ? f.count : 0) + 1;
      failures.set(key, { count, until: Date.now() + LOCK_MS });
      if (user) {
        await prisma.user.update({
          where: { id: user.id },
          data: { loginFailures: windowOpen && user.loginFailures ? { increment: 1 } : 1, loginFailedAt: new Date() },
        });
      }
      throw new HttpError(401, "Wrong email or password");
    }
    failures.delete(key);
    if (user.loginFailures) await prisma.user.update({ where: { id: user.id }, data: { loginFailures: 0 } });
    const authUser = { id: user.id, role: user.role, name: user.name, email: user.email };
    res.json({ token: signToken(user), user: authUser });
  }),
);

authRouter.post(
  "/fingerprint/options",
  h(async (req, res) => {
    res.json(await checkOptions(req));
  }),
);

authRouter.post(
  "/fingerprint/login",
  h(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: await checkFingerprint(req, parse(phoneAnswer, req.body)) } });
    if (!user.active && !(await blockedOrBack(user.id))) throw new HttpError(400, "This account is switched off. Ask an administrator.");
    res.json({ token: signToken(user), user: { id: user.id, role: user.role, name: user.name, email: user.email } });
  }),
);

/** Adding or removing a fingerprint needs the password, so a colleague holding an unlocked phone can't do it. */
async function assertPassword(userId: string, body: unknown) {
  const { currentPassword } = parse(z.object({ currentPassword: z.string().min(1).max(200) }), body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new HttpError(400, "Current password is wrong");
}

authRouter.post(
  "/fingerprint/set-up-options",
  authenticate,
  h(async (req, res) => {
    await assertPassword(req.user!.id, req.body);
    res.json(await setUpOptions(req));
  }),
);

authRouter.post(
  "/fingerprint",
  authenticate,
  h(async (req, res) => {
    await setUp(req, parse(phoneAnswer, req.body));
    res.status(201).end();
  }),
);

authRouter.post(
  "/fingerprint/off",
  authenticate,
  h(async (req, res) => {
    await assertPassword(req.user!.id, req.body);
    await prisma.passkey.deleteMany({ where: { userId: req.user!.id } });
    res.status(204).end();
  }),
);

authRouter.get(
  "/me",
  authenticate,
  h(async (req, res) => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    res.json({ user: { ...req.user, phone: u.phone, emailReminders: u.emailReminders, alertTimes: alertTimesOf(u), fingerprints: await prisma.passkey.count({ where: { userId: u.id } }) } });
  }),
);

/** Staff update their own phone number and reminder preference. */
authRouter.patch(
  "/profile",
  authenticate,
  h(async (req, res) => {
    const { alertTimes, ...d } = parse(
      z.object({ phone: z.string().max(40).optional(), emailReminders: z.boolean().optional(), alertTimes: z.array(z.string().regex(ALERT_TIME, "isn't a valid reminder")).max(4, "at most 4 reminders").optional() }),
      req.body,
    );
    const u = await prisma.user.update({ where: { id: req.user!.id }, data: { ...d, alertTimes: alertTimes && [...new Set(alertTimes)].join(",") } });
    res.json({ phone: u.phone, emailReminders: u.emailReminders, alertTimes: alertTimesOf(u) });
  }),
);

authRouter.post(
  "/change-password",
  authenticate,
  h(async (req, res) => {
    const { currentPassword, newPassword } = parse(
      z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8, "must be at least 8 characters").max(200) }),
      req.body,
    );
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new HttpError(400, "Current password is wrong");
    const updated = await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(newPassword, 10) } });
    await prisma.passkey.deleteMany({ where: { userId: user.id } }); // whoever knew the old password could have added one
    // Every other device is signed out; this one carries on with a fresh token.
    res.json({ ok: true, token: signToken(updated) });
  }),
);
