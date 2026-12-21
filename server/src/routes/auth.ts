import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { authenticate, h, HttpError, parse, prisma, signToken } from "../lib.js";

export const authRouter = Router();

// Simple in-memory throttle on failed logins per email+IP.
const failures = new Map<string, { count: number; until: number }>();

authRouter.post(
  "/login",
  h(async (req, res) => {
    const { email, password } = parse(z.object({ email: z.string().email(), password: z.string().min(1) }), req.body);
    const key = `${email.toLowerCase()}|${req.ip}`;
    const f = failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) throw new HttpError(429, "Too many attempts, try again in a few minutes");

    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    const ok = user && user.active && (await bcrypt.compare(password, user.passwordHash));
    if (!ok) {
      const count = (f && f.until > Date.now() ? f.count : 0) + 1;
      failures.set(key, { count, until: Date.now() + 10 * 60_000 });
      throw new HttpError(401, "Wrong email or password");
    }
    failures.delete(key);
    const authUser = { id: user.id, role: user.role, name: user.name, email: user.email };
    res.json({ token: signToken(authUser), user: authUser });
  }),
);

authRouter.get(
  "/me",
  authenticate,
  h(async (req, res) => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    res.json({ user: { ...req.user, phone: u.phone, emailReminders: u.emailReminders } });
  }),
);

/** Staff update their own phone number and reminder preference. */
authRouter.patch(
  "/profile",
  authenticate,
  h(async (req, res) => {
    const d = parse(z.object({ phone: z.string().max(40).optional(), emailReminders: z.boolean().optional() }), req.body);
    const u = await prisma.user.update({ where: { id: req.user!.id }, data: d });
    res.json({ phone: u.phone, emailReminders: u.emailReminders });
  }),
);

authRouter.post(
  "/change-password",
  authenticate,
  h(async (req, res) => {
    const { currentPassword, newPassword } = parse(
      z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8, "must be at least 8 characters") }),
      req.body,
    );
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new HttpError(400, "Current password is wrong");
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(newPassword, 10) } });
    res.json({ ok: true });
  }),
);
