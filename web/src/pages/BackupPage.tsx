import { Download, Upload } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import { Button, Card, ErrorBox, Field, Input, PageHeader } from "../components/ui";

type Backup = { app: "bestem"; at: string; data: Record<string, unknown[]> };
/** Small requests: the server takes at most 1 MB at a time. */
function chunks(rows: unknown[]) {
  const out: unknown[][] = [];
  let size = 0;
  for (const r of rows) {
    const n = new Blob([JSON.stringify(r)]).size;
    if (!out.length || size + n > 700_000 || out[out.length - 1].length >= 200) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(r);
    size += n;
  }
  return out;
}

export default function BackupPage() {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState("");
  const [file, setFile] = useState<Backup | null>(null);
  const [typed, setTyped] = useState("");

  const run = async (job: () => Promise<string>) => {
    setError(null);
    setDone("");
    try {
      setDone(await job());
    } catch (e) {
      setError(e);
    }
    setBusy("");
  };

  const download = () =>
    run(async () => {
      const { models } = await api<{ models: string[] }>("/backup");
      const data: Backup["data"] = {};
      for (const m of models) {
        setBusy(`Copying ${m}…`);
        data[m] = [];
        for (let more = true; more; ) {
          const page = await api<{ rows: unknown[]; more: boolean }>(`/backup/${m}?skip=${data[m].length}`);
          data[m].push(...page.rows);
          more = page.more;
        }
      }
      const at = new Date().toISOString();
      const url = URL.createObjectURL(new Blob([JSON.stringify({ app: "bestem", at, data })], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `BeSTEM backup ${at.slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return "Backup downloaded. Keep it somewhere safe: it holds pupils' records.";
    });

  const read = (f?: File) =>
    run(async () => {
      setFile(null);
      if (!f) return "";
      const b = JSON.parse(await f.text()) as Backup;
      if (b.app !== "bestem" || !b.data) throw new Error("That file isn't a BeSTEM backup");
      setFile(b);
      return "";
    });

  const restore = () => {
    if (!window.confirm(`Restore the backup from ${file!.at.slice(0, 10)}? Records changed since then go back to how they were.`)) return;
    run(async () => {
      const { models } = await api<{ models: string[] }>("/backup");
      let restored = 0,
        skipped = 0;
      for (const m of models) {
        setBusy(`Restoring ${m}…`);
        for (const rows of chunks(file!.data[m] ?? [])) {
          const r = await api<{ restored: number; skipped: number }>(`/restore/${m}`, { body: { confirm: "RESTORE", rows } });
          restored += r.restored;
          skipped += r.skipped;
        }
      }
      setFile(null);
      setTyped("");
      return `Restored ${restored} records${skipped ? `; ${skipped} could not be restored` : ""}.`;
    });
  };

  return (
    <>
      <PageHeader title="Backup" subtitle="Download a copy of the records, or put them back. Admins only." />
      <ErrorBox error={error} />
      {(busy || done) && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{busy || done}</p>}
      <Card className="mb-5 p-5">
        <h2 className="mb-1 font-semibold">Download</h2>
        <p className="mb-3 text-sm text-slate-500">Uploaded lesson files and sign-in fingerprints are not included.</p>
        <Button onClick={download} loading={!!busy}>
          <Download className="h-4 w-4" /> Download backup
        </Button>
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Restore</h2>
        <p className="text-sm text-slate-500">Puts records back as they were in the file. Nothing newer is deleted. Download a fresh backup first.</p>
        <Field label="Backup file">
          <Input type="file" accept=".json,application/json" onChange={(e) => read(e.target.files?.[0])} />
        </Field>
        {file && (
          <>
            <Field label="Type RESTORE to confirm">
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
            <Button variant="danger" onClick={restore} loading={!!busy} disabled={typed !== "RESTORE"}>
              <Upload className="h-4 w-4" /> Restore
            </Button>
          </>
        )}
      </Card>
    </>
  );
}
