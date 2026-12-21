import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import path from "node:path";
import type { Request, Response } from "express";
import { Router } from "express";
import multer from "multer";
import type { Prisma } from "@prisma/client";
import { h, HttpError, prisma, requireAdmin } from "../lib.js";

/**
 * Files attached to lessons (lesson plans, slides, worksheets…).
 * Bytes are kept on disk in UPLOAD_DIR under a random name; the database keeps the original name and type.
 * Downloads go through the API, so only signed-in staff can get them.
 */
export const filesRouter = Router();

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "uploads");
mkdirSync(UPLOAD_DIR, { recursive: true });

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
    destination: UPLOAD_DIR,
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

/** Deletes stored files from disk. Missing files are ignored. */
export async function removeStored(storedNames: string[]) {
  await Promise.all(storedNames.map((n) => unlink(path.join(UPLOAD_DIR, path.basename(n))).catch(() => undefined)));
}

/** Stored names of every file under the given lessons, for clean-up after a curriculum delete. */
export async function storedNamesWhere(where: Prisma.LessonFileWhereInput) {
  return (await prisma.lessonFile.findMany({ where, select: { storedName: true } })).map((f) => f.storedName);
}

export const fileSelect = { id: true, name: true, mimeType: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } } as const;

filesRouter.post(
  "/lessons/:id/files",
  requireAdmin,
  h(async (req, res) => {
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

filesRouter.delete(
  "/files/:id",
  requireAdmin,
  h(async (req, res) => {
    const file = await prisma.lessonFile.delete({ where: { id: req.params.id } });
    await removeStored([file.storedName]);
    res.status(204).end();
  }),
);
