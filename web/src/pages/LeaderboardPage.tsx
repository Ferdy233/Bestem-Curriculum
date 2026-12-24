import { Download, Printer } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { downloadCsv } from "../lib/csv";
import { useApi } from "../lib/hooks";
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, ProgressBar } from "../components/ui";

type Score = { value: number | null; possible: number | null };
type Key = "schools" | "hours" | "activity" | "quality";
type Row = { id: string; name: string } & Record<Key, Score> & { quality: Score & { clockIns: number | null; reports: number | null; results: number | null } };
type Board = {
  from: string;
  to: string;
  rows: Row[];
  sections: Record<Key, { total: number | null; highest: number; possible: number; average: number }>;
  trend: { month: string; quality: number | null; activity: number | null }[];
};

const SECTIONS: { key: Key; label: string; unit: string }[] = [
  { key: "schools", label: "Schools", unit: "" },
  { key: "hours", label: "Hours", unit: " h" },
  { key: "activity", label: "Activity", unit: "" },
  { key: "quality", label: "Job quality", unit: "%" },
];
const pct = (a: number | null, b: number | null) => (a === null || !b ? 0 : Math.round((100 * a) / b));
const show = (v: number | null, unit = "") => (v === null ? "–" : `${v}${unit}`);

export default function LeaderboardPage() {
  const [range, setRange] = useState({ from: "", to: "" });
  const [sort, setSort] = useState<Key>("quality");
  const query = new URLSearchParams(Object.entries(range).filter(([, v]) => v)).toString();
  const { data, isLoading, error } = useApi<Board>(["leaderboard", query], `/leaderboard?${query}`);
  const rows = [...(data?.rows ?? [])].sort((a, b) => (b[sort].value ?? -1) - (a[sort].value ?? -1));

  const excel = () =>
    downloadCsv(
      `Instructor leaderboard ${data!.from} to ${data!.to}.csv`,
      ["Instructor", "Schools", "Schools possible", "Hours", "Hours possible", "Activity", "Activity possible", "Job quality %", "On time clock ins %", "Session reports on time %", "Results on time %"],
      [
        ...rows.map((r) => [r.name, r.schools.value, r.schools.possible, r.hours.value, r.hours.possible, r.activity.value, r.activity.possible, r.quality.value, r.quality.clockIns, r.quality.reports, r.quality.results]),
        ...(["total", "highest", "possible", "average"] as const).map((k) => [{ total: "Total", highest: "Highest achieved", possible: "Highest possible", average: "Average" }[k], ...SECTIONS.flatMap((s) => (s.key === "quality" ? [data!.sections[s.key][k]] : [data!.sections[s.key][k], ""]))]),
      ],
    );

  return (
    <>
      <PageHeader
        title="Instructor leaderboard"
        subtitle="Admins only. Each measure stands on its own: there is no overall score."
        actions={
          data && (
            <div className="flex gap-2 print:hidden">
              <Button variant="secondary" onClick={excel}>
                <Download className="h-4 w-4" /> Excel
              </Button>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> PDF
              </Button>
            </div>
          )
        }
      />
      <div className="mb-5 flex flex-wrap gap-4 print:hidden">
        {(["from", "to"] as const).map((k) => (
          <Field key={k} label={k === "from" ? "From" : "To"}>
            <Input type="date" value={range[k] || data?.[k] || ""} onChange={(e) => setRange({ ...range, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        data && (
          <>
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-slate-500">
                    <th className="px-4 py-3">Instructor</th>
                    {SECTIONS.map((s) => (
                      <th key={s.key} className="min-w-[9rem] px-4 py-3" aria-sort={sort === s.key ? "descending" : "none"}>
                        <button type="button" className={sort === s.key ? "font-semibold text-brand-700" : ""} onClick={() => setSort(s.key)}>
                          {s.label} {sort === s.key ? "↓" : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-medium">
                        <Link className="text-brand-700 hover:underline" to={`/staff/${r.id}`}>
                          {r.name}
                        </Link>
                      </td>
                      {SECTIONS.map((s) => (
                        <td key={s.key} className="px-4 py-3">
                          <div className="mb-1">
                            {show(r[s.key].value, s.unit)}
                            {s.key !== "quality" && <span className="text-slate-400"> / {show(r[s.key].possible, s.unit)}</span>}
                          </div>
                          <ProgressBar value={pct(r[s.key].value, r[s.key].possible) / 100} />
                          {s.key === "quality" && (
                            <div className="mt-1 text-xs text-slate-500">
                              Clock ins {show(r.quality.clockIns, "%")} · Reports {show(r.quality.reports, "%")} · Results {show(r.quality.results, "%")}
                            </div>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <h2 className="mb-3 mt-8 font-semibold text-slate-900">All sections</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {SECTIONS.map((s) => {
                const t = data.sections[s.key];
                return (
                  <Card key={s.key} className="p-4 text-sm">
                    <h3 className="mb-2 font-semibold">{s.label}</h3>
                    {t.total !== null && <p>Total: {t.total}{s.unit}</p>}
                    <p>Highest achieved: {t.highest}{s.unit}</p>
                    <p>Highest possible: {t.possible}{s.unit}</p>
                    <p className="mb-2">Average: {t.average}{s.unit}</p>
                    <ProgressBar value={pct(t.average, t.possible) / 100} />
                    <p className="mt-1 text-xs text-slate-500">Average is {pct(t.average, t.possible)}% of the highest possible</p>
                  </Card>
                );
              })}
            </div>
            <Trend months={data.trend} />
          </>
        )
      )}
    </>
  );
}

function Trend({ months }: { months: Board["trend"] }) {
  if (!months.length) return null;
  const x = (i: number) => 40 + (months.length === 1 ? 280 : (i * 560) / (months.length - 1));
  const y = (v: number) => 170 - v * 1.5;
  const lines = [
    { key: "quality" as const, label: "Job quality", color: "#2563eb", dash: undefined },
    { key: "activity" as const, label: "Activity", color: "#d97706", dash: "6 4" },
  ];
  return (
    <Card className="mt-4 p-4">
      <h3 className="font-semibold">Progress over time (team average, %)</h3>
      <svg viewBox="0 0 620 195" className="w-full" role="img" aria-label={months.map((m) => `${m.month}: job quality ${show(m.quality, "%")}, activity ${show(m.activity, "%")}`).join("; ")}>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1="40" x2="600" y1={y(v)} y2={y(v)} stroke="#e2e8f0" />
            <text x="32" y={y(v) + 4} textAnchor="end" fontSize="11" fill="#64748b">{v}</text>
          </g>
        ))}
        {lines.map((l) => (
          <g key={l.key} stroke={l.color} fill={l.color}>
            <polyline fill="none" strokeWidth="2.5" strokeDasharray={l.dash} points={months.flatMap((m, i) => (m[l.key] === null ? [] : [`${x(i)},${y(m[l.key]!)}`])).join(" ")} />
            {months.map((m, i) => m[l.key] !== null && <circle key={i} cx={x(i)} cy={y(m[l.key]!)} r="3.5" />)}
          </g>
        ))}
        {months.map((m, i) => (
          <text key={m.month} x={x(i)} y="190" textAnchor="middle" fontSize="11" fill="#64748b">{m.month}</text>
        ))}
      </svg>
      <div className="flex gap-4 text-xs">
        {lines.map((l) => (
          <span key={l.key} style={{ color: l.color }}>{l.dash ? "┄" : "―"} {l.label}</span>
        ))}
      </div>
    </Card>
  );
}
