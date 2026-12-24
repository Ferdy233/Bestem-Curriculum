import { Check, Mail, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LOCALE, api, type EmailLog, type Settings } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Textarea } from "../components/ui";

export default function SettingsPage() {
  const { data, isLoading, error } = useApi<Settings>(["settings"], "/settings");
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorBox error={error} />;
  return (
    <>
      <PageHeader title="Grading & settings" subtitle="How results are calculated, what report cards show, and when instructors get reminders." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CategoriesCard data={data} />
        <BandsCard data={data} />
        <ReportCard data={data} />
        <RemindersCard data={data} />
        <ClockInCard data={data} />
        <EmailLogCard />
      </div>
    </>
  );
}

function Saved({ show }: { show: boolean }) {
  return show ? (
    <span className="flex items-center gap-1 text-sm text-emerald-600">
      <Check className="h-4 w-4" /> Saved
    </span>
  ) : null;
}

function CategoriesCard({ data }: { data: Settings }) {
  const [rows, setRows] = useState(data.categories.map((c) => ({ id: c.id as string | undefined, name: c.name, weight: String(c.weight), used: c._count?.assessments ?? 0 })));
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [rows]);
  const total = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const save = useMut(
    () => api("/settings/categories", { method: "PUT", body: { categories: rows.map((r) => ({ id: r.id, name: r.name, weight: Number(r.weight) })) } }),
    [["settings"], ["results"]],
    () => setTimeout(() => setSaved(true)),
  );
  const update = (i: number, k: "name" | "weight", v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Assessment categories & weights</h2>
      <p className="mb-4 text-sm text-slate-500">
        Each assessment belongs to a category. A student's final score is the weighted average of their category scores. Weights must add up to 100%.
      </p>
      <ErrorBox error={save.error} />
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="flex items-center gap-2">
            <Input value={r.name} onChange={(e) => update(i, "name", e.target.value)} aria-label="Category name" />
            <div className="flex items-center gap-1">
              <Input className="w-20" inputMode="decimal" value={r.weight} onChange={(e) => update(i, "weight", e.target.value)} aria-label="Weight" />
              <span className="text-sm text-slate-500">%</span>
            </div>
            <button
              className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
              title={r.used ? `Used by ${r.used} assessment(s). Removing it leaves them uncategorised.` : "Remove"}
              disabled={rows.length === 1}
              onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, { id: undefined, name: "", weight: "0", used: 0 }])}>
          <Plus className="h-3.5 w-3.5" /> Add category
        </Button>
        <span className={`text-sm font-medium ${Math.abs(total - 100) < 0.01 ? "text-emerald-600" : "text-red-600"}`}>Total {total}%</span>
      </div>
      <div className="mt-4 flex items-center justify-end gap-3">
        <Saved show={saved} />
        <Button loading={save.isPending} disabled={Math.abs(total - 100) > 0.01 || rows.some((r) => !r.name.trim())} onClick={() => save.mutate()}>
          Save categories
        </Button>
      </div>
      <p className="mt-3 text-xs text-slate-500">Changing weights updates draft results straight away. Published results keep the weights they were published with.</p>
    </Card>
  );
}

