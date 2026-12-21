import "dotenv/config";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { authenticate, errorHandler } from "./lib.js";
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
import { filesRouter } from "./routes/files.js";
import { startReminderScheduler } from "./reminders.js";

const app = express();
const origins = (process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

app.use(helmet());
app.use(cors({ origin: origins.length ? origins : true }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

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

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`BeSTEM curriculum API on http://localhost:${port}`);
  startReminderScheduler();
});
