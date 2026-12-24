const TOKEN_KEY = "bestem_token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public data?: unknown) {
    super(message);
  }
}

const BASE = import.meta.env.VITE_API_URL ?? "/api";

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = tokenStore.get();
  const method = opts.method ?? (opts.body ? "POST" : "GET");
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  }).catch(() => {
    throw new ApiError(0, method === "GET" ? "No internet connection. Please check it and try again." : "No internet connection. Your change was not saved. Please try again.");
  });
  if (res.status === 401 && token) {
    tokenStore.clear();
    window.dispatchEvent(new Event("bestem:logout"));
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: usually the hosting platform's own error page (e.g. the API crashed or is unreachable).
    throw new ApiError(res.status, res.ok ? "The server sent an unexpected response." : `The server had a problem (${res.status}). Please try again, or tell an administrator.`);
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.code, data);
  return data as T;
}

// ---------- Types (mirror server responses) ----------

export type Role = "ADMIN" | "INSTRUCTOR";
export type User = { id: string; name: string; email: string; role: Role; active?: boolean; phone?: string; emailReminders?: boolean; alertTimes?: string[]; fingerprints?: number; _count?: { classes: number } };

export type Lesson = {
  id: string;
  moduleId: string;
  title: string;
  objectives: string;
  materials: string;
  activities: string;
  durationMinutes: number;
  position: number;
  files?: LessonFile[];
};
export type Module = {
  id: string;
  levelId: string;
  name: string;
  description: string;
  startWeek: number;
  endWeek: number;
  position: number;
  lessons: Lesson[];
};
export type Level = {
  id: string;
  programId: string;
  name: string;
  description: string;
  ageGroup: string;
  durationWeeks: number;
  position: number;
  modules: Module[];
  _count?: { classes: number };
};
export type Program = {
  id: string;
  name: string;
  description: string;
  published: boolean;
  position: number;
  levels: Level[];
};
export type ProgramSummary = Omit<Program, "levels"> & {
  levels: { id: string; name: string; _count: { modules: number; classes: number } }[];
};

export type Gender = "FEMALE" | "MALE" | "UNSPECIFIED";
export type StudentStatus = "ACTIVE" | "INACTIVE" | "GRADUATED";
export type Student = {
  id: string;
  admissionNo: string | null;
  firstName: string;
  lastName: string;
  gender: Gender;
  status: StudentStatus;
  dateOfBirth: string | null;
  school: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  notes: string;
};

export type EnrollmentStatus = "ACTIVE" | "COMPLETED" | "WITHDRAWN";
export type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";

export type TermStatus = "OPEN" | "CLOSED";
export type Term = {
  overrideReason?: string | null;
  overrideBy?: string | null;
  id: string;
  name: string;
  academicYear: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  status: TermStatus;
  _count?: { classes: number };
};
/** The school year goes round these three. */
export const TERM_NAMES = ["First Term", "Second Term", "Third Term"];
export const termLabel = (t: { name: string; academicYear: string } | null | undefined) => (t ? `${t.name} · ${t.academicYear}` : "No term");

export type ResultsStatus = "DRAFT" | "SUBMITTED" | "PUBLISHED";

export type ClassType = "REGULAR" | "SATURDAY" | "SUMMER" | "HOLIDAY";
export const classTypeLabel: Record<ClassType, string> = {
  REGULAR: "Regular class",
  SATURDAY: "Saturday class",
  SUMMER: "Summer program",
  HOLIDAY: "Holiday camp",
};
export const classTypeTone: Record<ClassType, "slate" | "blue" | "green" | "amber" | "red"> = {
  REGULAR: "slate",
  SATURDAY: "blue",
  SUMMER: "amber",
  HOLIDAY: "green",
};

export type ClassSummary = {
  id: string;
  name: string;
  type: ClassType;
  termId: string | null;
  term: Pick<Term, "id" | "name" | "academicYear" | "status"> | null;
  schoolId: string | null;
  school: { id: string; name: string } | null;
  slots?: { dayOfWeek: number; startTime: string; endTime: string }[];
  resultsStatus: ResultsStatus;
  startDate: string;
  endDate: string | null;
  schedule: string;
  location: string;
  levelId: string;
  instructorId: string | null;
  level: { id: string; name: string; program: { id: string; name: string } };
  instructor: { id: string; name: string } | null;
  assistants: { id: string; name: string }[];
  _count: { enrollments: number; sessions: number };
};

