import { Gavel, Pencil, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { api, fmtDay, fmtWhen, type Flag, type Person, type Sanction, type SanctionKind } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea } from "../components/ui";

const keys = [["flags"], ["sanctions"], ["community-me"], ["posts"], ["instructors"], ["users"]];
const kindLabel: Record<SanctionKind, string> = { WARNING: "Warning", OFFICE: "Invited to the head office", PAUSE: "Posting ban", BLOCK: "Account blocked" };

type Tab = "reports" | "penalties";

/** Admins only: what people reported, the penalties given, and appeals against them. */
export default function ModerationPage() {
  const [tab, setTab] = useState<Tab>("reports");
  const [giving, setGiving] = useState<{ userId: string; reason: string } | null>(null);
  const flags = useApi<Flag[]>(["flags"], "/community/flags");
  const sanctions = useApi<Sanction[]>(["sanctions"], "/community/sanctions");
  const open = flags.data?.filter((f) => f.open).length ?? 0;
  const appeals = sanctions.data?.filter(needsVerdict).length ?? 0;
  const list = tab === "reports" ? flags : sanctions;

  return (
    <>
      <PageHeader
        title="Reports and penalties"
        subtitle="Deal with reported posts, comments and messages, and decide on appeals."
        actions={
          <Button onClick={() => setGiving({ userId: "", reason: "" })}>
            <Gavel className="h-4 w-4" /> Give a penalty
          </Button>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "reports", label: `Reports${open ? ` (${open})` : ""}` },
          { id: "penalties", label: `Penalties and appeals${appeals ? ` (${appeals})` : ""}` },
        ]}
      />
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data?.length ? (
        <Empty title={tab === "reports" ? "Nothing has been reported" : "No penalties given"} icon={<ShieldCheck className="h-5 w-5" />} />
      ) : (
        <div className="space-y-4">
          {tab === "reports"
            ? flags.data!.map((f) => <FlagCard key={f.id} flag={f} onPenalty={() => setGiving({ userId: f.authorId, reason: "" })} />)
            : [...sanctions.data!].sort((a, b) => Number(needsVerdict(b)) - Number(needsVerdict(a))).map((s) => <SanctionCard key={s.id} s={s} />)}
        </div>
      )}
      {giving && <PenaltyForm start={giving} onClose={() => setGiving(null)} />}
    </>
  );
}

const needsVerdict = (s: Sanction) => !s.lifted && !!s.appeal && !s.verdict;

function FlagCard({ flag: f, onPenalty }: { flag: Flag; onPenalty: () => void }) {
  const close = useMut((remove: boolean) => api(`/community/flags/${f.id}/close`, { body: { remove } }), keys);
  const what = f.target.toLowerCase();
  return (
    <Card className="p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          {f.authorName}'s {what}
        </h2>
        <Badge tone={f.open ? "amber" : "slate"}>{f.open ? "Needs a decision" : f.outcome}</Badge>
      </div>
      <blockquote className="mt-3 whitespace-pre-line break-words rounded-lg bg-slate-100 px-4 py-3 text-slate-800">{f.text || "(pictures only)"}</blockquote>
      <p className="mt-3 text-slate-700">
        <span className="font-medium">{f.reporterName} says:</span> {f.reason}
      </p>
      <p className="mt-1 text-xs text-slate-500">{fmtWhen(f.createdAt)}</p>
      <ErrorBox error={close.error} />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {f.open && <ConfirmDelete label={`Delete ${what}`} onConfirm={() => close.mutate(true)} loading={close.isPending && close.variables} />}
        <Button size="sm" variant="secondary" onClick={onPenalty}>
          <Gavel className="h-3.5 w-3.5" /> Give a penalty
        </Button>
        {f.open && (
          <Button size="sm" variant="secondary" loading={close.isPending && !close.variables} onClick={() => close.mutate(false)}>
            Keep it, close report
          </Button>
        )}
      </div>
    </Card>
  );
}

