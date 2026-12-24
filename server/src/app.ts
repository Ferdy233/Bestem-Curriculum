import "dotenv/config";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { authenticate, configProblems, errorHandler } from "./lib.js";
import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { curriculumRouter } from "./routes/curriculum.js";
import { studentsRouter } from "./routes/students.js";
import { classesRouter } from "./routes/classes.js";
import { progressRouter } from "./routes/progress.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { publicRouter } from "./routes/public.js";
import { termsRouter } from "./routes/terms.js";
import { settingsRouter } from "./routes/settings.js";
import { resultsRouter } from "./routes/results.js";
import { schoolsRouter } from "./routes/schools.js";
import { timetableRouter } from "./routes/timetable.js";
import { reportsRouter } from "./routes/reports.js";
import { eventsRouter } from "./routes/events.js";
import { picturesRouter } from "./routes/pictures.js";
import { communityRouter } from "./routes/community.js";
import { filesRouter } from "./routes/files.js";
import { staffAttendanceRouter } from "./routes/staffAttendance.js";
import { adminRouter } from "./routes/admin.js";
import { runReminders } from "./reminders.js";

const app = express();
const origins = (process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

// Behind one proxy (Vercel), so req.ip is the visitor, not the proxy.
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: origins.length ? origins : true }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  const missing = configProblems();
  res.status(missing.length ? 500 : 200).json({ ok: !missing.length, ...(missing.length ? { missing } : {}) });
});

// Without these, nothing else can work: say so plainly instead of failing later.
app.use("/api", (_req, res, next) => {
  const missing = configProblems();
  if (!missing.length) return next();
  res.status(500).json({ error: `The server isn't set up yet. Missing environment variables: ${missing.join(", ")}.` });
});

/**
 * Runs one pass of the automatic email reminders. On Vercel there is no long-running process,
 * so Vercel Cron (or any external cron) calls this with "Authorization: Bearer <CRON_SECRET>".
 */
app.get("/api/cron/reminders", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: "CRON_SECRET is not set" });
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Unauthorized" });
  await runReminders();
  res.json({ ok: true, ranAt: new Date().toISOString() });
});

// Unauthenticated
app.use("/api/auth", authRouter);
app.use("/api/public", publicRouter);

// Everything below needs a signed-in user
app.use("/api", authenticate);
app.use("/api", usersRouter);
app.use("/api", curriculumRouter);
app.use("/api", studentsRouter);
app.use("/api", classesRouter);
app.use("/api", progressRouter);
app.use("/api", dashboardRouter);
app.use("/api", termsRouter);
app.use("/api", settingsRouter);
app.use("/api", resultsRouter);
app.use("/api", schoolsRouter);
app.use("/api", timetableRouter);
app.use("/api", reportsRouter);
app.use("/api", eventsRouter);
app.use("/api", filesRouter);
app.use("/api", picturesRouter);
app.use("/api", communityRouter);
app.use("/api", staffAttendanceRouter);
app.use("/api", adminRouter);

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);

export default app;
