import { School as SchoolIcon } from "lucide-react";
import { useRef, useState } from "react";
import { ApiError, type School } from "../lib/api";
import { useApi } from "../lib/hooks";
import { Button, ErrorBox, cx } from "./ui";

/** A school's crest. Looks the school up in the list every page shares, so callers only need its id. */
export function SchoolLogo({ id, className }: { id: string | undefined; className?: string }) {
  const { data } = useApi<School[]>(["schools"], "/schools");
  return <Crest src={data?.find((s) => s.id === id)?.logo} className={className} />;
}

function Crest({ src, className = "h-12 w-12" }: { src: string | null | undefined; className?: string }) {
  // Decorative: the school's name is always written beside it.
  return src ? (
    <img src={src} alt="" className={cx("shrink-0 object-contain", className)} />
  ) : (
    <span aria-hidden className={cx("flex shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600", className)}>
      <SchoolIcon className="h-1/2 w-1/2" />
    </span>
  );
}

/** Shrinks the chosen picture to a small crest that is saved with the school. */
async function toLogo(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ApiError(400, `“${file.name}” isn't a picture this browser can open. Use a JPG or PNG.`);
  });
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.9); // Safari gives a PNG here, which is fine too
}

export function LogoPicker({ value, onChange }: { value: string | null; onChange: (logo: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Crest src={value} className="h-20 w-20" />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}>
          {value ? "Change logo" : "Add logo"}
        </Button>
        {value && (
          <Button type="button" size="sm" variant="secondary" onClick={() => onChange(null)}>
            Remove logo
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="School logo"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          setError(null);
          if (file) toLogo(file).then(onChange, setError);
        }}
      />
      <ErrorBox error={error} />
    </div>
  );
}
