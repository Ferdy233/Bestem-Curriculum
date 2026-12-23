import { api } from "./api";

export const alertsSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** iPhones only allow alerts once the site is on the Home Screen. */
export const needsHomeScreen = !alertsSupported && /iPhone|iPad/.test(navigator.userAgent);

const current = async () => (alertsSupported ? ((await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null) : null);

/** Whether this browser is set to receive alerts. Tells the server again, in case someone else used it since. */
export async function alertsOn() {
  const sub = Notification.permission === "granted" ? await current() : null;
  if (sub) await api("/alerts", { body: sub.toJSON() });
  return !!sub;
}

export async function turnAlertsOn(key: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Alerts are blocked for this site. Allow notifications in your browser's settings, then try again.");
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe(); // an old one may belong to other keys
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api("/alerts", { body: sub.toJSON() });
}

export async function turnAlertsOff() {
  const sub = await current();
  if (!sub) return;
  await api("/alerts/off", { body: { endpoint: sub.endpoint } });
  await sub.unsubscribe();
}
