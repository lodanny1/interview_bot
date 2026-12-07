// Manage Interview Calendar (Issue #43): shared types, labels and validation.
// The validation mirrors backend/src/calendar/scheduled-interview-validation.js
// so the form can show errors before saving; the backend still checks again.

export const INTERVIEW_TYPES = ["technical", "behavioral", "mixed", "other"] as const;
export const DIFFICULTIES = ["easy", "medium", "hard"] as const;

export type InterviewType = (typeof INTERVIEW_TYPES)[number];
export type Difficulty = (typeof DIFFICULTIES)[number];

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
  technical: "Technical",
  behavioral: "Behavioral",
  mixed: "Mixed",
  other: "Other",
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

export const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120] as const;

export const LIMITS = {
  jobTitle: 100,
  company: 100,
  notes: 10000,
  checklistItems: 20,
  checklistLabel: 200,
  minDuration: 5,
  maxDuration: 480,
} as const;

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface ScheduledInterview {
  id: string;
  jobTitle: string;
  company: string | null;
  interviewType: InterviewType;
  difficulty: Difficulty | null;
  scheduledAt: string; // ISO timestamp
  durationMinutes: number;
  notes: string | null;
  checklist: ChecklistItem[];
  createdAt: string | null;
  updatedAt: string | null;
}

// What the API accepts when creating or updating. Leaving checklist out on
// create gives the starter checklist.
export interface ScheduledInterviewInput {
  jobTitle: string;
  company: string;
  interviewType: InterviewType;
  difficulty: Difficulty | "";
  scheduledAt: string;
  durationMinutes: number;
  notes: string;
  checklist?: ChecklistItem[];
}

export type ScheduledInterviewField =
  | "jobTitle"
  | "company"
  | "interviewType"
  | "difficulty"
  | "scheduledAt"
  | "durationMinutes"
  | "notes"
  | "checklist";

export type ScheduledInterviewFieldErrors = Partial<Record<ScheduledInterviewField, string>>;

// The form keeps date and time as separate local inputs.
export interface InterviewFormValues {
  jobTitle: string;
  company: string;
  interviewType: InterviewType;
  difficulty: Difficulty | "";
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  durationMinutes: number;
  notes: string;
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

function parseChecklist(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .filter((item) => typeof item.id === "string" && typeof item.label === "string")
    .map((item) => ({
      id: item.id as string,
      label: item.label as string,
      done: item.done === true,
    }));
}

// Returns null for anything that doesn't look like a scheduled interview.
export function parseScheduledInterview(raw: unknown): ScheduledInterview | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  if (typeof r.id !== "string" || typeof r.jobTitle !== "string") return null;
  if (typeof r.scheduledAt !== "string" || Number.isNaN(Date.parse(r.scheduledAt))) return null;

  return {
    id: r.id,
    jobTitle: r.jobTitle,
    company: typeof r.company === "string" && r.company ? r.company : null,
    interviewType: isOneOf(INTERVIEW_TYPES, r.interviewType) ? r.interviewType : "other",
    difficulty: isOneOf(DIFFICULTIES, r.difficulty) ? r.difficulty : null,
    scheduledAt: r.scheduledAt,
    durationMinutes:
      typeof r.durationMinutes === "number" && r.durationMinutes > 0 ? r.durationMinutes : 45,
    notes: typeof r.notes === "string" && r.notes ? r.notes : null,
    checklist: parseChecklist(r.checklist),
    createdAt: typeof r.createdAt === "string" ? r.createdAt : null,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : null,
  };
}

export function parseScheduledInterviewList(raw: unknown): ScheduledInterview[] | null {
  if (!raw || typeof raw !== "object") return null;
  const list = (raw as { scheduledInterviews?: unknown }).scheduledInterviews;
  if (!Array.isArray(list)) return null;
  return list
    .map(parseScheduledInterview)
    .filter((item): item is ScheduledInterview => item !== null)
    .sort(compareBySchedule);
}

export function compareBySchedule(a: ScheduledInterview, b: ScheduledInterview): number {
  return Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt);
}

// Local date + time inputs -> ISO timestamp, or null when either is missing
// or invalid.
export function toScheduledAt(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const parsed = new Date(`${date}T${time}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function validateInterviewForm(values: InterviewFormValues): {
  input: ScheduledInterviewInput | null;
  fieldErrors: ScheduledInterviewFieldErrors;
} {
  const fieldErrors: ScheduledInterviewFieldErrors = {};
  const jobTitle = values.jobTitle.trim();
  const company = values.company.trim();
  const notes = values.notes.trim();

  if (!jobTitle) fieldErrors.jobTitle = "Job title is required.";
  else if (jobTitle.length > LIMITS.jobTitle)
    fieldErrors.jobTitle = `Job title must be ${LIMITS.jobTitle} characters or fewer.`;

  if (company.length > LIMITS.company)
    fieldErrors.company = `Company must be ${LIMITS.company} characters or fewer.`;

  const scheduledAt = toScheduledAt(values.date, values.time);
  if (!scheduledAt) fieldErrors.scheduledAt = "Choose a date and time.";

  const duration = values.durationMinutes;
  if (
    !Number.isInteger(duration) ||
    duration < LIMITS.minDuration ||
    duration > LIMITS.maxDuration
  ) {
    fieldErrors.durationMinutes = `Length must be between ${LIMITS.minDuration} and ${LIMITS.maxDuration} minutes.`;
  }

  if (notes.length > LIMITS.notes)
    fieldErrors.notes = `Job description must be ${LIMITS.notes} characters or fewer.`;

  if (Object.keys(fieldErrors).length > 0 || !scheduledAt) return { input: null, fieldErrors };

  return {
    input: {
      jobTitle,
      company,
      interviewType: values.interviewType,
      difficulty: values.difficulty,
      scheduledAt,
      durationMinutes: duration,
      notes,
    },
    fieldErrors,
  };
}

// The full input for an existing interview, used when saving a change to just
// one part of it (like ticking a checklist item).
export function toInput(
  interview: ScheduledInterview,
  changes: Partial<ScheduledInterviewInput> = {}
): ScheduledInterviewInput {
  return {
    jobTitle: interview.jobTitle,
    company: interview.company ?? "",
    interviewType: interview.interviewType,
    difficulty: interview.difficulty ?? "",
    scheduledAt: interview.scheduledAt,
    durationMinutes: interview.durationMinutes,
    notes: interview.notes ?? "",
    checklist: interview.checklist,
    ...changes,
  };
}
