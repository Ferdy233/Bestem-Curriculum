import { Download, Eye, Pencil, File as FileIcon, FileImage, FileSpreadsheet, FileText, FileVideo, Paperclip, Presentation, UploadCloud } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { LOCALE, api, canView, fmtSize, openFile, uploadLessonFiles, type FileStorage, type LessonFile } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { Button, ConfirmDelete, ErrorBox, Input, cx } from "./ui";

const ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.odp,.ods,.csv,.txt,.png,.jpg,.jpeg,.gif,.webp,.mp3,.mp4,.zip,.sb3,.ino,.py";

function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return FileImage;
  if (["ppt", "pptx", "odp"].includes(ext)) return Presentation;
  if (["xls", "xlsx", "ods", "csv"].includes(ext)) return FileSpreadsheet;
  if (["mp4", "mp3"].includes(ext)) return FileVideo;
  if (["pdf", "doc", "docx", "odt", "txt"].includes(ext)) return FileText;
  return FileIcon;
}

/** Files attached to a lesson. Everyone can open them; admins can also upload, rename and delete. */
export function LessonFiles({ lessonId, canEdit }: { lessonId: string; canEdit: boolean }) {
  const key = ["lesson-files", lessonId];
  const { data, isLoading, error } = useApi<LessonFile[]>(key, `/lessons/${lessonId}/files`);
  // The program outline shows a file count per lesson, so refresh it too.
  const refresh = [key, ["program"]];
  const storage = useApi<FileStorage>(["file-storage"], "/files/storage");
  const upload = useMut(async (files: File[]) => {
    const s = storage.data ?? (await api<FileStorage>("/files/storage"));
    return uploadLessonFiles(lessonId, files, s);
  }, refresh);
  const remove = useMut((id: string) => api(`/files/${id}`, { method: "DELETE" }), refresh);
  const rename = useMut((v: { id: string; name: string }) => api(`/files/${v.id}`, { method: "PATCH", body: { name: v.name } }), refresh, () => setRenaming(null));
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [openError, setOpenError] = useState<unknown>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const send = (list: FileList | null) => {
    if (list?.length) upload.mutate(Array.from(list));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    send(e.dataTransfer.files);
  };
  const open = (f: LessonFile, mode: "view" | "download") => {
    setOpenError(null);
    openFile(f, mode, storage.data?.mode).catch(setOpenError);
  };

  return (
    <div>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
        <Paperclip className="h-4 w-4 text-slate-400" /> Files{data?.length ? ` (${data.length})` : ""}
      </h3>
      <div className="space-y-3">
        <ErrorBox error={error || upload.error || remove.error || rename.error || openError} />

        {isLoading ? (
          <p className="text-sm text-slate-400">Loading files…</p>
        ) : data?.length ? (
          <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-inset ring-slate-200">
            {data.map((f) => {
              const Icon = iconFor(f.name);
              return (
                <li key={f.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    {renaming?.id === f.id ? (
                      <form
                        className="flex gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          rename.mutate(renaming);
                        }}
                      >
                        <Input aria-label="File name" required autoFocus maxLength={200} value={renaming.name} onChange={(e) => setRenaming({ id: f.id, name: e.target.value })} />
                        <Button type="submit" size="sm" loading={rename.isPending}>
                          Save
                        </Button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => open(f, canView(f.name) ? "view" : "download")}
                        className="block max-w-full truncate text-left text-sm font-medium text-slate-800 hover:text-brand-700 hover:underline"
                      >
                        {f.name}
                      </button>
                    )}
                    <span className="block text-xs text-slate-500">
                      {fmtSize(f.size)} · added {new Date(f.createdAt).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" })}
                      {f.uploadedBy && ` by ${f.uploadedBy.name}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    {canView(f.name) && (
                      <button type="button" title="Open" aria-label={`Open ${f.name}`} onClick={() => open(f, "view")} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                        <Eye className="h-4 w-4" />
                      </button>
                    )}
                    <button type="button" title="Download" aria-label={`Download ${f.name}`} onClick={() => open(f, "download")} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                      <Download className="h-4 w-4" />
                    </button>
                    {canEdit && (
                      <button type="button" title="Rename" aria-label={`Rename ${f.name}`} onClick={() => setRenaming({ id: f.id, name: f.name })} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {canEdit && <ConfirmDelete onConfirm={() => remove.mutate(f.id)} loading={remove.isPending && remove.variables === f.id} />}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          !canEdit && <p className="text-sm text-slate-400">No files for this lesson yet.</p>
        )}

        {canEdit && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cx(
              "flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-5 text-center transition",
              dragging ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-slate-50/60",
            )}
          >
            <UploadCloud className={cx("h-6 w-6", dragging ? "text-brand-500" : "text-slate-400")} />
            <p className="text-sm text-slate-600">
              {upload.isPending ? (
                "Uploading…"
              ) : (
                <>
                  Drag files here, or{" "}
                  <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => input.current?.click()}>
                    choose files
                  </button>
                </>
              )}
            </p>
            <p className="text-xs text-slate-400">Lesson plans, slides, worksheets, images or videos · up to {storage.data?.maxMb ?? 25} MB each</p>
            <input
              ref={input}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                send(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