function BandsCard({ data }: { data: Settings }) {
  const [rows, setRows] = useState(data.bands.map((b) => ({ grade: b.grade, minScore: String(b.minScore), remark: b.remark })));
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [rows]);
  const save = useMut(
    () =>
      api("/settings/grade-bands", {
        method: "PUT",
        body: { bands: rows.map((r) => ({ grade: r.grade, minScore: Number(r.minScore), remark: r.remark })) },
      }),
    [["settings"], ["results"]],
    () => setTimeout(() => setSaved(true)),
  );
  const update = (i: number, k: "grade" | "minScore" | "remark", v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const sorted = [...rows].map((r, i) => ({ ...r, i })).sort((a, b) => Number(b.minScore) - Number(a.minScore));

  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Grading scale</h2>
      <p className="mb-4 text-sm text-slate-500">A final score at or above “From” earns that grade. One grade must start at 0%.</p>
      <ErrorBox error={save.error} />
      <div className="grid grid-cols-[4rem_5.5rem_1fr_2rem] items-center gap-2 text-xs font-medium text-slate-500">
        <span>Grade</span>
        <span>From (%)</span>
        <span>Remark</span>
        <span />
      </div>
      <div className="mt-1 space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[4rem_5.5rem_1fr_2rem] items-center gap-2">
            <Input value={r.grade} onChange={(e) => update(i, "grade", e.target.value)} aria-label="Grade" />
            <Input inputMode="decimal" value={r.minScore} onChange={(e) => update(i, "minScore", e.target.value)} aria-label="Minimum score" />
            <Input value={r.remark} onChange={(e) => update(i, "remark", e.target.value)} aria-label="Remark" />
            <button className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} title="Remove">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Preview:{" "}
        {sorted.map((r, k) => `${r.grade || "?"} ${r.minScore}${k === 0 ? "–100" : `–${Number(sorted[k - 1].minScore) - 0.1}`}`).join(" · ")}
      </p>
      <div className="mt-3 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, { grade: "", minScore: "", remark: "" }])}>
          <Plus className="h-3.5 w-3.5" /> Add grade
        </Button>
        <div className="flex items-center gap-3">
          <Saved show={saved} />
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save scale
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ClockInCard({ data }: { data: Settings }) {
  const { workStart, lateInviteMinutes, lateInviteCount, missedWarnCount } = data.settings;
  const [f, setF] = useState({ workStart, lateInviteMinutes: String(lateInviteMinutes), lateInviteCount: String(lateInviteCount), missedWarnCount: String(missedWarnCount) });
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [f]);
  const save = useMut(() => api("/settings", { method: "PATCH", body: f }), [["settings"]], () => setTimeout(() => setSaved(true)));
  const number = (k: "lateInviteMinutes" | "lateInviteCount" | "missedWarnCount", label: string, hint: string) => (
    <Field label={label} hint={hint}>
      <Input type="number" min={1} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <Card className="p-5 lg:col-span-2">
      <h2 className="font-semibold text-slate-900">Clock-in and attendance warnings</h2>
      <p className="mb-4 text-sm text-slate-500">Every late day brings a warning. Weekend clock-ins are recorded but never late. Counts start again each month.</p>
      <ErrorBox error={save.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Late from" hint="At 08:00, clocking in at 07:59 is on time and 08:00 is late.">
          <Input type="time" value={f.workStart} onChange={(e) => setF({ ...f, workStart: e.target.value })} />
        </Field>
        {number("lateInviteMinutes", "Head office invitation after (minutes late)", "Being this late once brings an invitation.")}
        {number("lateInviteCount", "Head office invitation after (late days)", "Reaching this many late days in a month brings an invitation.")}
        {number("missedWarnCount", "Warning after (missed sessions)", "Fewer than this in a month brings a reminder only.")}
      </div>
      <div className="mt-4 flex items-center justify-end gap-3">
        <Saved show={saved} />
        <Button loading={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
      </div>
    </Card>
  );
}

function ReportCard({ data }: { data: Settings }) {
  const { schoolName, schoolAddress, showPositions, reportFootnote } = data.settings;
  const [f, setF] = useState({ schoolName, schoolAddress, showPositions, reportFootnote });
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [f]);
  const save = useMut(() => api("/settings", { method: "PATCH", body: f }), [["settings"]], () => setTimeout(() => setSaved(true)));
  return (
    <Card className="p-5 lg:col-span-2">
      <h2 className="mb-4 font-semibold text-slate-900">Report cards</h2>
      <ErrorBox error={save.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name on report cards">
          <Input value={f.schoolName} onChange={(e) => setF({ ...f, schoolName: e.target.value })} />
        </Field>
        <Field label="Address">
          <Input value={f.schoolAddress} onChange={(e) => setF({ ...f, schoolAddress: e.target.value })} />
        </Field>
        <Field label="Footnote" hint="Printed at the bottom of every report card, e.g. next term's start date." className="sm:col-span-2">
          <Textarea value={f.reportFootnote} onChange={(e) => setF({ ...f, reportFootnote: e.target.value })} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5" checked={f.showPositions} onChange={(e) => setF({ ...f, showPositions: e.target.checked })} />
          <span>
            <span className="font-medium text-slate-800">Show class position on report cards</span>
            <span className="block text-slate-500">Staff always see positions in the app; this only controls the printed report.</span>
          </span>
        </label>
      </div>
      <div className="mt-4 flex items-center justify-end gap-3">
        <Saved show={saved} />
        <Button loading={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
      </div>
    </Card>
  );
}

function RemindersCard({ data }: { data: Settings }) {
  const { remindersEnabled, dailyDigestTime, reminderMinutesBefore, reportReminders } = data.settings;
  const [f, setF] = useState({ remindersEnabled, dailyDigestTime, reminderMinutesBefore: String(reminderMinutesBefore), reportReminders });
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [f]);
  const save = useMut(
    () => api("/settings", { method: "PATCH", body: { ...f, reminderMinutesBefore: Number(f.reminderMinutesBefore) } }),
    [["settings"]],
    () => setTimeout(() => setSaved(true)),
  );
  const test = useMut(() => api<{ result: string }>("/settings/test-email", { body: {} }), [["email-log"]]);
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Instructor reminders</h2>
      <p className="mb-3 text-sm text-slate-500">
        Times are in {data.mail.timezone}. Instructors can turn reminders off for themselves under My account.
      </p>
      {!data.mail.configured && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Email isn't set up on the server yet, so reminders are only recorded in the log below. Set <code>SMTP_HOST</code>, <code>SMTP_USER</code>,{" "}
          <code>SMTP_PASS</code> and <code>MAIL_FROM</code> in the server's <code>.env</code> to start sending.
        </div>
      )}
      <ErrorBox error={save.error ?? test.error} />
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.remindersEnabled} onChange={(e) => setF({ ...f, remindersEnabled: e.target.checked })} />
          Send reminders by email and phone alert
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Morning summary at" hint="Today's sessions, plus reports due.">
            <Input type="time" disabled={!f.remindersEnabled} value={f.dailyDigestTime} onChange={(e) => setF({ ...f, dailyDigestTime: e.target.value })} />
          </Field>
          <Field label="Email before a session" hint="Minutes before it starts; 0 turns it off. Phone reminders are set by each person under My account.">
            <Input
              type="number"
              min={0}
              max={1440}
              disabled={!f.remindersEnabled}
              value={f.reminderMinutesBefore}
              onChange={(e) => setF({ ...f, reminderMinutesBefore: e.target.value })}
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" disabled={!f.remindersEnabled} checked={f.reportReminders} onChange={(e) => setF({ ...f, reportReminders: e.target.checked })} />
          Include overdue session reports in the morning summary
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
          <Button variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>
            <Mail className="h-4 w-4" /> Send me a test email
          </Button>
          <Saved show={saved} />
          {test.data && (
            <span className="text-sm text-slate-600">
              {test.data.result === "SENT" ? "Test email sent." : test.data.result === "LOGGED" ? "Logged only: email isn't configured." : `Result: ${test.data.result}`}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

const logTone = { SENT: "green", FAILED: "red", LOGGED: "slate", SKIPPED: "slate" } as const;

function EmailLogCard() {
  const { data, isLoading, error } = useApi<EmailLog[]>(["email-log"], "/email-log");
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-semibold text-slate-900">Recent emails</h2>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <p className="text-sm text-slate-500">No emails yet.</p>
      ) : (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-sm">
          {data!.map((m) => (
            <li key={m.id} className="py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-slate-800">{m.subject}</span>
                <Badge tone={logTone[m.status]}>{m.status === "LOGGED" ? "not sent" : m.status.toLowerCase()}</Badge>
              </div>
              <div className="text-xs text-slate-500">
                {m.to} · {new Date(m.createdAt).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {m.error && <span className="text-red-600"> · {m.error}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
