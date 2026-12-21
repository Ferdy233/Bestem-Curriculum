import { AlertCircle, Inbox, Loader2, X } from "lucide-react";
import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------------------------------------------------------------- Buttons

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary:
    "bg-brand-600 text-white shadow-sm shadow-brand-900/10 hover:bg-brand-700 active:bg-brand-800 ring-1 ring-inset ring-brand-700/20",
  secondary: "bg-white text-slate-700 shadow-soft ring-1 ring-inset ring-slate-300 hover:bg-slate-50 hover:text-slate-900 active:bg-slate-100",
  danger: "bg-white text-red-600 shadow-soft ring-1 ring-inset ring-red-200 hover:bg-red-50 hover:ring-red-300 active:bg-red-100",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70",
};

export function Button({
  variant = "primary",
  size = "md",
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition duration-150",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
        variants[variant],
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Form fields

const fieldBase =
  "block rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 shadow-soft ring-1 ring-inset ring-slate-300 transition placeholder:text-slate-400 " +
  "hover:ring-slate-400 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand-500 " +
  "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:ring-slate-200";

/** Fields are full width unless the page gives them a width of its own (e.g. "w-48"). */
const field = (extra: string, cls?: string) => cx(fieldBase, !/(^|\s)w-/.test(cls ?? "") && "w-full", extra, cls);

/** Standard 40px height, except for compact fields (e.g. "py-1" inside tables). */
const height = (cls?: string) => (/(^|\s)(py-[01](\.5)?|h-)/.test(cls ?? "") ? "" : "min-h-[2.5rem]");

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={field(height(p.className), p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={field("leading-relaxed", p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={field(`${height(p.className)} cursor-pointer pr-8`, p.className)} />
);

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs leading-relaxed text-slate-500">{hint}</span>}
    </label>
  );
}

// ---------------------------------------------------------------- Surfaces

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "card rounded-xl border border-slate-200/80 bg-white shadow-soft",
        // Keep row hover backgrounds inside the rounded corners.
        "[&>*:first-child]:rounded-t-xl [&>*:last-child]:rounded-b-xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

type Tone = "slate" | "blue" | "green" | "amber" | "red";
const badgeTones: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-500/15",
  blue: "bg-brand-50 text-brand-700 ring-brand-600/20",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/25",
  red: "bg-red-50 text-red-700 ring-red-600/20",
};
const dotTones: Record<Tone, string> = {
  slate: "bg-slate-400",
  blue: "bg-brand-500",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
};

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", badgeTones[tone])}>
      <span className={cx("h-1.5 w-1.5 rounded-full", dotTones[tone])} aria-hidden />
      {children}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-slate-900 sm:text-[1.75rem] sm:leading-9">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[8vh] backdrop-blur-[2px] animate-fade-in"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx("w-full rounded-2xl bg-white shadow-pop ring-1 ring-slate-900/5 animate-scale-in", wide ? "max-w-3xl" : "max-w-lg")}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button
            onClick={onClose}
            className="-mr-2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Feedback

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-lg bg-red-50 px-3.5 py-3 text-sm text-red-800 ring-1 ring-inset ring-red-200">
      <AlertCircle className="mt-px h-4 w-4 shrink-0 text-red-500" />
      <span>{error instanceof Error ? error.message : String(error)}</span>
    </div>
  );
}

export function Loading() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-slate-400 animate-fade-in" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-brand-500" />
      <span className="text-sm">Loading…</span>
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
      <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">{icon ?? <Inbox className="h-5 w-5" />}</span>
      <p className="font-medium text-slate-800">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-slate-500">{children}</div>}
    </div>
  );
}

/** A delete button that asks "Are you sure?" inline before acting. */
export function ConfirmDelete({ onConfirm, label = "Delete", loading }: { onConfirm: () => void; label?: string; loading?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button variant="danger" size="sm" onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  return (
    <span className="inline-flex items-center gap-1 animate-fade-in">
      <span className="text-xs text-slate-600">Sure?</span>
      <Button variant="danger" size="sm" loading={loading} onClick={onConfirm}>
        Yes, {label.toLowerCase()}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
        Cancel
      </Button>
    </span>
  );
}

// ---------------------------------------------------------------- Navigation & data

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="scrollbar-thin mb-6 overflow-x-auto">
      <div role="tablist" className="inline-flex gap-1 rounded-xl bg-slate-200/60 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={cx(
              "whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
              value === t.id ? "bg-white text-slate-900 shadow-soft" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A key figure. `highlight` gives it the dark brand treatment, for the one number that matters most. */
export function Stat({ label, value, icon, hint, highlight }: { label: string; value: ReactNode; icon?: ReactNode; hint?: ReactNode; highlight?: boolean }) {
  return (
    <div
      className={cx(
        "relative overflow-hidden rounded-xl border p-4 shadow-soft sm:p-5",
        highlight ? "border-brand-800 bg-gradient-to-br from-brand-700 to-brand-950 text-white" : "border-slate-200/80 bg-white",
      )}
    >
      {highlight && <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/10 blur-xl" />}
      <div className="relative flex items-start justify-between gap-3">
        <span className={cx("text-sm font-medium", highlight ? "text-brand-100" : "text-slate-500")}>{label}</span>
        {icon && (
          <span
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&>svg]:h-[18px] [&>svg]:w-[18px]",
              highlight ? "bg-white/15 text-white" : "bg-brand-50 text-brand-600",
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div className={cx("relative mt-2 text-2xl font-semibold sm:text-3xl tabular-nums tracking-tight", highlight ? "text-white" : "text-slate-900")}>{value}</div>
      {hint && <div className={cx("relative mt-1 text-xs", highlight ? "text-brand-200" : "text-slate-500")}>{hint}</div>}
    </div>
  );
}

export function ProgressBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-600 transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export { cx };
