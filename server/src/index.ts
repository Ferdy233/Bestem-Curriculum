import app from "./app.js";
import { startReminderScheduler } from "./reminders.js";

// Long-running server (local dev, or a VPS). On Vercel, api/index.js serves the app instead
// and reminders run from the cron endpoint in app.ts.
const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`BeSTEM Management System API on http://localhost:${port}`);
  startReminderScheduler();
});
