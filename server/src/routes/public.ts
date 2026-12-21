import { Router } from "express";
import { h, prisma } from "../lib.js";

/** Read-only, unauthenticated feed for the public BeSTEM website. Only published programs. */
export const publicRouter = Router();

publicRouter.get(
  "/curriculum",
  h(async (_req, res) => {
    const programs = await prisma.program.findMany({
      where: { published: true },
      orderBy: { position: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        levels: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            name: true,
            description: true,
            ageGroup: true,
            durationWeeks: true,
            modules: {
              orderBy: { position: "asc" },
              select: { id: true, name: true, description: true, startWeek: true, endWeek: true, _count: { select: { lessons: true } } },
            },
          },
        },
      },
    });
    res.set("Cache-Control", "public, max-age=300");
    res.json({ programs });
  }),
);