export type ClassDetail = Omit<ClassSummary, "_count" | "level" | "term"> & {
  term: Term | null;
  lockReason: string | null;
  /** What the signed-in user can do here: admins and the lead change the class; assistants work in it. */
  myRole: "admin" | "lead" | "assistant";
  level: Level & { program: { id: string; name: string } };
  enrollments: {
    id: string;
    studentId: string;
    status: EnrollmentStatus;
    enrolledAt: string;
    student: Pick<Student, "id" | "firstName" | "lastName" | "guardianName" | "guardianPhone">;
  }[];
};

export type SessionStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED";
export type ReportStatus = "SUBMITTED" | "APPROVED" | "CHANGES_REQUESTED";
export type Session = {
  id: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  status: SessionStatus;
  cancelReason: string;
  instructor?: { id: string; name: string } | null;
  report?: { id: string; status: ReportStatus } | null;
  notes: string;
  lessonId: string | null;
  lesson: { id: string; title: string; module: { name: string } } | null;
  attendance: { studentId: string; status: AttendanceStatus }[];
};

export type Assessment = {
  id: string;
  title: string;
  maxScore: number;
  date: string | null;
  moduleId: string | null;
  module: { id: string; name: string } | null;
  categoryId: string | null;
  category: { id: string; name: string; weight: number } | null;
  grades: { studentId: string; score: number; comment: string }[];
};

export type Progress = {
  sessions: number;
  assessments: number;
  coverage: { covered: number; total: number; modules: { id: string; name: string; totalLessons: number; coveredLessons: number }[] };
  students: {
    enrollmentId: string;
    status: EnrollmentStatus;
    student: { id: string; firstName: string; lastName: string };
    attendance: Record<AttendanceStatus, number> & { recorded: number; rate: number | null };
    assessmentsGraded: number;
    averageGrade: number | null;
  }[];
};

export type Category = { id: string; name: string; weight: number; position: number; _count?: { assessments: number } };
export type GradeBand = { id?: string; grade: string; minScore: number; remark: string };
export type Settings = {
  settings: {
    schoolName: string;
    schoolAddress: string;
    showPositions: boolean;
    reportFootnote: string;
    remindersEnabled: boolean;
    dailyDigestTime: string;
    reminderMinutesBefore: number;
    workStart: string;
    lateInviteMinutes: number;
    lateInviteCount: number;
    missedWarnCount: number;
    reportReminders: boolean;
  };
  categories: Category[];
  bands: GradeBand[];
  mail: { configured: boolean; timezone: string };
};
export type EmailLog = { id: string; to: string; subject: string; kind: string; status: "SENT" | "FAILED" | "LOGGED" | "SKIPPED"; error: string; createdAt: string };

export type ResultRow = {
  student: { id: string; firstName: string; lastName: string; admissionNo: string | null; gender: Gender };
  enrollmentStatus: EnrollmentStatus;
  assessments: { id: string; title: string; category: string | null; module: string | null; score: number | null; maxScore: number; percent: number | null; comment: string }[];
  categories: { id: string; name: string; weight: number; score: number | null }[];
  missing: number;
  /** Nothing recorded in a whole category, so there is no final score yet. */
  incomplete: boolean;
  finalScore: number | null;
  grade: string | null;
  gradeRemark: string | null;
  position: number | null;
  classSize: number;
  attendanceRate: number | null;
  instructorRemark: string;
  adminRemark: string;
};
export type ClassResults = {
  classInfo: {
    id: string;
    name: string;
    resultsStatus: ResultsStatus;
    submittedAt: string | null;
    publishedAt: string | null;
    term: Term | null;
    level: { id: string; name: string; program: { id: string; name: string } };
    school: { id: string; name: string } | null;
    instructor: { id: string; name: string } | null;
  };
  groups: { id: string; name: string; weight: number }[];
  uncountedAssessments: number;
  assessmentCount: number;
  classAverage: number | null;
  rows: ResultRow[];
  frozen: boolean;
  lockReason: string | null;
};

export type School = {
  id: string;
  name: string;
  area: string;
  address: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  notes: string;
  active: boolean;
  logo?: string | null;
  lat?: number | null;
  lng?: number | null;
  classCount?: number;
  currentClasses?: number;
  currentStudents?: number;
  instructorCount?: number;
};

export type Slot = {
  id: string;
  classId: string;
  instructorId: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  location: string;
  class: {
    id: string;
    name: string;
    school: { id: string; name: string } | null;
    level: { name: string };
    term: { id: string; name: string; academicYear: string } | null;
    instructor: { id: string; name: string } | null;
  };
  instructor: { id: string; name: string } | null;
};

