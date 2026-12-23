import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Request, Response } from "express";
import { Router } from "express";
import multer from "multer";
import { del, get, head, issueSignedToken, presignUrl, put } from "@vercel/blob";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin } from "../lib.js";

/**
 * Files attached to lessons (lesson plans, slides, worksheets…). The database keeps the original name and type.
 *
 * Two storage modes:
 * - "blob" (on Vercel, when a Blob store is connected: BLOB_STORE_ID with Vercel OIDC, or BLOB_READ_WRITE_TOKEN):
 *   the browser uploads straight to Vercel Blob with a short-lived presigned link from this API, then registers
 *   the file. storedName is the blob URL.
 *   Blobs are private by default; opening one gets a signed link that expires after a few minutes.
 * - "disk" (local dev / a server with a disk): bytes are kept in UPLOAD_DIR under a random name and
 *   downloads go through the API.
 * Either way, only signed-in staff can get the files.
 */
export const filesRouter = Router();

const BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const BLOB_ACCESS: "public" | "private" = process.env.BLOB_ACCESS === "public" ? "public" : "private";
const isBlob = (storedName: string) => storedName.startsWith("https://");

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "uploads");
let diskReady = false;
if (!BLOB) {
  try {
    mkdirSync(UPLOAD_DIR, { recursive: true });
    diskReady = true;
  } catch {
    // e.g. a read-only disk on Vercel before a Blob store is connected. Everything else still works.
    console.warn(`Lesson file uploads are off: can't use ${UPLOAD_DIR}. Connect a Vercel Blob store (BLOB_READ_WRITE_TOKEN).`);
  }
}

const MAX_MB = Number(process.env.UPLOAD_MAX_MB || 25);
const MAX_FILES = 10;

/** Allowed types, by extension. HTML/SVG and anything executable are left out on purpose. */
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  odt: "application/vnd.oasis.opendocument.text",
  odp: "application/vnd.oasis.opendocument.presentation",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  csv: "text/csv",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  zip: "application/zip",
  sb3: "application/x.scratch.sb3",
  ino: "text/plain",
  py: "text/plain",
};
/** Types a browser can safely show in a tab instead of downloading. */
const VIEWABLE = new Set(["pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "mp3", "mp4"]);

const extOf = (name: string) => path.extname(name).slice(1).toLowerCase();

/** Browsers send non-ASCII file names as UTF-8, but the multipart parser can read them as Latin-1. */
const fixName = (n: string) => {
  if (/[^\u0000-\u00ff]/.test(n)) return n;
  const u = Buffer.from(n, "latin1").toString("utf8");
  return u.includes("\uFFFD") ? n : u;
};

const upload = multer({
  storage: multer.diskStorage({
    // A function, not a string: multer creates a string destination at start-up, which fails on a read-only disk.
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, `${randomUUID()}.${extOf(file.originalname)}`),
  }),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: MAX_FILES },
  fileFilter: (_req, file, cb) => {
    file.originalname = fixName(file.originalname);
    const ext = extOf(file.originalname);
    if (TYPES[ext]) return cb(null, true);
    cb(new HttpError(400, `“${file.originalname}” can't be uploaded. Allowed: ${Object.keys(TYPES).join(", ")}.`));
  },
});

function receive(req: Request, res: Response) {
  return new Promise<Express.Multer.File[]>((resolve, reject) =>
    upload.array("files", MAX_FILES)(req, res, (err: unknown) => {
      if (!err) return resolve((req.files as Express.Multer.File[]) ?? []);
      if (err instanceof multer.MulterError) {
        const msg =
          err.code === "LIMIT_FILE_SIZE"
            ? `Each file can be at most ${MAX_MB} MB.`
            : err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE"
              ? `Upload at most ${MAX_FILES} files at a time.`
              : err.message;
        return reject(new HttpError(400, msg));
      }
      reject(err);
    }),
  );
}

/** Deletes stored files (blobs or files on disk). Missing files are ignored. */
export async function removeStored(storedNames: string[]) {
  const blobs = storedNames.filter(isBlob);
  if (blobs.length) await del(blobs).catch((e) => console.error("Couldn't delete blobs:", e));
  await Promise.all(
    storedNames.filter((n) => !isBlob(n)).map((n) => unlink(path.join(UPLOAD_DIR, path.basename(n))).catch(() => undefined)),
  );
}

/** Stores a small file that came through this API. Returns its storedName. */
export async function storeBytes(folder: string, ext: string, mimeType: string, bytes: Buffer) {
  const name = `${randomUUID()}.${ext}`;
  if (BLOB) return (await put(`${folder}/${name}`, bytes, { access: BLOB_ACCESS, contentType: mimeType })).url;
  if (!diskReady) throw new HttpError(503, "File storage isn't set up on this server. Connect a Vercel Blob store to the project, then redeploy.");
  await writeFile(path.join(UPLOAD_DIR, name), bytes);
  return name;
}

