import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { BookOpen, CalendarDays, Eye, EyeOff, Fingerprint, GraduationCap, Lock, Mail, TriangleAlert } from "lucide-react";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fingerprintSupported } from "../lib/fingerprint";
import { Button, ErrorBox, Field, Input, Textarea } from "../components/ui";

const highlights = [
  { icon: BookOpen, text: "Plan programs and lessons in one place" },
  { icon: CalendarDays, text: "Keep timetables and sessions on track" },
  { icon: GraduationCap, text: "Record results and produce report cards" },
];

export default function LoginPage() {
  // Wakes a sleeping server while the person types, so signing in doesn't wait for it.
  useEffect(() => void fetch("/api/health").catch(() => {}), []);
  const { login, loginWithFingerprint } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [appeal, setAppeal] = useState("");
  const canAppeal = error instanceof ApiError && error.code === "BLOCKED_CAN_APPEAL";
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password, canAppeal ? appeal : undefined);
    } catch (err) {
      setError(err);
      // Kept for a blocked account, so the appeal can be sent with it.
      if (!(err instanceof ApiError && err.code === "BLOCKED_CAN_APPEAL")) setPassword("");
    } finally {
      setBusy(false);
    }
  };

  const withFingerprint = async () => {
    setBusy(true);
    setError(null);
    await loginWithFingerprint().catch(setError);
    setBusy(false);
  };

  const trackCapsLock = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState?.("CapsLock") ?? false);

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Brand panel (large screens) */}
      <aside className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-950 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-400/50 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-brand-500/30 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="rounded-xl bg-white p-2.5 shadow-lg">
            <img src="/logo-mark.webp" alt="" className="h-8 w-8 object-contain" />
          </div>
          <span className="text-lg font-semibold tracking-tight">BeSTEM</span>
        </div>

        <div className="relative max-w-md">
          <h2 className="text-4xl font-bold leading-tight">BeSTEM Management System</h2>
          <p className="mt-3 text-brand-100">Everything your team needs to deliver great STEM classes.</p>
          <ul className="mt-10 space-y-4">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-sm text-brand-50">{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-brand-200">© {new Date().getFullYear()} BeSTEM</p>
      </aside>

      {/* Sign-in form */}
      <main className="flex flex-1 items-center justify-center bg-gradient-to-br from-brand-50 via-white to-white p-6 lg:bg-none">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center lg:text-left">
            <img src="/logo-full.webp" alt="BeSTEM Innovation Hub" className="mx-auto mb-6 h-20 w-auto object-contain lg:mx-0" />
            <h1 className="text-2xl font-bold text-slate-900">Welcome back</h1>
            <p className="mt-1 text-sm text-slate-500">Sign in with your staff account to continue.</p>
          </div>

          <form onSubmit={submit} className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div aria-live="polite" className="empty:hidden">
              <ErrorBox error={error} />
            </div>

            <Field label="Email">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="email"
                  autoComplete="username"
                  autoFocus
                  required
                  placeholder="you@example.com"
                  className="pl-9"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                />
              </div>
            </Field>

            <Field label="Password">
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                  className="pl-9 pr-10"
                  value={password}
                  onKeyDown={trackCapsLock}
                  onKeyUp={trackCapsLock}
                  onBlur={() => setCapsLock(false)}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {capsLock && (
                <span className="mt-1.5 flex items-center gap-1 text-xs text-amber-700">
                  <TriangleAlert className="h-3.5 w-3.5" /> Caps Lock is on
                </span>
              )}
            </Field>

            {canAppeal && (
              <Field label="Appeal" hint="You can appeal once. Explain what happened, and an administrator will decide.">
                <Textarea required rows={4} maxLength={5000} value={appeal} onChange={(e) => setAppeal(e.target.value)} />
              </Field>
            )}

            <Button type="submit" className="w-full py-2.5" loading={busy}>
              {canAppeal ? "Send appeal" : busy ? "Signing in…" : "Sign in"}
            </Button>
            {fingerprintSupported && (
              <Button type="button" variant="secondary" className="w-full py-2.5" disabled={busy} onClick={withFingerprint}>
                <Fingerprint className="h-4 w-4" /> Use fingerprint or face
              </Button>
            )}
          </form>

          <p className="mt-6 text-center text-xs text-slate-500">
            Forgot your password or need an account? Ask an administrator to set one up for you.
          </p>
        </div>
      </main>
    </div>
  );
}
