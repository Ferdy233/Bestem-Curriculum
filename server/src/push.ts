import webpush from "web-push";
import { prisma } from "./lib.js";
import { APP_URL } from "./mailer.js";

/** Phone and desktop alerts. Off unless both keys are set (make them with: npx web-push generate-vapid-keys). */
export const PUSH_KEY = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? process.env.VAPID_PUBLIC_KEY : null;
if (PUSH_KEY) webpush.setVapidDetails(APP_URL.startsWith("https://") ? APP_URL : "mailto:admin@example.com", PUSH_KEY, process.env.VAPID_PRIVATE_KEY!);

/** The browsers' own alert services. Anything else is refused, so the server can't be pointed at other addresses. */
export const isPushService = (endpoint: string) => {
  const u = URL.canParse(endpoint) ? new URL(endpoint) : null;
  return u?.protocol === "https:" && !u.port && /^(fcm\.googleapis\.com|.+\.push\.services\.mozilla\.com|.+\.push\.apple\.com|.+\.notify\.windows\.com)$/.test(u.hostname);
};

/** Alerts every device of one person. Never throws: a failed alert must not fail the message itself. */
export async function alertUser(userId: string, alert: { title: string; url: string }) {
  if (!PUSH_KEY) return;
  const devices = await prisma.device.findMany({ where: { userId } }).catch(() => []);
  await Promise.all(
    devices.map((d) =>
      webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(alert), { timeout: 5000, TTL: 86400 }).catch(async (e) => {
        // The person removed the app or blocked alerts.
        if (e.statusCode === 404 || e.statusCode === 410) await prisma.device.deleteMany({ where: { id: d.id } }).catch(() => undefined);
        else console.error("Alert not sent:", e.statusCode ?? e.message);
      }),
    ),
  );
}