/** Sends a stored file through this API, whichever way it is stored. */
export async function sendStored(res: Response, storedName: string) {
  const missing = () => !res.headersSent && res.status(404).json({ error: "The file is missing on the server" });
  if (!isBlob(storedName)) return res.sendFile(path.join(UPLOAD_DIR, path.basename(storedName)), (err) => void (err && missing()));
  const blob = await get(storedName, { access: BLOB_ACCESS });
  if (!blob?.stream) return missing();
  res.end(Buffer.from(await new globalThis.Response(blob.stream).arrayBuffer()));
}

/** Stored names of every file under the given lessons, for clean-up after a curriculum delete. */
export async function storedNamesWhere(where: Prisma.LessonFileWhereInput) {
  return (await prisma.lessonFile.findMany({ where, select: { storedName: true } })).map((f) => f.storedName);
}

export const fileSelect = { id: true, name: true, mimeType: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } } as const;

/** Tells the web app how to upload: straight to Vercel Blob, or as a form to this API. */
filesRouter.get("/files/storage", (_req, res) => {
  res.json({ mode: BLOB ? "blob" : "disk", access: BLOB_ACCESS, maxMb: MAX_MB, maxFiles: MAX_FILES });
});

/** Keeps a file name readable in the blob path, without anything that could change the path. */
const safeName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^\w.\-() ]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-120) || "file";

async function lessonOr404(id: string) {
  const lesson = await prisma.lesson.findUnique({ where: { id }, select: { id: true } });
  if (!lesson) throw new HttpError(404, "Lesson not found");
  return lesson;
}

/** Blob mode, step 1: check the file and choose where it goes. */
filesRouter.post(
  "/lessons/:id/files/upload-token",
  requireAdmin,
  h(async (req, res) => {
    if (!BLOB) throw new HttpError(400, "File storage isn't set up for direct uploads.");
    const body = z.object({ name: z.string().min(1).max(255), size: z.number().int().nonnegative() }).parse(req.body);
    const name = fixName(body.name);
    const ext = extOf(name);
    if (!TYPES[ext]) throw new HttpError(400, `“${name}” can't be uploaded. Allowed: ${Object.keys(TYPES).join(", ")}.`);
    if (body.size > MAX_MB * 1024 * 1024) throw new HttpError(400, `Each file can be at most ${MAX_MB} MB.`);
    const lesson = await lessonOr404(req.params.id);
    const pathname = `lessons/${lesson.id}/${randomUUID()}/${safeName(name)}`;
    res.json({ pathname, contentType: TYPES[ext], access: BLOB_ACCESS });
  }),
);

/**
 * Blob mode, step 2: a presigned upload link for one path, in the format @vercel/blob's uploadPresigned()
 * expects from its handleUploadUrl. Only this lesson's folder and the allowed file types can be signed.
 */
filesRouter.post(
  "/lessons/:id/files/presign",
  requireAdmin,
  h(async (req, res) => {
    if (!BLOB) throw new HttpError(400, "File storage isn't set up for direct uploads.");
    const body = z
      .object({ type: z.literal("blob.generate-presigned-url"), payload: z.object({ pathname: z.string().min(1).max(400) }) })
      .parse(req.body);
    const lesson = await lessonOr404(req.params.id);
    const pathname = body.payload.pathname;
    if (!pathname.startsWith(`lessons/${lesson.id}/`) || pathname.includes("..")) throw new HttpError(400, "That upload doesn't belong to this lesson.");
    const contentType = TYPES[extOf(pathname)];
    if (!contentType) throw new HttpError(400, "That type of file can't be uploaded.");
    const limits = { allowedContentTypes: [contentType], maximumSizeInBytes: MAX_MB * 1024 * 1024, validUntil: Date.now() + 15 * 60_000 };
    const signed = await issueSignedToken({ pathname, operations: ["put"], ...limits });
    const { presignedUrl } = await presignUrl(signed, { operation: "put", pathname, access: BLOB_ACCESS, addRandomSuffix: false, allowOverwrite: false, ...limits });
    // presignUrl packs the signature into the URL; uploadPresigned wants the parts.
    const url = new URL(presignedUrl);
    const delegationToken = url.searchParams.get("vercel-blob-delegation") ?? "";
    const signature = url.searchParams.get("vercel-blob-signature") ?? "";
    const params: Record<string, string> = {};
    url.searchParams.forEach((v, k) => {
      if (!["pathname", "vercel-blob-delegation", "vercel-blob-signature"].includes(k)) params[k] = v;
    });
    res.json({ type: "blob.generate-presigned-url", presignedUrlPayload: { delegationToken, signature, params } });
  }),
);

