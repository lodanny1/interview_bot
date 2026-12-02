// Validation for the Add Target Job Description form (Issue #09). Shared by
// the client form and the server action so both enforce the same rules. The
// backend has the same rules in backend/src/target-jobs/target-job-validation.js;
// keep the two in sync.

export const TARGET_JOB_LIMITS = {
  jobTitle: 120,
  company: 120,
  descriptionMinChars: 50,
  descriptionMinWords: 15,
  descriptionMaxChars: 10000,
  // Interview Readiness Summary (Issue #34): how far back or ahead the
  // optional interview date can be.
  interviewDatePastDays: 366,
  interviewDateFutureDays: 731,
} as const;

export interface TargetJobInput {
  jobTitle: string;
  // Optional; empty string when not given.
  company: string;
  description: string;
  // Optional real interview date, "YYYY-MM-DD" (Issue #34). Only set when the
  // form sent the field; "" clears a saved date.
  interviewDate?: string;
}

export type TargetJobFieldErrors = Partial<Record<keyof TargetJobInput, string>>;

export type TargetJobValidationResult =
  | { ok: true; data: TargetJobInput }
  | { ok: false; fieldErrors: TargetJobFieldErrors };

export const TARGET_JOB_VALIDATION_MESSAGES = {
  jobTitleRequired: "Job title is required.",
  jobTitleTooLong: `Job title must be ${TARGET_JOB_LIMITS.jobTitle} characters or fewer.`,
  companyTooLong: `Company must be ${TARGET_JOB_LIMITS.company} characters or fewer.`,
  descriptionRequired: "Paste the job description.",
  descriptionIsLink: "That looks like a link. Paste the job description text instead.",
  descriptionTooShort:
    "That's too short to be a full job description. Paste the whole posting, including responsibilities and qualifications.",
  descriptionTooLong: `The job description must be ${TARGET_JOB_LIMITS.descriptionMaxChars.toLocaleString("en-US")} characters or fewer. Remove extra sections like company benefits.`,
  descriptionUnreadable:
    "We couldn't read that as a job description. Paste the text from the job posting.",
  interviewDateInvalid: "Enter the interview date as a real date (YYYY-MM-DD).",
  interviewDateOutOfRange:
    "The interview date must be within the past year or the next two years.",
} as const;

const MSG = TARGET_JOB_VALIDATION_MESSAGES;

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// Windows line endings to \n, and no more than one blank line in a row.
export function normalizeDescription(value: unknown): string {
  return asTrimmedString(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

function isOnlyLink(text: string): boolean {
  return /^(https?:\/\/|www\.)\S+$/i.test(text);
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

// Mostly symbols or numbers (e.g. pasted binary or garbled text).
function looksUnreadable(text: string): boolean {
  const visible = text.replace(/\s/g, "");
  const letters = (visible.match(/\p{L}/gu) ?? []).length;
  return visible.length > 0 && letters / visible.length < 0.5;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Days since 1970-01-01 for a YYYY-MM-DD date, or null when it isn't a real
// calendar date (for example 2026-02-30).
function dayNumber(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return Math.round(time / DAY_MS);
}

// The optional interview date (Issue #34). Returns the message for an invalid
// date, or null when it's fine. Empty means "no date".
export function interviewDateError(value: unknown, today: Date = new Date()): string | null {
  const text = asTrimmedString(value);
  if (!text) return null;

  const day = dayNumber(text);
  if (day === null) return MSG.interviewDateInvalid;

  // A day of slack on each side, because "today" depends on the time zone.
  const todayDay = Math.floor(today.getTime() / DAY_MS);

  if (
    day < todayDay - TARGET_JOB_LIMITS.interviewDatePastDays - 1 ||
    day > todayDay + TARGET_JOB_LIMITS.interviewDateFutureDays + 1
  ) {
    return MSG.interviewDateOutOfRange;
  }

  return null;
}

export function validateTargetJob(
  input: {
    jobTitle?: unknown;
    company?: unknown;
    description?: unknown;
    interviewDate?: unknown;
  },
  { today = new Date() }: { today?: Date } = {}
): TargetJobValidationResult {
  const jobTitle = asTrimmedString(input.jobTitle);
  const company = asTrimmedString(input.company);
  const description = normalizeDescription(input.description);

  const fieldErrors: TargetJobFieldErrors = {};

  if (!jobTitle) {
    fieldErrors.jobTitle = MSG.jobTitleRequired;
  } else if (jobTitle.length > TARGET_JOB_LIMITS.jobTitle) {
    fieldErrors.jobTitle = MSG.jobTitleTooLong;
  }

  if (company.length > TARGET_JOB_LIMITS.company) {
    fieldErrors.company = MSG.companyTooLong;
  }

  if (!description) {
    fieldErrors.description = MSG.descriptionRequired;
  } else if (isOnlyLink(description)) {
    fieldErrors.description = MSG.descriptionIsLink;
  } else if (description.length > TARGET_JOB_LIMITS.descriptionMaxChars) {
    fieldErrors.description = MSG.descriptionTooLong;
  } else if (looksUnreadable(description)) {
    fieldErrors.description = MSG.descriptionUnreadable;
  } else if (
    description.length < TARGET_JOB_LIMITS.descriptionMinChars ||
    countWords(description) < TARGET_JOB_LIMITS.descriptionMinWords
  ) {
    fieldErrors.description = MSG.descriptionTooShort;
  }

  const hasInterviewDate = Object.prototype.hasOwnProperty.call(input, "interviewDate");
  const dateError = hasInterviewDate ? interviewDateError(input.interviewDate, today) : null;

  if (dateError) {
    fieldErrors.interviewDate = dateError;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    data: {
      jobTitle,
      company,
      description,
      ...(hasInterviewDate && { interviewDate: asTrimmedString(input.interviewDate) }),
    },
  };
}
