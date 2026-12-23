import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ChevronRight, Clock, Paperclip, Pencil, Plus } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Lesson, type Level, type Module, type Program } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Textarea } from "../components/ui";
import { ProgramFormModal } from "./ProgramsPage";
import { LessonFiles } from "../components/LessonFiles";

type Kind = "level" | "module" | "lesson";
type Editing =
  | { kind: "level"; parentId: string; item?: Level }
  | { kind: "module"; parentId: string; item?: Module }
  | { kind: "lesson"; parentId: string; item?: Lesson }
  | null;

export default function ProgramEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { data: program, isLoading, error } = useApi<Program>(["program", id], `/programs/${id}`);
  const [editing, setEditing] = useState<Editing>(null);
  const [editingProgram, setEditingProgram] = useState(false);
  const [viewLesson, setViewLesson] = useState<Lesson | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const reorder = useMut((v: { kind: Kind; ids: string[] }) => api("/reorder", { body: v }), [["program", id]]);
  const remove = useMut((v: { kind: Kind; id: string }) => api(`/${v.kind}s/${v.id}`, { method: "DELETE" }), [["program", id], ["programs"]]);
  const removeProgram = useMut(() => api(`/programs/${id}`, { method: "DELETE" }), [["programs"]], () => navigate("/curriculum"));

  if (isLoading) return <Loading />;
  if (error || !program) return <ErrorBox error={error} />;

  const move = <T extends { id: string }>(kind: Kind, list: T[], index: number, dir: -1 | 1) => {
    const ids = list.map((x) => x.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    reorder.mutate({ kind, ids });
  };

  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));

  return (
    <>
      <Link to="/curriculum" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> All programs
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {program.name} {program.published ? <Badge tone="green">On website</Badge> : <Badge>Draft</Badge>}
          </span>
        }
        subtitle={program.description}
        actions={
          isAdmin && (
            <>
              <Button variant="secondary" onClick={() => setEditingProgram(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              <ConfirmDelete label="Delete program" onConfirm={() => removeProgram.mutate()} loading={removeProgram.isPending} />
            </>
          )
        }
      />
      <ErrorBox error={reorder.error ?? remove.error ?? removeProgram.error} />

      <div className="space-y-5">
        {program.levels.length === 0 && <Empty title="No levels yet">{isAdmin && "Add a level such as “Foundation” to begin."}</Empty>}
        {program.levels.map((level, li) => (
          <Card key={level.id}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-50 to-white px-5 py-4">
              <button className="flex items-start gap-2 text-left" onClick={() => toggle(level.id)}>
                {collapsed[level.id] ? <ChevronRight className="mt-1 h-4 w-4" /> : <ChevronDown className="mt-1 h-4 w-4" />}
                <span>
                  <span className="text-lg font-semibold text-slate-900">{level.name}</span>
                  <span className="block text-sm text-slate-500">
                    {[level.ageGroup, `${level.durationWeeks} weeks`, `${level.modules.length} modules`, `${level._count?.classes ?? 0} classes`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {level.description && <span className="mt-1 block text-sm text-slate-600">{level.description}</span>}
                </span>
              </button>
              {isAdmin && (
                <RowActions
                  onUp={li > 0 ? () => move("level", program.levels, li, -1) : undefined}
                  onDown={li < program.levels.length - 1 ? () => move("level", program.levels, li, 1) : undefined}
                  onEdit={() => setEditing({ kind: "level", parentId: program.id, item: level })}
                  onDelete={() => remove.mutate({ kind: "level", id: level.id })}
                />
              )}
            </div>

            {!collapsed[level.id] && (
              <div className="space-y-3 p-5">
                {level.modules.map((mod, mi) => (
                  <div key={mod.id} className="rounded-md border border-slate-200">
                    <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                      <button className="flex items-start gap-2 text-left" onClick={() => toggle(mod.id)}>
                        {collapsed[mod.id] ? <ChevronRight className="mt-0.5 h-4 w-4" /> : <ChevronDown className="mt-0.5 h-4 w-4" />}
                        <span>
                          <span className="font-medium text-slate-900">{mod.name}</span>{" "}
                          <Badge tone="blue">
                            Weeks {mod.startWeek}
                            {mod.endWeek !== mod.startWeek && `–${mod.endWeek}`}
                          </Badge>
                          {mod.description && <span className="block text-sm text-slate-500">{mod.description}</span>}
                        </span>
                      </button>
                      {isAdmin && (
                        <RowActions
                          onUp={mi > 0 ? () => move("module", level.modules, mi, -1) : undefined}
                          onDown={mi < level.modules.length - 1 ? () => move("module", level.modules, mi, 1) : undefined}
                          onEdit={() => setEditing({ kind: "module", parentId: level.id, item: mod })}
                          onDelete={() => remove.mutate({ kind: "module", id: mod.id })}
                        />
                      )}
                    </div>
                    {!collapsed[mod.id] && (
                      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2">
                        {mod.lessons.length === 0 && <p className="py-2 text-sm text-slate-400">No lessons yet.</p>}
                        <ol className="divide-y divide-slate-100">
                          {mod.lessons.map((lesson, i) => (
                            <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                              <button className="flex min-w-0 items-center gap-3 text-left" onClick={() => setViewLesson(lesson)}>
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-medium text-slate-500 ring-1 ring-slate-200">
                                  {i + 1}
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate text-sm text-slate-800 hover:text-brand-700">{lesson.title}</span>
                                  <span className="flex items-center gap-1 text-xs text-slate-400">
                                    <Clock className="h-3 w-3" /> {lesson.durationMinutes} min
                                    {lesson.objectives && " · has objectives"}
                                    {!!lesson.files?.length && (
                                      <span className="ml-1 inline-flex items-center gap-0.5 text-brand-600">
                                        · <Paperclip className="h-3 w-3" /> {lesson.files.length} file{lesson.files.length === 1 ? "" : "s"}
                                      </span>
                                    )}
                                  </span>
                                </span>
                              </button>
                              {isAdmin && (
                                <RowActions
                                  onUp={i > 0 ? () => move("lesson", mod.lessons, i, -1) : undefined}
                                  onDown={i < mod.lessons.length - 1 ? () => move("lesson", mod.lessons, i, 1) : undefined}
                                  onEdit={() => setEditing({ kind: "lesson", parentId: mod.id, item: lesson })}
                                  onDelete={() => remove.mutate({ kind: "lesson", id: lesson.id })}
                                />
                              )}
                            </li>
                          ))}
                        </ol>
                        {isAdmin && (
                          <Button variant="ghost" size="sm" className="my-1" onClick={() => setEditing({ kind: "lesson", parentId: mod.id })}>
                            <Plus className="h-3.5 w-3.5" /> Add lesson
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {isAdmin && (
                  <Button variant="secondary" size="sm" onClick={() => setEditing({ kind: "module", parentId: level.id })}>
                    <Plus className="h-3.5 w-3.5" /> Add module
                  </Button>
                )}
              </div>
            )}
          </Card>
        ))}
        {isAdmin && (
          <Button onClick={() => setEditing({ kind: "level", parentId: program.id })}>
            <Plus className="h-4 w-4" /> Add level
          </Button>
        )}
      </div>

      {editing && <EditModal key={`${editing.kind}-${editing.item?.id ?? "new"}`} editing={editing} programId={program.id} onClose={() => setEditing(null)} />}
      {editingProgram && <ProgramFormModal open program={program} onClose={() => setEditingProgram(false)} />}
      <LessonViewModal lesson={viewLesson} onClose={() => setViewLesson(null)} />
    </>
  );
}

function RowActions({ onUp, onDown, onEdit, onDelete }: { onUp?: () => void; onDown?: () => void; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <IconBtn label="Move up" onClick={onUp}>
        <ArrowUp className="h-4 w-4" />
      </IconBtn>
      <IconBtn label="Move down" onClick={onDown}>
        <ArrowDown className="h-4 w-4" />
      </IconBtn>
      <IconBtn label="Edit" onClick={onEdit}>
        <Pencil className="h-4 w-4" />
      </IconBtn>
      <ConfirmDelete onConfirm={onDelete} />
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={!onClick}
      onClick={onClick}
      className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-25 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function LessonViewModal({ lesson, onClose }: { lesson: Lesson | null; onClose: () => void }) {
  const { isAdmin } = useAuth();
  if (!lesson) return null;
  const section = (title: string, body: string) =>
    body ? (
      <div>
        <h3 className="mb-1 text-sm font-semibold text-slate-700">{title}</h3>
        <p className="whitespace-pre-wrap text-sm text-slate-600">{body}</p>
      </div>
    ) : null;
  return (
    <Modal open onClose={onClose} title={lesson.title} wide>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">{lesson.durationMinutes} minutes</p>
        {section("Learning objectives", lesson.objectives)}
        {section("Activities", lesson.activities)}
        {section("Materials & resources", lesson.materials)}
        {!lesson.objectives && !lesson.activities && !lesson.materials && <p className="text-sm text-slate-400">No lesson plan details yet.</p>}
        <div className="border-t border-slate-100 pt-4">
          <LessonFiles lessonId={lesson.id} canEdit={isAdmin} />
        </div>
      </div>
    </Modal>
  );
}

function EditModal({ editing, programId, onClose }: { editing: NonNullable<Editing>; programId: string; onClose: () => void }) {
  const item = editing.item as Partial<Level & Module & Lesson> | undefined;
  const [f, setF] = useState({
    name: item?.name ?? "",
    title: item?.title ?? "",
    description: item?.description ?? "",
    ageGroup: item?.ageGroup ?? "",
    durationWeeks: item?.durationWeeks ?? 12,
    startWeek: item?.startWeek ?? 1,
    endWeek: item?.endWeek ?? 1,
    objectives: item?.objectives ?? "",
    activities: item?.activities ?? "",
    materials: item?.materials ?? "",
    durationMinutes: item?.durationMinutes ?? 60,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const body = () => {
    switch (editing.kind) {
      case "level":
        return { name: f.name, description: f.description, ageGroup: f.ageGroup, durationWeeks: Number(f.durationWeeks), programId: editing.parentId };
      case "module":
        return { name: f.name, description: f.description, startWeek: Number(f.startWeek), endWeek: Number(f.endWeek), levelId: editing.parentId };
      case "lesson":
        return {
          title: f.title,
          objectives: f.objectives,
          activities: f.activities,
          materials: f.materials,
          durationMinutes: Number(f.durationMinutes),
          moduleId: editing.parentId,
        };
    }
  };

  const save = useMut(
    () => {
      const b = body();
      if (editing.item) {
        // Parent id isn't editable; drop it from PATCH bodies.
        const { programId: _p, levelId: _l, moduleId: _m, ...rest } = b as Record<string, unknown>;
        return api(`/${editing.kind}s/${editing.item.id}`, { method: "PATCH", body: rest });
      }
      return api(`/${editing.kind}s`, { body: b });
    },
    [["program", programId], ["programs"]],
    onClose,
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const noun = editing.kind[0].toUpperCase() + editing.kind.slice(1);

  return (
    <Modal open onClose={onClose} title={`${editing.item ? "Edit" : "New"} ${editing.kind}`} wide={editing.kind === "lesson"}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        {editing.kind === "lesson" ? (
          <>
            <Field label="Lesson title">
              <Input required value={f.title} onChange={set("title")} />
            </Field>
            <Field label="Duration (minutes)" className="max-w-[12rem]">
              <Input type="number" min={5} max={600} value={f.durationMinutes} onChange={set("durationMinutes")} />
            </Field>
            <Field label="Learning objectives" hint="What students should be able to do by the end.">
              <Textarea rows={4} value={f.objectives} onChange={set("objectives")} />
            </Field>
            <Field label="Activities" hint="Step-by-step plan for the session.">
              <Textarea rows={5} value={f.activities} onChange={set("activities")} />
            </Field>
            <Field label="Materials & resources" hint="Kits, worksheets, links, equipment.">
              <Textarea rows={3} value={f.materials} onChange={set("materials")} />
            </Field>
          </>
        ) : (
          <>
            <Field label={`${noun} name`}>
              <Input required value={f.name} onChange={set("name")} />
            </Field>
            <Field label="Description">
              <Textarea value={f.description} onChange={set("description")} />
            </Field>
            {editing.kind === "level" && (
              <div className="grid grid-cols-2 gap-4">
                <Field label="Age group">
                  <Input value={f.ageGroup} onChange={set("ageGroup")} placeholder="e.g. 8–11 years" />
                </Field>
                <Field label="Duration (weeks)">
                  <Input type="number" min={1} value={f.durationWeeks} onChange={set("durationWeeks")} />
                </Field>
              </div>
            )}
            {editing.kind === "module" && (
              <div className="grid grid-cols-2 gap-4">
                <Field label="Start week">
                  <Input type="number" min={1} value={f.startWeek} onChange={set("startWeek")} />
                </Field>
                <Field label="End week">
                  <Input type="number" min={1} value={f.endWeek} onChange={set("endWeek")} />
                </Field>
              </div>
            )}
          </>
        )}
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
