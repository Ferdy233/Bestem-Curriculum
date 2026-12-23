import { randomBytes } from "node:crypto";
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const demo = process.argv.includes("--demo");

// The pathway currently hardcoded on the public website (src/components/Curriculum.tsx).
const pathway = [
  {
    name: "Foundation Level",
    description: "Core STEM concepts through hands-on exploration.",
    ageGroup: "5+ years",
    durationWeeks: 12,
    modules: [
      ["Introduction to Science", "Basic scientific concepts and methods", 1, 3],
      ["Mathematics in Action", "Practical math applications", 4, 6],
      ["Technology Basics", "Introduction to computers and programming", 7, 9],
      ["Engineering Fundamentals", "Design and building principles", 10, 12],
    ],
  },
  {
    name: "Intermediate Level",
    description: "Problem solving, programming and robotics.",
    ageGroup: "5+ years",
    durationWeeks: 16,
    modules: [
      ["Advanced Problem Solving", "Complex analytical thinking", 1, 4],
      ["Programming & Algorithms", "Software development skills", 5, 8],
      ["Robotics & Automation", "Hardware and software integration", 9, 12],
      ["Innovation Projects", "Real-world solution development", 13, 16],
    ],
  },
  {
    name: "Advanced Level",
    description: "Research, emerging technology and entrepreneurship.",
    ageGroup: "5+ years",
    durationWeeks: 24,
    modules: [
      ["Research & Development", "Independent research projects", 1, 6],
      ["Advanced Technologies", "AI, ML, and emerging tech", 7, 12],
      ["Entrepreneurship", "Business development skills", 13, 18],
      ["Capstone Project", "Comprehensive final project", 19, 24],
    ],
  },
] as const;

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@bestem.local").toLowerCase();
  // No built-in password: a shared default on a site anyone can reach is an open door.
  const password = process.env.SEED_ADMIN_PASSWORD ?? "";
  if (!(await prisma.user.count({ where: { email } })) && (password.length < 12 || /changeme/i.test(password))) {
    throw new Error("Set SEED_ADMIN_PASSWORD in server/.env to a private password of at least 12 characters, then run this again.");
  }
  const admin = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { name: "Administrator", email, role: "ADMIN", passwordHash: await bcrypt.hash(password, 10) },
  });
  console.log(`Admin account: ${email}`);

  if ((await prisma.assessmentCategory.count()) === 0) {
    await prisma.assessmentCategory.createMany({
      data: [
        { name: "Classwork & practicals", weight: 30, position: 0 },
        { name: "Projects", weight: 30, position: 1 },
        { name: "End-of-term assessment", weight: 40, position: 2 },
      ],
    });
  }
  if ((await prisma.gradeBand.count()) === 0) {
    await prisma.gradeBand.createMany({
      data: [
        { grade: "A", minScore: 80, remark: "Excellent" },
        { grade: "B", minScore: 70, remark: "Very good" },
        { grade: "C", minScore: 60, remark: "Good" },
        { grade: "D", minScore: 50, remark: "Satisfactory" },
        { grade: "E", minScore: 40, remark: "Needs improvement" },
        { grade: "F", minScore: 0, remark: "Below expectations" },
      ],
    });
  }

  // A current term so classes can be created straight away.
  let term = await prisma.term.findFirst({ where: { isCurrent: true } });
  if (!term && (await prisma.term.count()) === 0) {
    const y = new Date().getFullYear();
    term = await prisma.term.create({
      data: { name: "First Term", academicYear: `${y}/${y + 1}`, startDate: new Date(), endDate: new Date(Date.now() + 91 * 86400000), isCurrent: true },
    });
    console.log(`Created current term "${term.name} ${term.academicYear}" — adjust its dates under Terms.`);
  }

  if ((await prisma.program.count()) === 0) {
    const program = await prisma.program.create({
      data: {
        name: "STEM Learning Pathway",
        description: "Our structured pathway from foundational concepts to advanced applications.",
        published: true,
        levels: {
          create: pathway.map((l, li) => ({
            name: l.name,
            description: l.description,
            ageGroup: l.ageGroup,
            durationWeeks: l.durationWeeks,
            position: li,
            modules: {
              create: l.modules.map(([name, description, startWeek, endWeek], mi) => ({
                name,
                description,
                startWeek,
                endWeek,
                position: mi,
                lessons: {
                  create: Array.from({ length: endWeek - startWeek + 1 }, (_, i) => ({
                    title: `Week ${startWeek + i}: ${name} — session ${i + 1}`,
                    position: i,
                  })),
                },
              })),
            },
          })),
        },
      },
    });
    console.log(`Created program "${program.name}" with the website's levels and modules (placeholder lesson titles).`);
  } else {
    console.log("Programs already exist — curriculum not re-seeded.");
  }

  if (demo && (await prisma.student.count()) === 0) {
    const demoPassword = randomBytes(9).toString("base64url");
    const instructor = await prisma.user.upsert({
      where: { email: "instructor@bestem.local" },
      update: {},
      create: {
        name: "Demo Instructor",
        email: "instructor@bestem.local",
        role: "INSTRUCTOR",
        passwordHash: await bcrypt.hash(demoPassword, 10),
      },
    });
    const level = await prisma.level.findFirstOrThrow({ where: { name: "Foundation Level" } });
    const names = [
      ["Ama", "Mensah"],
      ["Kofi", "Owusu"],
      ["Esi", "Boateng"],
      ["Yaw", "Asante"],
      ["Akosua", "Darko"],
      ["Kwame", "Addo"],
    ];
    const students = await Promise.all(
      names.map(([firstName, lastName], i) =>
        prisma.student.create({
          data: { firstName, lastName, notes: "Demo record", admissionNo: `BST-DEMO-${String(i + 1).padStart(3, "0")}`, gender: i % 2 ? "MALE" : "FEMALE" },
        }),
      ),
    );
    await prisma.class.create({
      data: {
        name: "Foundation — Saturday Cohort (demo)",
        levelId: level.id,
        termId: term?.id,
        instructorId: instructor.id,
        startDate: new Date(),
        schedule: "Saturdays 10:00–12:00",
        location: "Innovation Lab",
        enrollments: { create: students.map((s) => ({ studentId: s.id })) },
      },
    });
    console.log(`Demo data added: instructor@bestem.local / ${demoPassword}, 6 students, 1 class. (The password only applies if the account is new.)`);
  }
  void admin;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
