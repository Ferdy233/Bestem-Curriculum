import type { Request } from "express";
import { Router } from "express";
import multer from "multer";
import { assertCanPost, eventsVisibleTo, h, HttpError, isAdmin, prisma } from "../lib.js";
import { removeStored, sendStored, storeBytes } from "./files.js";

/**
 * Photos and flyers for events and the news feed. The browser shrinks each picture first, uploads it here,
 * then saves the event or post with the picture ids. Vercel refuses requests over 4.5 MB, hence the limit.
 */
export const picturesRouter = Router();

const MAX_MB = 4;
const MAX_PER_ITEM = 30;
const receive = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } }).single("picture");

export const pictureOrder = { select: { id: true, uploadedById: true }, orderBy: { position: "asc" } } as const;

/** Goes by the file's own first bytes, not the name or type the browser claims. */
function kindOf(b: Buffer): [ext: string, mime: string] | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return ["jpg", "image/jpeg"];
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ["png", "image/png"];
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return ["webp", "image/webp"];
  return null;
}

async function removePictures(where: { id: { in: string[] } }) {
  const gone = await prisma.picture.findMany({ where, select: { storedName: true } });
  await prisma.picture.deleteMany({ where });
  await removeStored(gone.map((p) => p.storedName));
}

/** Makes `ids`, in order, the pictures of one event or post. Pictures left out of the list are deleted. */
export async function attachPictures(req: Request, owner: { eventId: string } | { postId: string }, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_PER_ITEM) throw new HttpError(400, `Use at most ${MAX_PER_ITEM} pictures.`);
  const free = { eventId: null, postId: null, uploadedById: req.user!.id };
  const usable = await prisma.picture.findMany({ where: { id: { in: unique }, OR: [owner, free] }, select: { id: true } });
  if (usable.length !== unique.length) throw new HttpError(400, "One of the pictures is no longer available. Please add it again.");
  const dropped = await prisma.picture.findMany({ where: { ...owner, id: { notIn: unique } }, select: { id: true } });
  await prisma.$transaction(unique.map((id, position) => prisma.picture.update({ where: { id }, data: { ...owner, position } })));
  if (dropped.length) await removePictures({ id: { in: dropped.map((p) => p.id) } });
}

picturesRouter.post(
  "/pictures",
  h(async (req, res) => {
    await assertCanPost(req);
    await new Promise<void>((ok, fail) =>
      receive(req, res, (e: unknown) =>
        e ? fail(e instanceof multer.MulterError ? new HttpError(400, e.code === "LIMIT_FILE_SIZE" ? `A picture can be at most ${MAX_MB} MB.` : e.message) : e) : ok(),
      ),
    );
    const kind = req.file && kindOf(req.file.buffer);
    if (!kind) throw new HttpError(400, "Please choose a JPG, PNG or WebP picture.");
    // Uploads that were never saved to anything are cleared the next time the same person uploads.
    const stale = await prisma.picture.findMany({
      where: { uploadedById: req.user!.id, eventId: null, postId: null, createdAt: { lt: new Date(Date.now() - 864e5) } },
      select: { id: true },
    });
    if (stale.length) await removePictures({ id: { in: stale.map((p) => p.id) } });
    const storedName = await storeBytes("pictures", kind[0], kind[1], req.file!.buffer);
    // eventId and postId are written as null on purpose: MongoDB doesn't match a missing field when looking for null.
    const pic = await prisma.picture.create({ data: { storedName, mimeType: kind[1], uploadedById: req.user!.id, eventId: null, postId: null } });
    res.status(201).json({ id: pic.id, uploadedById: pic.uploadedById });
  }),
);

picturesRouter.get(
  "/pictures/:id",
  h(async (req, res) => {
    const pic = await prisma.picture.findUnique({ where: { id: req.params.id } });
    const allowed =
      pic &&
      (pic.postId ||
        pic.uploadedById === req.user!.id ||
        (pic.eventId && (await prisma.event.findFirst({ where: { id: pic.eventId, ...eventsVisibleTo(req) }, select: { id: true } }))));
    if (!allowed) throw new HttpError(404, "Picture not found");
    res.setHeader("Content-Type", pic.mimeType);
    res.setHeader("Cache-Control", "private, max-age=86400");
    await sendStored(res, pic.storedName);
  }),
);

picturesRouter.delete(
  "/pictures/:id",
  h(async (req, res) => {
    const pic = await prisma.picture.findUnique({ where: { id: req.params.id } });
    if (!pic || (pic.uploadedById !== req.user!.id && !isAdmin(req))) throw new HttpError(404, "Picture not found");
    await removePictures({ id: { in: [pic.id] } });
    res.status(204).end();
  }),
);
