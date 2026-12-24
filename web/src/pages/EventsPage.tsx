import { AlertTriangle, BellRing, Building2, CalendarPlus, CheckCircle2, Clock, MapPin, Pencil, Send, Users } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { LOCALE, api, fmtDay, timeRange, toDateInput, type EventItem, type Pic, type ReminderResult, type School } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { AddPictures, Gallery, PictureEditor } from "../components/Pictures";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea, cx } from "../components/ui";

type When = "upcoming" | "past";
const keys = [["events"]];

export default function EventsPage() {
  const { isAdmin } = useAuth();
  const [when, setWhen] = useState<When>("upcoming");
  const { data, isLoading, error } = useApi<EventItem[]>(["events", when], `/events?when=${when}`);
  const [editing, setEditing] = useState<EventItem | "new" | null>(null);
  const [reminding, setReminding] = useState<EventItem | null>(null);

  return (
    <>
      <PageHeader
        title="Events"
        subtitle={
          isAdmin
            ? "Competitions, exhibitions, workshops and visits. Invite schools and instructors, then send them a reminder."
            : "Events for the whole team, and ones you've been invited to."
        }
        actions={
          isAdmin && (
            <Button onClick={() => setEditing("new")}>
              <CalendarPlus className="h-4 w-4" /> New event
            </Button>
          )
        }
      />
      <Tabs<When>
        value={when}
        onChange={setWhen}
        tabs={[
          { id: "upcoming", label: "Upcoming" },
          { id: "past", label: "Past" },
        ]}
      />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : !data?.length ? (
        <Empty title={when === "upcoming" ? "No upcoming events" : "No past events"} icon={<CalendarPlus className="h-5 w-5" />}>
          {when === "upcoming" && (isAdmin ? "Create an event to invite schools and instructors." : "Events for you show up here.")}
        </Empty>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          {data.map((e) => (
            <EventCard key={e.id} event={e} isAdmin={isAdmin} past={when === "past"} onEdit={() => setEditing(e)} onRemind={() => setReminding(e)} />
          ))}
        </div>
      )}

      {editing && <EventForm event={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {reminding && <RemindDialog event={reminding} onClose={() => setReminding(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- Card

function EventCard({ event: e, isAdmin, past, onEdit, onRemind }: { event: EventItem; isAdmin: boolean; past: boolean; onEdit: () => void; onRemind: () => void }) {
  const del = useMut(() => api(`/events/${e.id}`, { method: "DELETE" }), keys);
  const addPhotos = useMut((pics: Pic[]) => api(`/events/${e.id}/pictures`, { body: { pictureIds: pics.map((p) => p.id) } }), keys);
  const d = new Date(e.date);
  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="relative">
        {e.pictures.length ? (
          <Gallery pictures={e.pictures} alt={e.title} cover />
        ) : (
          <div className="flex h-56 items-center justify-center bg-gradient-to-br from-brand-500 to-brand-900 px-8 text-center text-2xl font-semibold text-white sm:h-72">{e.title}</div>
        )}
        <div className="pointer-events-none absolute left-4 top-4 flex h-16 w-16 flex-col items-center justify-center rounded-xl bg-white leading-none text-brand-800 shadow-lift">
          <span className="text-xs font-semibold">{d.toLocaleDateString(LOCALE, { month: "short", timeZone: "UTC" })}</span>
          <span className="mt-1 text-2xl font-semibold tabular-nums">{d.toLocaleDateString(LOCALE, { day: "numeric", timeZone: "UTC" })}</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h2 className="text-lg font-semibold text-slate-900">{e.title}</h2>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            {fmtDay(e.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            {timeRange(e) && `, ${timeRange(e)}`}
          </span>
          {e.location && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" /> {e.location}
            </span>
          )}
        </div>

        {e.description && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">{e.description}</p>}

        {(isAdmin || e.schools.length > 0 || e.instructors.length > 0) && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <PeopleList icon={<Building2 className="h-3.5 w-3.5" />} title={`Schools (${e.schools.length})`} empty="No schools invited">
              {e.schools.map((s) => (
                <span key={s.id} className="inline-flex items-center gap-1" title={s.contactEmail ? `Contact: ${s.contactName || ""} ${s.contactEmail}` : "No contact email: this school can't get reminders"}>
                  <Badge tone={s.contactEmail ? "blue" : "amber"}>{s.name}</Badge>
                </span>
              ))}
            </PeopleList>
            <PeopleList icon={<Users className="h-3.5 w-3.5" />} title={`Instructors (${e.instructors.length})`} empty="No instructors invited">
              {e.instructors.map((u) => (
                <Badge key={u.id} tone={u.active ? "slate" : "amber"}>
                  {u.name}
                </Badge>
              ))}
            </PeopleList>
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
          <AddPictures onAdded={(pics) => addPhotos.mutate(pics)} />
          {isAdmin && (
            <>
              {!past && (
                <Button size="sm" onClick={onRemind}>
                  <BellRing className="h-3.5 w-3.5" /> Send reminder
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={onEdit}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
              <ConfirmDelete onConfirm={() => del.mutate()} loading={del.isPending} />
            </>
          )}
        </div>

        {isAdmin && (
          <p className="mt-3 text-xs text-slate-500">
            {e.lastReminderAt ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Last reminder sent {new Date(e.lastReminderAt).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" })}
              </span>
            ) : (
              "No reminder sent yet."
            )}
            {e.forEveryone ? " All members can see this." : " Only chosen people can see this."}
            {e.createdBy && ` Created by ${e.createdBy.name}.`}
          </p>
        )}
        <ErrorBox error={del.error || addPhotos.error} />
      </div>
    </Card>
  );
}

function PeopleList({ icon, title, empty, children }: { icon: ReactNode; title: string; empty: string; children: ReactNode[] }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
        {icon} {title}
      </div>
      {children.length ? <div className="flex flex-wrap gap-1.5">{children}</div> : <p className="text-sm text-slate-400">{empty}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Create / edit

function EventForm({ event, onClose }: { event: EventItem | null; onClose: () => void }) {
  const schools = useApi<School[]>(["schools"], "/schools");
  const staff = useApi<{ id: string; name: string; role: string }[]>(["instructors"], "/instructors");
  const [f, setF] = useState({
    title: event?.title ?? "",
    date: event ? toDateInput(event.date) : "",
    startTime: event?.startTime ?? "",
    endTime: event?.endTime ?? "",
    location: event?.location ?? "",
    description: event?.description ?? "",
    forEveryone: event ? !!event.forEveryone : true,
    schoolIds: event?.schools.map((s) => s.id) ?? [],
    instructorIds: event?.instructors.map((u) => u.id) ?? [],
  });
  const [pictures, setPictures] = useState<Pic[]>(event?.pictures ?? []);
  const save = useMut(
    () => api(event ? `/events/${event.id}` : "/events", { method: event ? "PUT" : "POST", body: { ...f, pictureIds: pictures.map((p) => p.id) } }),
    keys,
    onClose,
  );
  const toggle = (k: "schoolIds" | "instructorIds", id: string) =>
    setF((p) => ({ ...p, [k]: p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id] }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  // Show active schools, plus any inactive ones already on this event.
  const schoolOptions = (schools.data ?? []).filter((s) => s.active || f.schoolIds.includes(s.id));

  return (
    <Modal open onClose={onClose} title={event ? "Edit event" : "New event"} wide>
      <form onSubmit={submit} className="space-y-5">
        <ErrorBox error={save.error} />
        <Field label="Title">
          <Input required autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Inter-school Robotics Challenge" />
        </Field>
        <PictureEditor pictures={pictures} onChange={setPictures} hint="Flyers, photos and project pictures. The first one is the cover." />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date">
            <Input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Starts (optional)">
            <Input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
          </Field>
          <Field label="Ends (optional)">
            <Input type="time" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
          </Field>
        </div>
        <Field label="Location">
          <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. BeSTEM Innovation Lab, East Legon" />
        </Field>
        <Field label="Details" hint="Included in reminder emails: what to bring, who should come, and so on.">
          <Textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>

        <Field label="Who can see this event" hint={f.forEveryone ? "Every member of staff. The people you pick below are the ones taking part." : "Only administrators and the staff you pick below."}>
          <Select value={f.forEveryone ? "all" : "picked"} onChange={(e) => setF({ ...f, forEveryone: e.target.value === "all" })}>
            <option value="all">All members</option>
            <option value="picked">Only people I choose</option>
          </Select>
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Picker
            title="Schools"
            loading={schools.isLoading}
            items={schoolOptions.map((s) => ({ id: s.id, label: s.name, note: s.contactEmail ? s.contactName || s.contactEmail : "No contact email", warn: !s.contactEmail }))}
            selected={f.schoolIds}
            onToggle={(id) => toggle("schoolIds", id)}
            onAll={(ids) => setF({ ...f, schoolIds: ids })}
          />
          <Picker
            title="Instructors & staff"
            loading={staff.isLoading}
            items={(staff.data ?? []).map((u) => ({ id: u.id, label: u.name, note: u.role === "ADMIN" ? "Admin" : undefined }))}
            selected={f.instructorIds}
            onToggle={(id) => toggle("instructorIds", id)}
            onAll={(ids) => setF({ ...f, instructorIds: ids })}
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            {event ? "Save changes" : "Create event"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Picker({
  title,
  items,
  selected,
  loading,
  onToggle,
  onAll,
}: {
  title: string;
  items: { id: string; label: string; note?: string; warn?: boolean }[];
  selected: string[];
  loading?: boolean;
  onToggle: (id: string) => void;
  onAll: (ids: string[]) => void;
}) {
  const all = items.length > 0 && items.every((i) => selected.includes(i.id));
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">
          {title} <span className="font-normal text-slate-400">({selected.length} selected)</span>
        </span>
        {items.length > 1 && (
          <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => onAll(all ? [] : items.map((i) => i.id))}>
            {all ? "Clear" : "Select all"}
          </button>
        )}
      </div>
      <div className="scrollbar-thin max-h-56 overflow-y-auto rounded-lg ring-1 ring-inset ring-slate-200">
        {loading ? (
          <p className="p-3 text-sm text-slate-400">Loading…</p>
        ) : !items.length ? (
          <p className="p-3 text-sm text-slate-400">Nothing to choose from yet.</p>
        ) : (
          items.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-sm last:border-0 hover:bg-slate-50">
              <input type="checkbox" checked={selected.includes(i.id)} onChange={() => onToggle(i.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-slate-800">{i.label}</span>
                {i.note && <span className={cx("block truncate text-xs", i.warn ? "text-amber-700" : "text-slate-500")}>{i.note}</span>}
              </span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Reminder

function RemindDialog({ event: e, onClose }: { event: EventItem; onClose: () => void }) {
  const withEmail = e.schools.filter((s) => s.contactEmail);
  const noEmail = e.schools.filter((s) => !s.contactEmail);
  const activeStaff = e.instructors.filter((u) => u.active);
  const [toSchools, setToSchools] = useState(withEmail.length > 0);
  const [toInstructors, setToInstructors] = useState(activeStaff.length > 0);
  const [message, setMessage] = useState("");
  const send = useMut(() => api<ReminderResult>(`/events/${e.id}/remind`, { body: { schools: toSchools, instructors: toInstructors, message } }), keys);
  const count = (toSchools ? withEmail.length : 0) + (toInstructors ? activeStaff.length : 0);

  if (send.data) {
    const { sent, skipped } = send.data;
    return (
      <Modal open onClose={onClose} title="Reminder sent">
        <div className="space-y-4 text-sm">
          <p className="flex items-center gap-2 font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> {sent.length} reminder{sent.length === 1 ? "" : "s"} sent for {e.title}.
          </p>
          {sent.some((s) => s.status === "LOGGED") && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-inset ring-amber-200">
              Email isn't set up on the server yet, so these were logged instead of delivered. See Grading &amp; settings.
            </p>
          )}
          {sent.length > 0 && (
            <ul className="space-y-1 text-slate-700">
              {sent.map((s) => (
                <li key={s.name + s.to}>
                  {s.name} <span className="text-slate-400">· {s.to}</span>
                </li>
              ))}
            </ul>
          )}
          {skipped.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 font-medium text-amber-800">
                <AlertTriangle className="h-4 w-4" /> Not sent ({skipped.length})
              </p>
              <ul className="space-y-1 text-slate-700">
                {skipped.map((s) => (
                  <li key={s.name}>
                    {s.name} <span className="text-slate-500">· {s.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={`Send reminder: ${e.title}`}>
      <div className="space-y-5">
        <ErrorBox error={send.error} />
        <p className="text-sm text-slate-600">
          An email goes out now with the event's date, time, place and details.
          {e.lastReminderAt && ` A reminder was last sent ${new Date(e.lastReminderAt).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" })}.`}
        </p>

        <div className="space-y-2">
          <Choice checked={toSchools} onChange={setToSchools} disabled={!withEmail.length} title={`School contacts (${withEmail.length})`}>
            {withEmail.length ? withEmail.map((s) => s.contactName || s.name).join(", ") : "No invited school has a contact email."}
            {noEmail.length > 0 && (
              <span className="mt-1 block text-amber-700">
                Missing a contact email: {noEmail.map((s) => s.name).join(", ")}. Add one on the school's page.
              </span>
            )}
          </Choice>
          <Choice checked={toInstructors} onChange={setToInstructors} disabled={!activeStaff.length} title={`Instructors (${activeStaff.length})`}>
            {activeStaff.length ? activeStaff.map((u) => u.name).join(", ") : "No active instructors invited."}
          </Choice>
        </div>

        <Field label="Add a note (optional)" hint="Added to the email, e.g. arrival time or what to bring. Schools can reply to you directly.">
          <Textarea value={message} onChange={(ev) => setMessage(ev.target.value)} placeholder="e.g. Please arrive by 9:30 for registration." />
        </Field>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => send.mutate()} loading={send.isPending} disabled={count === 0}>
            <Send className="h-4 w-4" /> Send to {count} {count === 1 ? "person" : "people"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Choice({ checked, onChange, disabled, title, children }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title: string; children: ReactNode }) {
  return (
    <label
      className={cx(
        "flex gap-3 rounded-lg p-3 ring-1 ring-inset transition",
        disabled ? "cursor-not-allowed opacity-60 ring-slate-200" : "cursor-pointer",
        checked && !disabled ? "bg-brand-50/60 ring-brand-200" : "ring-slate-200 hover:bg-slate-50",
      )}
    >
      <input type="checkbox" className="mt-0.5" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 text-sm">
        <span className="block font-medium text-slate-800">{title}</span>
        <span className="block text-slate-500">{children}</span>
      </span>
    </label>
  );
}
