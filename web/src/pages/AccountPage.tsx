import { Check, Fingerprint, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, tokenStore, type User } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fingerprintSupported, setUpFingerprint } from "../lib/fingerprint";
import { useApi, useMut } from "../lib/hooks";
import { Alerts } from "../components/Alerts";
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select } from "../components/ui";

export default function AccountPage() {
  const { user, isAdmin } = useAuth();
  const me = useApi<{ user: User }>(["me"], "/auth/me");
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const change = useMut(
    () => api<{ token: string }>("/auth/change-password", { body: { currentPassword, newPassword } }),
    [["me"]],
    (r) => {
      tokenStore.set(r.token); // other devices are signed out; this one stays in
      setDone(true);
      setCurrent("");
      setNew("");
      setConfirm("");
    },
  );
  const mismatch = confirm !== "" && confirm !== newPassword;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    setDone(false);
    change.mutate();
  };

  return (
    <>
      <PageHeader title="My account" subtitle={`${user?.name} · ${user?.email} · ${isAdmin ? "Administrator" : "Instructor"}`} />
      <div className="grid max-w-4xl gap-6 md:grid-cols-2">
      <ProfileCard />
      {me.data && <FingerprintCard count={me.data.user.fingerprints ?? 0} />}
      {me.data && !isAdmin && <PhoneRemindersCard saved={me.data.user.alertTimes ?? []} />}
      <Card className="p-6">
        <h2 className="mb-4 font-semibold text-slate-900">Change password</h2>
        <form onSubmit={submit} className="space-y-4">
          <ErrorBox error={change.error} />
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="New password" hint="At least 8 characters.">
            <Input type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={(e) => setNew(e.target.value)} />
          </Field>
          <Field label="Confirm new password">
            <Input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          {mismatch && <p className="text-sm text-red-600">Passwords don't match.</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" loading={change.isPending} disabled={mismatch}>
              Update password
            </Button>
            {done && (
              <span className="flex items-center gap-1 text-sm text-emerald-600">
                <Check className="h-4 w-4" /> Password changed. Other devices were signed out, and any fingerprint must be set up again
              </span>
            )}
          </div>
        </form>
      </Card>
      </div>
    </>
  );
}

function ProfileCard() {
  const { user } = useAuth();
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [emailReminders, setReminders] = useState(user?.emailReminders ?? true);
  const [saved, setSaved] = useState(false);
  const save = useMut(() => api("/auth/profile", { method: "PATCH", body: { phone, emailReminders } }), [["staff"], ["users"]], () => setSaved(true));
  return (
    <Card className="p-6">
      <h2 className="mb-4 font-semibold text-slate-900">Contact & reminders</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-4"
      >
        <ErrorBox error={save.error} />
        <Field label="Phone" hint="So the office can reach you about a session.">
          <Input type="tel" value={phone} onChange={(e) => (setSaved(false), setPhone(e.target.value))} />
        </Field>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={emailReminders} onChange={(e) => (setSaved(false), setReminders(e.target.checked))} />
          <span>
            Email me reminders
            <span className="block text-xs text-slate-500">A morning summary of today's sessions and reports due, plus a reminder shortly before each session.</span>
          </span>
        </label>
        <div className="flex items-center gap-3">
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
          {saved && (
            <span className="flex items-center gap-1 text-sm text-emerald-600">
              <Check className="h-4 w-4" /> Saved
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}

const FIRST_VALUE: Record<string, string> = { eve: "18:00", day: "06:00", before: "30" };

/** Up to four phone reminders of the person's own choosing. Each is "eve@18:00", "day@06:00" or "before@30". */
function PhoneRemindersCard({ saved }: { saved: string[] }) {
  const [rows, setRows] = useState(saved);
  const [done, setDone] = useState(false);
  const save = useMut(() => api("/auth/profile", { method: "PATCH", body: { alertTimes: rows } }), [["me"]], () => setDone(true));
  const change = (next: string[]) => (setDone(false), setRows(next));
  const set = (i: number, value: string) => change(rows.map((r, j) => (j === i ? value : r)));
  return (
    <Card className="p-6">
      <h2 className="mb-1 font-semibold text-slate-900">Phone reminders</h2>
      <p className="mb-4 text-sm text-slate-500">Choose up to 4 reminders about your classes.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-4"
      >
        <ErrorBox error={save.error} />
        {rows.map((row, i) => {
          const [when, at] = row.split("@") as [string, string];
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Select className="w-auto" aria-label={`Reminder ${i + 1}: when`} value={when} onChange={(e) => set(i, `${e.target.value}@${FIRST_VALUE[e.target.value]}`)}>
                <option value="eve">The day before</option>
                <option value="day">On the day</option>
                <option value="before">Before each class</option>
              </Select>
              {when === "before" ? (
                <span className="flex items-center gap-2 text-sm text-slate-600">
                  <Input className="w-20" type="number" min={5} max={720} required aria-label={`Reminder ${i + 1}: minutes before`} value={at} onChange={(e) => set(i, `before@${e.target.value}`)} /> minutes
                </span>
              ) : (
                <Input className="w-auto" type="time" required aria-label={`Reminder ${i + 1}: time`} value={at} onChange={(e) => set(i, `${when}@${e.target.value}`)} />
              )}
              <button type="button" className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove reminder ${i + 1}`} onClick={() => change(rows.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          );
        })}
        {rows.length < 4 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => change([...rows, "before@30"])}>
            <Plus className="h-3.5 w-3.5" /> Add reminder
          </Button>
        )}
        <p className="text-xs leading-relaxed text-slate-500">Always sent on days you teach: one 20 minutes before clock-in closes, and one if you are late and haven't clocked in.</p>
        <div className="flex items-center gap-3">
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
          {done && (
            <span className="flex items-center gap-1 text-sm text-emerald-600">
              <Check className="h-4 w-4" /> Saved
            </span>
          )}
        </div>
      </form>
      <div className="mt-4">
        <Alerts />
      </div>
    </Card>
  );
}

/** Sign in and clock in with this phone's fingerprint, face or screen lock. */
function FingerprintCard({ count }: { count: number }) {
  const [password, setPassword] = useState("");
  const clear = () => setPassword("");
  const add = useMut(() => setUpFingerprint(password), [["me"], ["clock-in"]], clear);
  const off = useMut(() => api("/auth/fingerprint/off", { body: { currentPassword: password } }), [["me"], ["clock-in"]], clear);
  return (
    <Card className="p-6">
      <h2 className="mb-1 font-semibold text-slate-900">Fingerprint or face</h2>
      <p className="mb-4 text-sm text-slate-500">
        {count ? `On for ${count} ${count === 1 ? "device" : "devices"}. You sign in with it, and need it to clock in.` : "Sign in and clock in with the fingerprint, face or screen lock you already use on this phone. It never leaves the phone."}
      </p>
      {!fingerprintSupported && !count ? (
        <p className="text-sm text-slate-600">This browser can't do it. Try Chrome or Safari on your phone.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            off.reset();
            add.mutate();
          }}
          className="space-y-4"
        >
          <ErrorBox error={add.error ?? off.error} />
          <Field label="Your password" hint="So nobody else can add their finger to your account.">
            <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            {fingerprintSupported && (
              <Button type="submit" loading={add.isPending}>
                <Fingerprint className="h-4 w-4" /> {count ? "Add this device" : "Set up on this device"}
              </Button>
            )}
            {count > 0 && (
              <Button type="button" variant="secondary" disabled={!password} loading={off.isPending} onClick={() => (add.reset(), off.mutate())}>
                Turn off
              </Button>
            )}
          </div>
        </form>
      )}
    </Card>
  );
}