/** Blob mode, step 3: after the browser has uploaded, record the file against the lesson. */
filesRouter.post(
  "/lessons/:id/files/register",
  requireAdmin,
  h(async (req, res) => {
    if (!BLOB) throw new HttpError(400, "File storage isn't set up for direct uploads.");
    const body = z.object({ pathname: z.string().min(1).max(400), name: z.string().min(1).max(255) }).parse(req.body);
    const lesson = await lessonOr404(req.params.id);
    // Only paths we handed out for this lesson (see upload-token) can be registered.
    if (!body.pathname.startsWith(`lessons/${lesson.id}/`) || body.pathname.includes("..")) throw new HttpError(400, "That upload doesn't belong to this lesson.");
    const name = fixName(body.name);
    const ext = extOf(name);
    if (!TYPES[ext]) throw new HttpError(400, `“${name}” can't be uploaded.`);
    const blob = await head(body.pathname).catch(() => null);
    if (!blob) throw new HttpError(400, "The upload didn't finish. Please try again.");
    const created = await prisma.lessonFile.create({
      data: { lessonId: lesson.id, name: name.slice(0, 255), storedName: blob.url, mimeType: TYPES[ext], size: blob.size, uploadedById: req.user!.id },
      select: fileSelect,
    });
    res.status(201).json(created);
  }),
);

/** Blob mode: a short-lived link to open or download a file. In disk mode, url is null: fetch /files/:id instead. */
filesRouter.get(
  "/files/:id/link",
  h(async (req, res) => {
    const file = await prisma.lessonFile.findUnique({ where: { id: req.params.id } });
    if (!file) throw new HttpError(404, "File not found");
    if (!isBlob(file.storedName)) return res.json({ url: null });
    if (BLOB_ACCESS === "public") return res.json({ url: file.storedName });
    const pathname = decodeURIComponent(new URL(file.storedName).pathname.slice(1));
    const validUntil = Date.now() + 10 * 60_000;
    const signed = await issueSignedToken({ pathname, operations: ["get"], validUntil });
    const { presignedUrl } = await presignUrl(signed, { operation: "get", pathname, validUntil, access: "private" });
    res.json({ url: presignedUrl });
  }),
);

filesRouter.post(
  "/lessons/:id/files",
  requireAdmin,
  h(async (req, res) => {
    if (BLOB) throw new HttpError(400, "Upload with /lessons/:id/files/upload-token (direct-to-storage uploads are on).");
    if (!diskReady) throw new HttpError(503, "File storage isn't set up on this server. Connect a Vercel Blob store to the project, then redeploy.");
    const files = await receive(req, res);
    const cleanup = () => removeStored(files.map((f) => f.filename));
    try {
      if (!files.length) throw new HttpError(400, "Choose at least one file to upload.");
      const lesson = await prisma.lesson.findUnique({ where: { id: req.params.id }, select: { id: true } });
      if (!lesson) throw new HttpError(404, "Lesson not found");
      const created = await prisma.$transaction(
        files.map((f) =>
          prisma.lessonFile.create({
            data: {
              lessonId: lesson.id,
              name: f.originalname.slice(0, 255),
              storedName: f.filename,
              mimeType: TYPES[extOf(f.originalname)],
              size: f.size,
              uploadedById: req.user!.id,
            },
            select: fileSelect,
          }),
        ),
      );
      res.status(201).json(created);
    } catch (e) {
      await cleanup();
      throw e;
    }
  }),
);

filesRouter.get(
  "/lessons/:id/files",
  h(async (req, res) => {
    res.json(await prisma.lessonFile.findMany({ where: { lessonId: req.params.id }, orderBy: { createdAt: "asc" }, select: fileSelect }));
  }),
);

/** Any signed-in user. ?inline=1 opens viewable types (PDF, images…) in the browser instead of downloading. */
filesRouter.get(
  "/files/:id",
  h(async (req, res) => {
    const file = await prisma.lessonFile.findUnique({ where: { id: req.params.id } });
    if (!file) throw new HttpError(404, "File not found");
    if (isBlob(file.storedName)) throw new HttpError(400, "Open this file with /files/:id/link");
    const ext = extOf(file.name);
    const inline = req.query.inline === "1" && VIEWABLE.has(ext);
    const ascii = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    res.setHeader("Content-Type", TYPES[ext] ?? "application/octet-stream");
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.sendFile(path.join(UPLOAD_DIR, path.basename(file.storedName)), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: "The file is missing on the server" });
    });
  }),
);

filesRouter.patch(
  "/files/:id",
  requireAdmin,
  h(async (req, res) => {
    const { name } = parse(z.object({ name: z.string().trim().min(1, "required").max(200) }), req.body);
    const file = await prisma.lessonFile.findUnique({ where: { id: req.params.id } });
    if (!file) throw new HttpError(404, "File not found");
    // The ending decides how the file opens, so it always stays.
    const ending = path.extname(file.name);
    await prisma.lessonFile.update({ where: { id: file.id }, data: { name: name.toLowerCase().endsWith(ending.toLowerCase()) ? name : name + ending } });
    res.status(204).end();
  }),
);

filesRouter.delete(
  "/files/:id",
  requireAdmin,
  h(async (req, res) => {
    const file = await prisma.lessonFile.delete({ where: { id: req.params.id } });
    await removeStored([file.storedName]);
    res.status(204).end();
  }),
);
