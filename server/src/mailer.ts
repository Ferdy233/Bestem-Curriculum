import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "./lib.js";

/**
 * Sends email through SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM).
 * Without SMTP_HOST, emails are written to the server console and logged as LOGGED, so
 * everything can be tried locally without a mailbox.
 */
let transporter: Transporter | null = null;

export const mailConfigured = () => !!process.env.SMTP_HOST;
export const APP_URL = (process.env.APP_URL || "http://localhost:5174").replace(/\/$/, "");

function getTransporter() {
  if (!transporter && mailConfigured()) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Wraps plain-text paragraphs in a simple branded HTML email. Lines starting with "• " become list items. */
function toHtml(text: string, link?: { url: string; label: string }, external = false) {
  const blocks = text.split(/\n{2,}/).map((block) => {
    const lines = block.split("\n");
    if (lines.every((l) => l.startsWith("• "))) {
      return `<ul style="padding-left:18px;margin:0 0 14px">${lines.map((l) => `<li style="margin-bottom:4px">${escapeHtml(l.slice(2))}</li>`).join("")}</ul>`;
    }
    return `<p style="margin:0 0 14px">${lines.map(escapeHtml).join("<br>")}</p>`;
  });
  const button = link
    ? `<p style="margin:20px 0"><a href="${escapeHtml(link.url)}" style="background:#0074dc;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(link.label)}</a></p>`
    : "";
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px;margin:auto">
<div style="border-bottom:3px solid #0074dc;padding:12px 0;margin-bottom:18px;font-weight:700;font-size:17px">BeSTEM Management System</div>
${blocks.join("\n")}${button}
<p style="color:#64748b;font-size:12px;margin-top:24px">${
    external
      ? "You received this because your school is taking part in a BeSTEM Innovation Hub event."
      : "You get these emails because you're BeSTEM staff. You can turn reminders off under “My account”."
  }</p></div>`;
}

export async function sendMail(opts: {
  to: string;
  subject: string;
  text: string;
  kind: string;
  link?: { url: string; label: string };
  /** For people outside BeSTEM (e.g. school contacts): different footer, no app link expected. */
  external?: boolean;
  replyTo?: string;
  /** Automatic emails pass a key so they're never sent twice (e.g. "digest:<user>:<date>"). */
  dedupeKey?: string;
}): Promise<"SENT" | "FAILED" | "LOGGED" | "DUPLICATE"> {
  // Claim the dedupe key first; if another run already did, stop.
  let logId: string;
  try {
    logId = (
      await prisma.emailLog.create({
        data: { to: opts.to, subject: opts.subject, kind: opts.kind, status: "LOGGED", dedupeKey: opts.dedupeKey },
      })
    ).id;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return "DUPLICATE";
    throw e;
  }

  const text = opts.link ? `${opts.text}\n\n${opts.link.label}: ${opts.link.url}` : opts.text;
  const t = getTransporter();
  if (!t) {
    console.log(`\n--- EMAIL (not sent: SMTP not configured) ---\nTo: ${opts.to}\nSubject: ${opts.subject}\n\n${text}\n---\n`);
    return "LOGGED";
  }
  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: opts.to,
      subject: opts.subject,
      text,
      replyTo: opts.replyTo,
      html: toHtml(opts.text, opts.link, opts.external),
    });
    await prisma.emailLog.update({ where: { id: logId }, data: { status: "SENT" } });
    return "SENT";
  } catch (e) {
    console.error("Email failed:", e);
    await prisma.emailLog.update({ where: { id: logId }, data: { status: "FAILED", error: String((e as Error).message ?? e).slice(0, 500) } });
    return "FAILED";
  }
}

/** Records an automatic email with nothing to send, or a phone alert, so it isn't repeated every few minutes. False if it was already recorded: the key is also the id, so this holds even without the unique index. */
export async function markSkipped(dedupeKey: string, to: string, kind: string) {
  return prisma.emailLog.create({ data: { id: dedupeKey, to, subject: "(nothing to send)", kind, status: "SKIPPED", dedupeKey } }).then(() => true, () => false);
}
