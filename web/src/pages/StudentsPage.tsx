import { Download, Plus, Search, Upload } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, api, fmtDate, fullName, toDateInput, type Gender, type Student, type StudentStatus } from "../lib/api";
import { useAuth } from "../lib/auth";
import { downloadCsv, parseCsv } from "../lib/csv";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Textarea } from "../components/ui";

type StudentRow = Student & { enrollments: { class: { id: string; name: string } }[] };

export const studentStatusTone = { ACTIVE: "green", INACTIVE: "slate", GRADUATED: "blue" } as const;
export const genderLabel: Record<Gender, string> = { FEMALE: "Female", MALE: "Male", UNSPECIFIED: "—" };

export default function StudentsPage() {
  const { isAdmin } = useAuth();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | StudentStatus>("ACTIVE");
  const [debounced, setDebounced] = useState("");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isLoading, error } = useApi<StudentRow[]>(
    ["students", debounced, status],
    `/students?q=${encodeURIComponent(debounced)}&status=${status}`,
  );

  const exportCsv = () =>
    downloadCsv(
      "students.csv",
      ["Admission no", "First name", "Last name", "Gender", "Status", "Date of birth", "School", "Guardian", "Guardian phone", "Guardian email", "Current classes"],
      (data ?? []).map((s) => [
        s.admissionNo,
        s.firstName,
        s.lastName,
        genderLabel[s.gender],
        s.status.toLowerCase(),
        s.dateOfBirth ? s.dateOfBirth.slice(0, 10) : "",
        s.school,
        s.guardianName,
        s.guardianPhone,
        s.guardianEmail,
        s.enrollments.map((e) => e.class.name).join("; "),
      ]),
    );

  return (
    <>
      <PageHeader
        title="Students"
        subtitle={isAdmin ? "Everyone registered with the hub." : "Students enrolled in your classes."}
        actions={
          <>
            <Button variant="secondary" onClick={exportCsv} disabled={!data?.length}>
              <Download className="h-4 w-4" /> Export
            </Button>
            {isAdmin && (
              <>
                <Button variant="secondary" onClick={() => setImporting(true)}>
                  <Upload className="h-4 w-4" /> Import
                </Button>
                <Button onClick={() => setCreating(true)}>
                  <Plus className="h-4 w-4" /> Add student
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input className="pl-9" placeholder="Search name, admission no. or guardian" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value as "" | StudentStatus)} aria-label="Status">
          <option value="ACTIVE">Active students</option>
          <option value="INACTIVE">Inactive</option>
          <option value="GRADUATED">Graduated</option>
          <option value="">All students</option>
        </Select>
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title={debounced ? "No matches" : "No students here yet"} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Admission no.</th>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Guardian</th>
                <th className="px-4 py-2 font-medium">Current classes</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data!.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{s.admissionNo ?? "—"}</td>
                  <td className="px-4 py-2.5">
                    <Link to={`/students/${s.id}`} className="font-medium text-brand-700 hover:underline">
                      {fullName(s)}
                    </Link>
                    {s.school && <div className="text-xs text-slate-500">{s.school}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {s.guardianName || "—"}
                    {s.guardianPhone && <div className="text-xs text-slate-500">{s.guardianPhone}</div>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {s.enrollments.length ? s.enrollments.map((e) => <Badge key={e.class.id} tone="blue">{e.class.name}</Badge>) : <span className="text-slate-400">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={studentStatusTone[s.status]}>{s.status.toLowerCase()}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{data!.length} student(s)</p>
        </Card>
      )}
      {creating && <StudentFormModal onClose={() => setCreating(false)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </>
  );
}

export function StudentFormModal({ onClose, student }: { onClose: () => void; student?: Student }) {
  const navigate = useNavigate();
  const [f, setF] = useState({
    admissionNo: student?.admissionNo ?? "",
    firstName: student?.firstName ?? "",
    lastName: student?.lastName ?? "",
    gender: student?.gender ?? ("UNSPECIFIED" as Gender),
    status: student?.status ?? ("ACTIVE" as StudentStatus),
    dateOfBirth: toDateInput(student?.dateOfBirth),
    school: student?.school ?? "",
    guardianName: student?.guardianName ?? "",
    guardianPhone: student?.guardianPhone ?? "",
    guardianEmail: student?.guardianEmail ?? "",
    notes: student?.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMut(
    () => (student ? api<Student>(`/students/${student.id}`, { method: "PATCH", body: f }) : api<Student>("/students", { body: f })),
    [["students"], ["student"]],
    (s) => {
      onClose();
      if (!student) navigate(`/students/${s.id}`);
    },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal open onClose={onClose} title={student ? "Edit student" : "Add student"} wide>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">
            <Input required value={f.firstName} onChange={set("firstName")} />
          </Field>
          <Field label="Last name">
            <Input required value={f.lastName} onChange={set("lastName")} />
          </Field>
          <Field label="Admission number" hint={student ? undefined : "Leave empty to assign the next number automatically."}>
            <Input value={f.admissionNo} onChange={set("admissionNo")} placeholder="Auto" />
          </Field>
          <Field label="Date of birth">
            <Input type="date" value={f.dateOfBirth} onChange={set("dateOfBirth")} />
          </Field>
          <Field label="Gender">
            <Select value={f.gender} onChange={set("gender")}>
              <option value="UNSPECIFIED">Prefer not to say</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select value={f.status} onChange={set("status")}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive (left or paused)</option>
              <option value="GRADUATED">Graduated</option>
            </Select>
          </Field>
          <Field label="School" className="sm:col-span-2">
            <Input value={f.school} onChange={set("school")} />
          </Field>
          <Field label="Parent / guardian name">
            <Input value={f.guardianName} onChange={set("guardianName")} />
          </Field>
          <Field label="Guardian phone">
            <Input type="tel" value={f.guardianPhone} onChange={set("guardianPhone")} />
          </Field>
          <Field label="Guardian email" className="sm:col-span-2">
            <Input type="email" value={f.guardianEmail} onChange={set("guardianEmail")} />
          </Field>
        </div>
        <Field label="Notes" hint="Allergies, learning needs, pickup arrangements, etc.">
          <Textarea value={f.notes} onChange={set("notes")} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- CSV import ----------

const COLUMNS: { key: string; label: string; aliases: string[] }[] = [
  { key: "admissionNo", label: "Admission no", aliases: ["admission no", "admission number", "admissionno", "id"] },
  { key: "firstName", label: "First name", aliases: ["first name", "firstname", "first"] },
  { key: "lastName", label: "Last name", aliases: ["last name", "lastname", "surname", "last"] },
  { key: "gender", label: "Gender", aliases: ["gender", "sex"] },
  { key: "dateOfBirth", label: "Date of birth", aliases: ["date of birth", "dob", "birthday", "dateofbirth"] },
  { key: "school", label: "School", aliases: ["school"] },
  { key: "guardianName", label: "Guardian", aliases: ["guardian", "guardian name", "parent", "parent name"] },
  { key: "guardianPhone", label: "Guardian phone", aliases: ["guardian phone", "phone", "parent phone", "contact"] },
  { key: "guardianEmail", label: "Guardian email", aliases: ["guardian email", "email", "parent email"] },
  { key: "notes", label: "Notes", aliases: ["notes", "note"] },
];

/** null = something was written but we don't know what it means. */
const normGender = (v: string): Gender | null => {
  const s = v.trim().toLowerCase();
  if (["f", "female", "girl", "g", "woman"].includes(s)) return "FEMALE";
  if (["m", "male", "boy", "b", "man"].includes(s)) return "MALE";
  return ["", "-", "—", "unspecified", "prefer not to say"].includes(s) ? "UNSPECIFIED" : null;
};

/** Reads 2014-05-02 and Ghana-style 02/05/2014 (day first). Returns YYYY-MM-DD, "" for empty, or null if it isn't a real date. */
const normDate = (v: string): string | null => {
  const s = v.trim();
  if (!s) return "";
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : [];
  if (!y || !m || !d) return null;
  const out = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = new Date(`${out}T00:00:00Z`);
  return !isNaN(t.getTime()) && t.toISOString().startsWith(out) && t <= new Date() ? out : null;
};

function ImportModal({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  const onFile = async (file: File | undefined) => {
    setFileError(null);
    setRows(null);
    if (!file) return;
    const table = parseCsv(await file.text());
    if (table.length < 2) return setFileError("The file needs a header row and at least one student.");
    const header = table[0].map((h) => h.trim().toLowerCase());
    const map = COLUMNS.map((c) => ({ ...c, index: header.findIndex((h) => c.aliases.includes(h)) }));
    if (map.find((c) => c.key === "firstName")!.index < 0 || map.find((c) => c.key === "lastName")!.index < 0) {
      return setFileError("Couldn't find “First name” and “Last name” columns. Download the template to see the expected headings.");
    }
    setRows(
      table.slice(1).map((r) =>
        Object.fromEntries(map.filter((c) => c.index >= 0).map((c) => [c.key, (r[c.index] ?? "").trim()])),
      ),
    );
  };

  const save = useMut(
    () =>
      api<{ created: number }>("/students/import", {
        body: {
          students: rows!.map((r) => ({
            ...r,
            gender: normGender(r.gender ?? "") ?? "UNSPECIFIED",
            dateOfBirth: normDate(r.dateOfBirth ?? "") || undefined,
            admissionNo: r.admissionNo || undefined,
          })),
        },
      }),
    [["students"], ["dashboard"]],
    (r) => setDone(r.created),
  );
  const rowErrors = save.error instanceof ApiError ? ((save.error.data as { rows?: { row: number; error: string }[] })?.rows ?? []) : [];

  // Checked here so nothing is sent until every row can be read.
  const problems = (rows ?? []).map((r) =>
    [
      (!r.firstName || !r.lastName) && "First and last name are both needed",
      normDate(r.dateOfBirth ?? "") === null && `“${r.dateOfBirth}” isn't a date we can read. Write it as 25/12/2014`,
      normGender(r.gender ?? "") === null && `“${r.gender}” isn't a gender we know. Write Female or Male`,
    ].filter(Boolean),
  );
  const badRows = problems.filter((p) => p.length).length;

  return (
    <Modal open onClose={onClose} title="Import students from CSV" wide>
      {done !== null ? (
        <div className="space-y-4">
          <p className="text-sm text-emerald-700">Imported {done} student(s). Admission numbers were assigned automatically where none was given.</p>
          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Save your spreadsheet as CSV with a header row. “First name” and “Last name” are required; other columns are optional. Write
            dates day first, such as 25/12/2014.{" "}
            <button className="text-brand-700 underline" onClick={() => downloadCsv("students-template.csv", COLUMNS.map((c) => c.label), [["", "Ama", "Mensah", "Female", "02/05/2014", "Ridge School", "Akua Mensah", "024 000 0000", "", ""]])}>
              Download template
            </button>
          </p>
          <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} className="block text-sm" />
          {fileError && <ErrorBox error={fileError} />}
          {rows && (
            <>
              <div className="max-h-64 overflow-auto rounded-md border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                    <tr>
                      <th className="px-2 py-1">#</th>
                      <th className="px-2 py-1">Name</th>
                      <th className="px-2 py-1">Gender</th>
                      <th className="px-2 py-1">Birth date</th>
                      <th className="px-2 py-1">Guardian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r, i) => {
                      const err = rowErrors.find((e) => e.row === i + 1);
                      return (
                        <tr key={i} className={err || problems[i].length ? "bg-red-50" : ""}>
                          <td className="px-2 py-1 text-slate-400">{i + 1}</td>
                          <td className="px-2 py-1">
                            {r.firstName} {r.lastName}
                            {[...problems[i], err?.error].filter(Boolean).map((p) => (
                              <div key={String(p)} className="text-red-600">
                                {p}
                              </div>
                            ))}
                          </td>
                          <td className="px-2 py-1">{genderLabel[normGender(r.gender ?? "") ?? "UNSPECIFIED"]}</td>
                          <td className="px-2 py-1">{fmtDate(normDate(r.dateOfBirth ?? ""))}</td>
                          <td className="px-2 py-1">{r.guardianName || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ErrorBox error={save.error} />
              <div className="flex items-center justify-between">
                {badRows ? (
                  <span className="text-sm text-red-700">Fix {badRows} row(s) in your file, then choose it again.</span>
                ) : (
                  <span className="text-sm text-slate-500">{rows.length} row(s) ready</span>
                )}
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button loading={save.isPending} disabled={badRows > 0} onClick={() => save.mutate()}>
                    Import {rows.length}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