export type CalendarSession = {
  id: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  status: SessionStatus;
  cancelReason: string;
  isException: boolean;
  slotId: string | null;
  instructorId: string | null;
  class: { id: string; name: string; location: string; school: { id: string; name: string } | null; level: { name: string } };
  instructor: { id: string; name: string } | null;
  lesson: { title: string } | null;
  report: { id: string; status: ReportStatus } | null;
  _count: { attendance: number };
};

export type ReportSession = {
  id: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  status: SessionStatus;
  lessonId: string | null;
  instructorId: string | null;
  lesson: { id: string; title: string; module: { name: string } } | null;
  instructor: { id: string; name: string } | null;
  class: { id: string; name: string; location: string; school: { id: string; name: string } | null; level: { id: string; name: string } };
};

export type SessionReport = {
  id: string;
  sessionId: string;
  summary: string;
  challenges: string;
  nextSteps: string;
  status: ReportStatus;
  reviewComment: string;
  reviewedAt: string | null;
  submittedAt: string;
  author: { id?: string; name: string } | null;
  reviewedBy: { name: string } | null;
  session: ReportSession & { _count?: { attendance: number } };
};

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const reportStatusLabel: Record<ReportStatus, string> = { SUBMITTED: "Awaiting review", APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested" };
export const reportStatusTone = { SUBMITTED: "amber", APPROVED: "green", CHANGES_REQUESTED: "red" } as const;
export const timeRange = (s: { startTime: string | null; endTime: string | null }) =>
  s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : "";
/** Session dates are calendar dates stored as UTC midnight: format them in UTC so they never shift a day. */
/** Day before month on every device, whatever its own settings. */
export const LOCALE = "en-GB";
export const fmtDay = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(d).toLocaleDateString(LOCALE, { ...opts, timeZone: "UTC" });
/** Local "YYYY-MM-DD" for a Date. */
export const ymdLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---------- Formatting helpers ----------

export const fullName = (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`;
export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" }) : "—";
export const toDateInput = (d: string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "");
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
/** Formats a 0–100 score. */
export const score = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Number.isInteger(v) ? v : v.toFixed(1)}%`);
export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
export const resultsStatusLabel: Record<ResultsStatus, string> = { DRAFT: "Draft", SUBMITTED: "Awaiting approval", PUBLISHED: "Published" };
export const resultsStatusTone = { DRAFT: "slate", SUBMITTED: "amber", PUBLISHED: "green" } as const;

// ---------- Events ----------

export type EventItem = {
  id: string;
  title: string;
  description: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  location: string;
  forEveryone: boolean | null;
  lastReminderAt: string | null;
  createdAt: string;
  schools: { id: string; name: string; contactName: string; contactEmail: string }[];
  instructors: { id: string; name: string; email: string; active: boolean }[];
  createdBy: { id: string; name: string } | null;
  /** In order; the first one is the cover. */
  pictures: Pic[];
};

export type Pic = { id: string; uploadedById: string };
export type Person = { id: string; name: string; role: Role };
export type PostComment = { id: string; body: string; editedBy?: string | null; createdAt: string; author: Person };
export type Post = { id: string; body: string; editedBy?: string | null; createdAt: string; author: Person; pictures: Pic[]; comments: PostComment[]; seen?: number; seenNames?: string[] };
export type ChatPerson = Person & { last: { body: string; mine: boolean; createdAt: string } | null; unread: number };
export type ChatMessage = { id: string; fromId: string; toId: string; body: string; createdAt: string };
export type FlagTarget = "POST" | "COMMENT" | "MESSAGE";
export type Flag = {
  id: string;
  target: FlagTarget;
  text: string;
  authorId: string;
  authorName: string;
  reporterName: string;
  reason: string;
  open: boolean;
  outcome: string;
  createdAt: string;
};
export type SanctionKind = "WARNING" | "OFFICE" | "PAUSE" | "BLOCK";
export type Sanction = {
  id: string;
  kind: SanctionKind;
  reason: string;
  /** null: no end date */
  until: string | null;
  lifted: boolean;
  givenBy: string;
  appeal: string;
  verdict: string;
  verdictBy: string;
  createdAt: string;
  user?: Person;
};
export type CommunityMe = { unread: number; waiting: number; sanctions: Sanction[] };

export const fmtWhen = (iso: string) => new Date(iso).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export type ReminderOutcome = { name: string; to?: string; status: string };
export type ReminderResult = { sent: ReminderOutcome[]; skipped: ReminderOutcome[] };

// ---------- Lesson files ----------

export type LessonFile = { id: string; name: string; mimeType: string; size: number; createdAt: string; uploadedBy: { name: string } | null };

/** Multipart upload (the browser sets the boundary, so no Content-Type here). */
export async function apiUpload<T = unknown>(path: string, form: FormData): Promise<T> {
  const token = tokenStore.get();
  const res = await fetch(BASE + path, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Upload failed (${res.status})`, data?.code, data);
  return data as T;
}

/** Where lesson files are kept: "blob" = Vercel Blob (uploads go straight there), "disk" = on the API server. */
export type FileStorage = { mode: "blob" | "disk"; access: "public" | "private"; maxMb: number; maxFiles: number };

/** Uploads lesson files the way the server is set up for, and returns the new file records. */
export async function uploadLessonFiles(lessonId: string, files: File[], storage: FileStorage): Promise<LessonFile[]> {
  if (files.length > storage.maxFiles) throw new ApiError(400, `Upload at most ${storage.maxFiles} files at a time.`);
  if (storage.mode === "disk") {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    return apiUpload<LessonFile[]>(`/lessons/${lessonId}/files`, form);
  }
  // Direct to Vercel Blob: the API checks the file and signs a one-file upload link, then records the result.
  // This skips the API's request size limit, so large files work.
  const { uploadPresigned } = await import("@vercel/blob/client").catch(() => {
    throw new ApiError(0, "Couldn't load the uploader. The app may have been updated: reload this page and try again.");
  });
  const token = tokenStore.get();
  const created: LessonFile[] = [];
  for (const f of files) {
    if (f.size > storage.maxMb * 1024 * 1024) throw new ApiError(400, `“${f.name}” is over ${storage.maxMb} MB.`);
    const t = await api<{ pathname: string; contentType: string; access: "public" | "private" }>(`/lessons/${lessonId}/files/upload-token`, {
      body: { name: f.name, size: f.size },
    });
    try {
      await uploadPresigned(t.pathname, f, {
        access: t.access,
        contentType: t.contentType,
        handleUploadUrl: new URL(`${BASE}/lessons/${lessonId}/files/presign`, window.location.origin).toString(),
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } catch (e) {
      throw new ApiError(400, `Couldn't upload “${f.name}”: ${e instanceof Error ? e.message : "upload failed"}`);
    }
    created.push(await api<LessonFile>(`/lessons/${lessonId}/files/register`, { body: { pathname: t.pathname, name: f.name } }));
  }
  return created;
}

