-- CreateEnum
CREATE TYPE "TermStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "ResultsStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "StudentStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'GRADUATED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE', 'UNSPECIFIED');

-- AlterTable
ALTER TABLE "Assessment" ADD COLUMN     "categoryId" TEXT;

-- AlterTable
ALTER TABLE "Class" ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "resultsStatus" "ResultsStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "termId" TEXT;

-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "admissionNo" TEXT,
ADD COLUMN     "gender" "Gender" NOT NULL DEFAULT 'UNSPECIFIED',
ADD COLUMN     "status" "StudentStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateTable
CREATE TABLE "Term" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "status" "TermStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Term_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AssessmentCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GradeBand" (
    "id" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "minScore" DOUBLE PRECISION NOT NULL,
    "remark" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "GradeBand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "schoolName" TEXT NOT NULL DEFAULT 'BeSTEM Innovation Hub',
    "schoolAddress" TEXT NOT NULL DEFAULT '43 Bathur Street, East Legon, Accra',
    "showPositions" BOOLEAN NOT NULL DEFAULT true,
    "reportFootnote" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TermResult" (
    "id" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "instructorRemark" TEXT NOT NULL DEFAULT '',
    "adminRemark" TEXT NOT NULL DEFAULT '',
    "finalScore" DOUBLE PRECISION,
    "grade" TEXT,
    "gradeRemark" TEXT,
    "position" INTEGER,
    "classSize" INTEGER,
    "attendanceRate" DOUBLE PRECISION,
    "breakdown" JSONB,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "TermResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TermResult_classId_studentId_key" ON "TermResult"("classId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_admissionNo_key" ON "Student"("admissionNo");

-- AddForeignKey
ALTER TABLE "Class" ADD CONSTRAINT "Class_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "AssessmentCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TermResult" ADD CONSTRAINT "TermResult_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TermResult" ADD CONSTRAINT "TermResult_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------- Backfill existing data ----------

-- Admission numbers for existing students, in order of registration: BST-<year>-0001, ...
UPDATE "Student" s SET "admissionNo" = x.no
FROM (
  SELECT id, 'BST-' || to_char("createdAt", 'YYYY') || '-' ||
         lpad(row_number() OVER (PARTITION BY to_char("createdAt", 'YYYY') ORDER BY "createdAt", id)::text, 4, '0') AS no
  FROM "Student"
) x
WHERE s.id = x.id;

-- Put any existing classes into a starting term so nothing is left without one.
INSERT INTO "Term" ("id", "name", "academicYear", "startDate", "endDate", "isCurrent")
SELECT 'term_' || md5(random()::text), 'Term 1',
       to_char(min("startDate"), 'YYYY') || '/' || (to_char(min("startDate"), 'YYYY')::int + 1)::text,
       min("startDate"), min("startDate") + interval '13 weeks', true
FROM "Class" HAVING count(*) > 0;
UPDATE "Class" SET "termId" = (SELECT id FROM "Term" LIMIT 1) WHERE "termId" IS NULL;

-- Default grading setup (editable by admins under Settings).
INSERT INTO "Setting" ("id") VALUES (1) ON CONFLICT DO NOTHING;
INSERT INTO "AssessmentCategory" ("id", "name", "weight", "position") VALUES
  ('cat_' || md5(random()::text), 'Classwork & practicals', 30, 0),
  ('cat_' || md5(random()::text), 'Projects', 30, 1),
  ('cat_' || md5(random()::text), 'End-of-term assessment', 40, 2);
INSERT INTO "GradeBand" ("id", "grade", "minScore", "remark") VALUES
  ('band_' || md5(random()::text), 'A', 80, 'Excellent'),
  ('band_' || md5(random()::text), 'B', 70, 'Very good'),
  ('band_' || md5(random()::text), 'C', 60, 'Good'),
  ('band_' || md5(random()::text), 'D', 50, 'Satisfactory'),
  ('band_' || md5(random()::text), 'E', 40, 'Needs improvement'),
  ('band_' || md5(random()::text), 'F', 0, 'Below expectations');
