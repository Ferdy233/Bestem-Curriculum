import { Check } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, tokenStore } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useMut } from "../lib/hooks";
import { Button, Card, ErrorBox, Field, Input, PageHeader } from "../components/ui";

export default function AccountPage() {
  const { user, isAdmin } = useAuth();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const change = useMut(
    () => api<{ token: string }>("/auth/change-password", { body: { currentPassword, newPassword } }),
    [],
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
                <Check className="h-4 w-4" /> Password changed. Other devices were signed out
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
