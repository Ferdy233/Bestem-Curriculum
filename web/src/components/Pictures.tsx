import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ImagePlus, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pictureUrl, uploadPicture, type Pic } from "../lib/api";
import { useMut } from "../lib/hooks";
import { Button, ErrorBox, cx } from "./ui";

/** Pictures need a sign-in, which a plain <img src> can't send, so each is fetched once and kept until the tab closes. */
export function Picture({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const { data, isError } = useQuery({ queryKey: ["picture", id], queryFn: () => pictureUrl(id), staleTime: Infinity, gcTime: Infinity });
  if (!data) return <span role="img" aria-label={isError ? `${alt} (couldn't be loaded)` : alt} className={cx("block bg-slate-100", !isError && "animate-pulse", className)} />;
  return <img src={data} alt={alt} className={className} />;
}

/** Cover style: one large picture with a strip of the others below. Otherwise a grid. Tapping one opens it full size. */
export function Gallery({ pictures, alt, cover }: { pictures: Pic[]; alt: string; cover?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!pictures.length) return null;
  const tile = (p: Pic, i: number, className: string) => (
    <button key={p.id} type="button" onClick={() => setOpen(i)} aria-label={`Open picture ${i + 1} of ${pictures.length}`} className={cx("relative block overflow-hidden bg-slate-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand-400", className)}>
      {cover && i === 0 ? (
        // The whole flyer stays readable, with a blurred copy filling the space around it.
        <>
          <Picture id={p.id} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl" />
          <Picture id={p.id} alt={alt} className="relative h-full w-full object-contain" />
        </>
      ) : (
        <Picture id={p.id} alt={`${alt}, picture ${i + 1}`} className="h-full w-full object-cover" />
      )}
      {i === shown - 1 && pictures.length > shown && (
        <span className="absolute inset-0 flex items-center justify-center bg-slate-900/60 text-xl font-semibold text-white">+{pictures.length - shown}</span>
      )}
    </button>
  );
  const shown = cover ? 5 : 4;
  return (
    <>
      {cover ? (
        <div>
          {tile(pictures[0]!, 0, "h-64 w-full sm:h-80")}
          {pictures.length > 1 && <div className="mt-1 grid grid-cols-4 gap-1">{pictures.slice(1, shown).map((p, i) => tile(p, i + 1, "h-20 sm:h-24"))}</div>}
        </div>
      ) : (
        <div className={cx("grid gap-1 overflow-hidden rounded-xl", pictures.length > 1 && "grid-cols-2")}>
          {pictures.slice(0, shown).map((p, i) => tile(p, i, pictures.length === 1 ? "max-h-[32rem]" : cx("h-44 sm:h-60", pictures.length === 3 && i === 0 && "col-span-2")))}
        </div>
      )}
      {open !== null && <Lightbox pictures={pictures} alt={alt} at={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

function Lightbox({ pictures, alt, at, onMove, onClose }: { pictures: Pic[]; alt: string; at: number; onMove: (i: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const step = (n: number) => onMove((at + n + pictures.length) % pictures.length);
  // The native dialog handles focus, Escape and everything behind it.
  useEffect(() => box.current?.showModal(), []);
  const arrow = "absolute top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-3 text-slate-900 hover:bg-white";
  return (
    <dialog
      ref={box}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => (e.key === "ArrowLeft" ? step(-1) : e.key === "ArrowRight" && step(1))}
      aria-label={alt}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-4 backdrop:bg-slate-950/90"
    >
      <div className="pointer-events-none flex h-full items-center justify-center">
        <Picture id={pictures[at]!.id} alt={`${alt}, picture ${at + 1} of ${pictures.length}`} className="max-h-full max-w-full rounded-lg object-contain" />
      </div>
      {pictures.length > 1 && (
        <>
          <button type="button" aria-label="Previous picture" onClick={() => step(-1)} className={cx(arrow, "left-4")}>
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button type="button" aria-label="Next picture" onClick={() => step(1)} className={cx(arrow, "right-4")}>
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}
      <button type="button" aria-label="Close" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/90 p-3 text-slate-900 hover:bg-white">
        <X className="h-5 w-5" />
      </button>
    </dialog>
  );
}

export function AddPictures({ onAdded, label = "Add pictures" }: { onAdded: (pics: Pic[]) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const add = useMut(
    async (files: File[]) => {
      const done: Pic[] = [];
      try {
        for (const f of files) done.push(await uploadPicture(f)); // one at a time: kinder to a phone connection
      } finally {
        if (done.length) onAdded(done); // keep the ones that made it
      }
    },
    [],
  );
  return (
    <>
      <Button type="button" size="sm" variant="secondary" loading={add.isPending} onClick={() => input.current?.click()}>
        <ImagePlus className="h-4 w-4" /> {add.isPending ? "Uploading…" : label}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          if (e.target.files?.length) add.mutate(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
      {add.error && (
        <div className="basis-full">
          <ErrorBox error={add.error} />
        </div>
      )}
    </>
  );
}

/** Choose, remove and pick the first of the pictures on something that is still being edited. */
export function PictureEditor({ pictures, onChange, hint }: { pictures: Pic[]; onChange: (f: (now: Pic[]) => Pic[]) => void; hint?: string }) {
  return (
    <div>
      {pictures.length > 0 && (
        <ul className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {pictures.map((p, i) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg ring-1 ring-slate-200">
              <Picture id={p.id} alt={`Picture ${i + 1}`} className="h-full w-full object-cover" />
              <button type="button" aria-label={`Remove picture ${i + 1}`} onClick={() => onChange((now) => now.filter((x) => x.id !== p.id))} className="absolute right-1 top-1 rounded-full bg-white p-1.5 text-slate-800 shadow-lift hover:text-red-700">
                <X className="h-4 w-4" />
              </button>
              {i > 0 && (
                <button type="button" aria-label={`Put picture ${i + 1} first`} title="Put first" onClick={() => onChange((now) => [p, ...now.filter((x) => x.id !== p.id)])} className="absolute left-1 top-1 rounded-full bg-white p-1.5 text-slate-800 shadow-lift hover:text-brand-700">
                  <Star className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <AddPictures onAdded={(pics) => onChange((now) => [...now, ...pics])} />
        {hint && <span className="text-xs text-slate-500">{hint}</span>}
      </div>
    </div>
  );
}