function SanctionCard({ s }: { s: Sanction }) {
  const [verdict, setVerdict] = useState("");
  const [editing, setEditing] = useState(false);
  const lift = useMut(() => api(`/community/sanctions/${s.id}/lift`, { method: "POST" }), keys);
  const decide = useMut((accept: boolean) => api(`/community/sanctions/${s.id}/verdict`, { body: { accept, verdict } }), keys);
  const over = !!s.until && new Date(s.until) < new Date();
  const length = s.kind === "WARNING" || s.kind === "OFFICE" ? "" : s.until ? ` until ${fmtDay(s.until, { day: "numeric", month: "short", year: "numeric" })}` : ", no end date";
  return (
    <Card className="p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          {s.user?.name}: {kindLabel[s.kind]}
          {length}
        </h2>
        <Badge tone={needsVerdict(s) ? "amber" : s.lifted || over ? "slate" : "red"}>{needsVerdict(s) ? "Appeal waiting" : s.lifted ? "Removed" : over ? "Ended" : "Active"}</Badge>
      </div>
      <p className="mt-2 whitespace-pre-line text-slate-700">{s.reason}</p>
      <p className="mt-1 text-xs text-slate-500">
        Given by {s.givenBy}, {fmtWhen(s.createdAt)}
      </p>
      {s.appeal && (
        <blockquote className="mt-3 whitespace-pre-line break-words rounded-lg bg-slate-100 px-4 py-3 text-slate-800">
          <span className="font-medium">Appeal:</span> {s.appeal}
        </blockquote>
      )}
      {s.verdict && (
        <p className="mt-3 whitespace-pre-line text-slate-700">
          <span className="font-medium">
            {s.lifted ? "Verdict, penalty removed" : "Verdict, penalty stays"} ({s.verdictBy}):
          </span>{" "}
          {s.verdict}
        </p>
      )}
      <ErrorBox error={lift.error || decide.error} />
      {needsVerdict(s) ? (
        <div className="mt-4 space-y-3">
          <Field label="Your verdict" hint={`${s.user?.name ?? "They"} will see this if the penalty stays.`}>
            <Textarea maxLength={5000} value={verdict} onChange={(e) => setVerdict(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!verdict.trim()} loading={decide.isPending && decide.variables} onClick={() => decide.mutate(true)}>
              Accept, remove penalty
            </Button>
            <Button size="sm" variant="secondary" disabled={!verdict.trim()} loading={decide.isPending && !decide.variables} onClick={() => decide.mutate(false)}>
              Turn down, keep penalty
            </Button>
          </div>
        </div>
      ) : (
        !s.lifted &&
        !over && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
            <Button size="sm" variant="secondary" loading={lift.isPending} onClick={() => lift.mutate()}>
              {s.kind === "BLOCK" ? "Unblock" : s.kind === "OFFICE" ? "Close invitation" : "Remove penalty"}
            </Button>
          </div>
        )
      )}
      {editing && <PenaltyForm start={{ userId: s.user?.id ?? "", reason: s.reason }} old={s} onClose={() => setEditing(false)} />}
    </Card>
  );
}

/** Gives a penalty, or changes `old`. */
function PenaltyForm({ start, old, onClose }: { start: { userId: string; reason: string }; old?: Sanction; onClose: () => void }) {
  const staff = useApi<Person[]>(["instructors"], "/instructors");
  const [f, setF] = useState({ ...start, kind: old?.kind ?? ("PAUSE" as SanctionKind), length: old ? "same" : "3", days: "14" });
  const hasLength = f.kind === "PAUSE" || f.kind === "BLOCK";
  const days = f.length === "same" ? undefined : !hasLength || f.length === "forever" ? null : Number(f.length === "other" ? f.days : f.length);
  const save = useMut(
    () =>
      old
        ? api(`/community/sanctions/${old.id}`, { method: "PATCH", body: { reason: f.reason, days } })
        : api("/community/sanctions", { body: { userId: f.userId, kind: f.kind, reason: f.reason, days } }),
    keys,
    onClose,
  );
  return (
    <Modal open onClose={onClose} title={old ? "Edit penalty" : "Give a penalty"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <ErrorBox error={save.error} />
        <Field label="Instructor">
          <Select required disabled={!!old} value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
            <option value="">Choose…</option>
            {staff.data?.filter((u) => u.role !== "ADMIN").map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Penalty"
          hint={
            f.kind === "WARNING"
              ? "They see the warning on the news feed and their front page. Nothing is switched off."
              : f.kind === "OFFICE"
                ? "They see the invitation until you close it. Say when to come in the reason."
              : f.kind === "PAUSE"
                ? "They can still teach, take attendance and write reports, but can't post, comment, chat or add pictures."
                : "They can't sign in at all. Their classes and records stay."
          }
        >
          <Select disabled={!!old} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as SanctionKind })}>
            <option value="WARNING">Warning only</option>
            <option value="OFFICE">Invite to the head office</option>
            <option value="PAUSE">Posting ban</option>
            <option value="BLOCK">Block the account</option>
          </Select>
        </Field>
        {hasLength && (
          <div className="grid grid-cols-2 gap-4">
            <Field label={old ? "Length from today" : "For how long"}>
              <Select value={f.length} onChange={(e) => setF({ ...f, length: e.target.value })}>
                {old && <option value="same">Keep the end date</option>}
                <option value="1">1 day</option>
                <option value="3">3 days</option>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="other">Other number of days</option>
                <option value="forever">Forever</option>
              </Select>
            </Field>
            {f.length === "other" && (
              <Field label="Days">
                <Input type="number" required min={1} max={3650} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} />
              </Field>
            )}
          </div>
        )}
        <Field label="Reason" hint="The instructor sees this and can appeal once.">
          <Textarea required maxLength={1000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            {old ? "Save" : "Give penalty"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
