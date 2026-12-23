import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { fmtDay, pct, score } from "../lib/api";
import { cx } from "./ui";

export type DashboardMetrics = {
  attendance: number | null;
  averageScore: number | null;
  sessions: { held: number; planned: number };
  reports: { approved: number; waiting: number; sentBack: number; missing: number };
  results: { published: number; submitted: number; draft: number };
  weekly: { week: string; rate: number | null; sessions: number }[];
  grades: { grade: string; remark: string; count: number }[];
  schools: {
    id: string | null;
    name: string;
    classes: number;
    students: number;
    sessionsHeld: number;
    attendance: number | null;
    averageScore: number | null;
    reported: number | null;
    published: number | null;
  }[];
  events: { id: string; title: string; date: string; startTime: string | null; location: string }[];
};

function Tip({ x, children }: { x: number; children: ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute -top-1 z-10 -translate-y-full whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-pop"
      // Kept inside the card at both ends.
      style={{ left: `${x}%`, transform: `translate(${x < 20 ? "0" : x > 80 ? "-100%" : "-50%"}, -100%)` }}
    >
      {children}
    </div>
  );
}

/** One line, one series: attendance for each week that had a register. */
export function AttendanceChart({ data }: { data: DashboardMetrics["weekly"] }) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const label = (w: string) => fmtDay(w, { day: "numeric", month: "short" });
  const x = (i: number) => (data.length === 1 ? 50 : (i / (data.length - 1)) * 100);
  const y = (r: number) => 100 - r * 100;
  const pick = (clientX: number) => {
    const b = box.current!.getBoundingClientRect();
    setAt(Math.max(0, Math.min(data.length - 1, Math.round(((clientX - b.left) / b.width) * (data.length - 1)))));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    setAt((i) => Math.max(0, Math.min(data.length - 1, (i ?? data.length) + (e.key === "ArrowRight" ? 1 : -1))));
  };
  const points = data.map((d, i) => `${x(i)},${y(d.rate!)}`);
  const last = data.length - 1;
  const dot = (i: number) => (
    <span
      className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand-600"
      style={{ left: `${x(i)}%`, top: `${y(data[i].rate!)}%` }}
    />
  );

  return (
    <div className="flex gap-3">
      <div className="flex h-44 flex-col justify-between text-right text-xs tabular-nums text-slate-500" aria-hidden>
        <span className="-mt-2">100%</span>
        <span>50%</span>
        <span className="-mb-2">0%</span>
      </div>
      <div className="min-w-0 flex-1 pr-2">
        <div
          ref={box}
          tabIndex={0}
          role="img"
          aria-label={`Attendance by week: ${data.map((d) => `week of ${label(d.week)} ${pct(d.rate)}`).join(", ")}`}
          className="relative h-44 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={onKey}
        >
          {[0, 50, 100].map((g) => (
            <span key={g} className="absolute inset-x-0 h-px bg-slate-200" style={{ top: `${g}%` }} />
          ))}
          <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {data.length > 1 && (
              <>
                <polygon points={`${x(0)},100 ${points.join(" ")} ${x(last)},100`} className="fill-brand-600/10" />
                <polyline points={points.join(" ")} fill="none" className="stroke-brand-600" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </svg>
          {at !== null && at !== last && dot(at)}
          {dot(last)}
          {at !== null && (
            <>
              <span className="absolute inset-y-0 w-px bg-slate-300" style={{ left: `${x(at)}%` }} />
              <Tip x={x(at)}>
                <b>{pct(data[at].rate)}</b> · week of {label(data[at].week)} · {data[at].sessions} session{data[at].sessions === 1 ? "" : "s"}
              </Tip>
            </>
          )}
        </div>
        <div className="mt-2 flex justify-between text-xs text-slate-500" aria-hidden>
          <span>{label(data[0].week)}</span>
          {data.length > 2 && <span>{label(data[Math.floor(last / 2)].week)}</span>}
          {data.length > 1 && <span>{label(data[last].week)}</span>}
        </div>
      </div>
    </div>
  );
}

/** How many published results earned each grade, best first. */
export function GradeChart({ data }: { data: DashboardMetrics["grades"] }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  const total = data.reduce((s, d) => s + d.count, 0);
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.grade} className="grid grid-cols-[1.25rem_1fr] items-center gap-3 text-sm sm:grid-cols-[1.25rem_8.5rem_1fr]" title={`${d.count} of ${total} results (${Math.round((d.count / total) * 100)}%)`}>
          <span className="font-semibold text-slate-900">{d.grade}</span>
          <span className="hidden truncate text-slate-500 sm:block">{d.remark}</span>
          <span className="flex items-center gap-2">
            {d.count > 0 && <span className="h-4 shrink rounded-r bg-brand-600" style={{ width: `${(d.count / max) * 85}%` }} />}
            <span className="tabular-nums text-slate-700">{d.count}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Report states as one bar. Every state is also named with its number underneath, so colour is never the only cue. */
export function ReportsBar({ reports }: { reports: DashboardMetrics["reports"] }) {
  const parts = [
    { label: "Approved", n: reports.approved, cls: "bg-emerald-600" },
    { label: "To review", n: reports.waiting, cls: "bg-brand-500" },
    { label: "Sent back", n: reports.sentBack, cls: "bg-red-600" },
    { label: "Not written", n: reports.missing, cls: "bg-amber-500" },
  ];
  const total = parts.reduce((s, p) => s + p.n, 0);
  if (!total) return <p className="text-sm text-slate-500">No sessions have been held this term yet.</p>;
  return (
    <>
      <div className="flex h-2 gap-0.5" aria-hidden>
        {parts.filter((p) => p.n).map((p) => (
          <span key={p.label} className={cx("rounded-full", p.cls)} style={{ flexGrow: p.n, minWidth: 6 }} />
        ))}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {parts.map((p) => (
          <div key={p.label}>
            <dt className="flex items-center gap-2 text-xs text-slate-500">
              <span className={cx("h-2 w-2 rounded-full", p.cls)} aria-hidden /> {p.label}
            </dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{p.n}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** Schools down the side, measures across. Deeper blue means higher, and the number is always printed. */
export function SchoolMatrix({ schools }: { schools: DashboardMetrics["schools"] }) {
  const cell = (v: number | null, text: string) => {
    const step = v === null ? "bg-slate-50 text-slate-400" : v >= 0.9 ? "bg-brand-700 text-white" : v >= 0.75 ? "bg-brand-600 text-white" : v >= 0.5 ? "bg-brand-200 text-slate-900" : "bg-brand-50 text-slate-900";
    return (
      <td className="p-1">
        <div className={cx("rounded-lg px-2 py-2.5 text-center font-medium tabular-nums", step)}>{v === null ? "–" : text}</div>
      </td>
    );
  };
  return (
    <div className="overflow-x-auto px-4 pb-4">
      <table className="w-full sm:min-w-[46rem] text-sm">
        <thead>
          <tr>
            <th scope="col" className="px-2 py-3 text-left">School</th>
            <th scope="col" className="hidden px-2 py-3 text-right sm:table-cell">Classes</th>
            <th scope="col" className="hidden px-2 py-3 text-right sm:table-cell">Students</th>
            <th scope="col" className="hidden px-2 py-3 text-right sm:table-cell">Sessions held</th>
            <th scope="col" className="px-2 py-3 text-center">Attendance</th>
            <th scope="col" className="px-2 py-3 text-center">Average score</th>
            <th scope="col" className="px-2 py-3 text-center">Reports written</th>
            <th scope="col" className="px-2 py-3 text-center">Results published</th>
          </tr>
        </thead>
        <tbody>
          {schools.map((s) => (
            <tr key={s.id ?? s.name}>
              <th scope="row" className="px-2 py-1 text-left font-medium text-slate-900">
                {s.id ? (
                  <Link to={`/schools/${s.id}`} className="hover:text-brand-700 hover:underline">
                    {s.name}
                  </Link>
                ) : (
                  s.name
                )}
              </th>
              <td className="hidden px-2 text-right sm:table-cell tabular-nums text-slate-600">{s.classes}</td>
              <td className="hidden px-2 text-right sm:table-cell tabular-nums text-slate-600">{s.students}</td>
              <td className="hidden px-2 text-right sm:table-cell tabular-nums text-slate-600">{s.sessionsHeld}</td>
              {cell(s.attendance, pct(s.attendance))}
              {cell(s.averageScore === null ? null : s.averageScore / 100, score(s.averageScore))}
              {cell(s.reported, pct(s.reported))}
              {cell(s.published, pct(s.published))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