const VIEWABLE = /\.(pdf|png|jpe?g|gif|webp|txt|mp3|mp4)$/i;
export const canView = (name: string) => VIEWABLE.test(name);

/**
 * Opens a lesson file. "view" opens PDFs and images in a new tab; "download" saves the file.
 * Blob storage: the API gives a short-lived signed link, opened in a new tab.
 * Disk storage: files need the sign-in token, so they're fetched here and handed to the browser as a blob.
 */
export async function openFile(file: { id: string; name: string }, mode: "view" | "download", storage: FileStorage["mode"] = "disk") {
  // Open the tab first, while we still have the click: browsers block pop-ups opened after an await.
  const tab = mode === "view" || storage === "blob" ? window.open("", "_blank") : null;
  try {
    if (storage === "blob") {
      const { url } = await api<{ url: string | null }>(`/files/${file.id}/link`);
      if (url) {
        if (tab) tab.location.href = url;
        else window.location.href = url;
        return;
      }
    }
    const token = tokenStore.get();
    const res = await fetch(`${BASE}/files/${file.id}${mode === "view" ? "?inline=1" : ""}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(res.status, data?.error ?? `Couldn't open the file (${res.status})`);
    }
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else {
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Shrinks a photo in the browser (phones take 5 to 12 MB ones), which also strips its GPS location, then uploads it. */
export async function uploadPicture(file: File): Promise<Pic> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ApiError(400, `“${file.name}” isn't a picture this browser can open. Use a JPG or PNG.`);
  });
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new ApiError(400, `Couldn't read “${file.name}”.`);
  const form = new FormData();
  form.append("picture", blob, "picture.jpg");
  return apiUpload<Pic>("/pictures", form);
}

export async function pictureUrl(id: string) {
  const token = tokenStore.get();
  const res = await fetch(`${BASE}/pictures/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status, "Picture not available");
  return URL.createObjectURL(await res.blob());
}
