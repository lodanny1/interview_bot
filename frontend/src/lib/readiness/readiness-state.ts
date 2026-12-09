// Interview Readiness Summary (Issue #34). Shared contract for readiness
// toward a real interview date. Backend routes
// (backend/src/readiness/readiness-routes.js):
//   GET /interviews/:id/readiness   proxied at GET /api/interview/readiness?id=
//   PUT /interviews/:id/target-job  proxied at PUT /api/interview/readiness
//   GET /me/readiness               proxied at GET /api/interview/readiness/overview
// The interview date lives on the target job; practice sessions are attached
// to it. Safe to import from client and server code.

export const READINESS_API_URL = "/api/interview/readiness";
export const READINESS_OVERVIEW_API_URL = "/api/interview/readiness/overview";

export type ReadinessLevel = "ready" | "nearly_ready" | "developing" | "not_ready";

export type SessionReadinessStatus =
  | "not_completed"
  | "not_attached"
  | "pending_feedback"
  | "no_scores"
  | "ready";

export type SessionFeedbackState =
  | "not_generated"
  | "generating"
  | "ready"
  | "unavailable"
  | "failed";

export interface ReadinessTargetJob {
  id: string;
  jobTitle: string;
  company: string | null;
  // "YYYY-MM-DD", or null when no date is set.
  interviewDate: string | null;
}

export interface ReadinessCategory {
  key: string;
  label: string;
  average: number;
}

export interface ReadinessPractice {
  finished: number;
  inProgress: number;
  scored: number;
  awaitingFeedback: number;
  notScorable: number;
}

export interface ReadinessBasis {
  sessionId: string;
  title: string;
  completedAt: string | null;
  overallScore: number;
}

export interface ReadinessSummary {
  status: "ready" | "no_scores";
  // The score fields are null when status is "no_scores"; nothing is made up.
  readinessScore: number | null;
  level: ReadinessLevel | null;
  latestScore: number | null;
  confidence: "early" | "steady" | null;
  sessionsCounted: number;
  windowSize: number;
  practice: ReadinessPractice;
  categories: ReadinessCategory[];
  focus: ReadinessCategory | null;
  strongest: ReadinessCategory | null;
  basedOn: ReadinessBasis[];
}

export interface SessionReadiness {
  sessionId: string;
  status: SessionReadinessStatus;
  targetJob: ReadinessTargetJob | null;
  summary: ReadinessSummary | null;
  computedAt: string | null;
  // This session's own feedback report state.
  sessionFeedback: SessionFeedbackState | null;
}

export interface JobReadiness {
  targetJob: ReadinessTargetJob;
  // null when the backend sent a summary that couldn't be read.
  summary: ReadinessSummary | null;
}

export const READINESS_LEVELS: Record<
  ReadinessLevel,
  { label: string; ring: string; badge: string }
> = {
  ready: {
    label: "Interview ready",
    ring: "border-emerald-500",
    badge: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  nearly_ready: {
    label: "Almost ready",
    ring: "border-sky-500",
    badge: "bg-sky-50 text-sky-700 ring-sky-200",
  },
  developing: {
    label: "Getting there",
    ring: "border-amber-500",
    badge: "bg-amber-50 text-amber-800 ring-amber-200",
  },
  not_ready: {
    label: "Needs more practice",
    ring: "border-rose-500",
    badge: "bg-rose-50 text-rose-700 ring-rose-200",
  },
};

// Fixed coaching tips for the weakest feedback category. Keys match the
// feedback report's categories (backend/src/feedback/feedback-report-service.js).
export const FOCUS_TIPS: Record<string, string> = {
  relevance:
    "Answer the exact question first, then add detail. If a question is broad, say which part you're answering.",
  structure:
    "Give each answer a clear shape, such as Situation, Task, Action, Result, so it has a beginning, middle and end.",
  clarity: "Lead with your main point and keep answers short and direct. Cut filler and repetition.",
  examples:
    "Back up each answer with a specific example: what you did, how you did it, and the result, with numbers when you have them.",
};

export function focusTip(category: ReadinessCategory): string {
  return FOCUS_TIPS[category.key] ?? `Focus your next practice on ${category.label.toLowerCase()}.`;
}

export const READINESS_MESSAGES = {
  notCompleted: "Readiness is updated after you finish this interview.",
  notAttached:
    "This practice isn't linked to an interview date. Link it to a target job to see how ready you are for that interview.",
  pendingFeedback: "Readiness will update once this interview's feedback report is ready.",
  noScores:
    "None of the practice linked to this interview has a feedback score yet, so there's no readiness score. Finish a practice session with full answers and open its feedback report.",
  noPractice:
    "No practice is linked to this interview yet. Start a practice session and pick this target job under \"Saved Target Job\".",
  noDate: "No interview date set.",
  datePassed: "This interview date has passed.",
  early:
    "Early estimate. Practice at least 3 times for this interview for a steadier picture.",
  loadError: "We couldn't load your interview readiness.",
  summaryError: "Readiness isn't available for this interview right now.",
  overviewEmpty:
    "Add an interview date to a target job, then practice for it. Your readiness for each upcoming interview will show here.",
  sessionUnavailable:
    "This practice wasn't scored because its answers were too short to analyze, so it doesn't count toward readiness.",
  sessionFailed:
    "This practice isn't counted yet because its feedback report failed. Generate the report again to include it.",
  attachError: "We couldn't update the link for this practice. Please try again.",
  jobsError: "We couldn't load your target jobs.",
  noJobs: "You don't have any target jobs yet.",
} as const;

/* ------------------------------- Dates ------------------------------- */

const DAY_MS = 24 * 60 * 60 * 1000;

function dateParts(value: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return [year, month, day];
}

export function isInterviewDate(value: unknown): value is string {
  return typeof value === "string" && dateParts(value) !== null;
}

// Whole days from the viewer's today to the interview date: 0 is today,
// negative means it has passed. null for a missing or invalid date.
export function daysUntil(interviewDate: string | null, today: Date = new Date()): number | null {
  if (!interviewDate) return null;
  const parts = dateParts(interviewDate);
  if (!parts) return null;

  const [year, month, day] = parts;
  const target = Date.UTC(year, month - 1, day);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  return Math.round((target - now) / DAY_MS);
}

export function countdownLabel(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 1) return `In ${days} days`;
  if (days === -1) return "Yesterday";
  return `${-days} days ago`;
}

export function formatInterviewDate(interviewDate: string, locale?: string): string {
  const parts = dateParts(interviewDate);
  if (!parts) return interviewDate;

  const [year, month, day] = parts;

  return new Date(year, month - 1, day).toLocaleDateString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/* ------------------------------- Parsing ------------------------------- */

const LEVELS: ReadinessLevel[] = ["ready", "nearly_ready", "developing", "not_ready"];

const SESSION_STATUSES: SessionReadinessStatus[] = [
  "not_completed",
  "not_attached",
  "pending_feedback",
  "no_scores",
  "ready",
];

const FEEDBACK_STATES: SessionFeedbackState[] = [
  "not_generated",
  "generating",
  "ready",
  "unavailable",
  "failed",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isScore(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function levelFor(score: number): ReadinessLevel {
  if (score >= 80) return "ready";
  if (score >= 60) return "nearly_ready";
  if (score >= 40) return "developing";
  return "not_ready";
}

function parseTargetJob(raw: unknown): ReadinessTargetJob | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  if (typeof raw.jobTitle !== "string" || !raw.jobTitle.trim()) return null;

  return {
    id: raw.id,
    jobTitle: raw.jobTitle,
    company: typeof raw.company === "string" && raw.company.trim() ? raw.company : null,
    interviewDate: isInterviewDate(raw.interviewDate) ? raw.interviewDate : null,
  };
}

function parseCategory(raw: unknown): ReadinessCategory | null {
  if (!isRecord(raw) || typeof raw.key !== "string" || !raw.key || !isScore(raw.average)) {
    return null;
  }

  return {
    key: raw.key,
    label: typeof raw.label === "string" && raw.label.trim() ? raw.label : raw.key,
    average: raw.average,
  };
}

function parseBasis(raw: unknown): ReadinessBasis | null {
  if (!isRecord(raw) || typeof raw.sessionId !== "string" || !raw.sessionId) return null;
  if (!isScore(raw.overallScore)) return null;

  return {
    sessionId: raw.sessionId,
    title: typeof raw.title === "string" ? raw.title : "",
    completedAt: typeof raw.completedAt === "string" ? raw.completedAt : null,
    overallScore: raw.overallScore,
  };
}

function compact<T>(items: unknown, parse: (raw: unknown) => T | null): T[] {
  return Array.isArray(items)
    ? items.map(parse).filter((item): item is T => item !== null)
    : [];
}

// Returns null for anything malformed, including a "ready" summary without a
// valid score, so a bad response shows an error instead of a made-up result.
export function parseReadinessSummary(raw: unknown): ReadinessSummary | null {
  if (!isRecord(raw)) return null;

  const practiceRaw = isRecord(raw.practice) ? raw.practice : {};
  const practice: ReadinessPractice = {
    finished: count(practiceRaw.finished),
    inProgress: count(practiceRaw.inProgress),
    scored: count(practiceRaw.scored),
    awaitingFeedback: count(practiceRaw.awaitingFeedback),
    notScorable: count(practiceRaw.notScorable),
  };

  const windowSize = count(raw.windowSize) || 5;

  if (raw.status === "no_scores") {
    return {
      status: "no_scores",
      readinessScore: null,
      level: null,
      latestScore: null,
      confidence: null,
      sessionsCounted: 0,
      windowSize,
      practice,
      categories: [],
      focus: null,
      strongest: null,
      basedOn: [],
    };
  }

  if (raw.status !== "ready" || !isScore(raw.readinessScore)) return null;

  const basedOn = compact(raw.basedOn, parseBasis);
  const sessionsCounted = count(raw.sessionsCounted) || basedOn.length;
  if (sessionsCounted === 0) return null;

  return {
    status: "ready",
    readinessScore: raw.readinessScore,
    // The level always matches the score's band.
    level: LEVELS.includes(raw.level as ReadinessLevel)
      ? (raw.level as ReadinessLevel)
      : levelFor(raw.readinessScore),
    latestScore: isScore(raw.latestScore) ? raw.latestScore : null,
    confidence: raw.confidence === "steady" ? "steady" : "early",
    sessionsCounted,
    windowSize,
    practice,
    categories: compact(raw.categories, parseCategory),
    focus: parseCategory(raw.focus),
    strongest: parseCategory(raw.strongest),
    basedOn,
  };
}

// Accepts { readiness: {...} } or the readiness object itself.
export function parseSessionReadinessResponse(raw: unknown): SessionReadiness | null {
  if (!isRecord(raw)) return null;
  const body = isRecord(raw.readiness) ? raw.readiness : raw;

  if (typeof body.sessionId !== "string" || !body.sessionId) return null;
  if (!SESSION_STATUSES.includes(body.status as SessionReadinessStatus)) return null;

  const status = body.status as SessionReadinessStatus;
  const targetJob = parseTargetJob(body.targetJob);
  const summary = body.summary === null || body.summary === undefined
    ? null
    : parseReadinessSummary(body.summary);

  if (status === "ready" && (!targetJob || !summary || summary.status !== "ready")) {
    return null;
  }

  if ((status === "no_scores" || status === "pending_feedback") && !targetJob) {
    return null;
  }

  return {
    sessionId: body.sessionId,
    status,
    targetJob,
    summary: status === "ready" || status === "no_scores" ? summary : null,
    computedAt: typeof body.computedAt === "string" ? body.computedAt : null,
    sessionFeedback: FEEDBACK_STATES.includes(body.sessionFeedback as SessionFeedbackState)
      ? (body.sessionFeedback as SessionFeedbackState)
      : null,
  };
}

// Accepts { readiness: [...] }. Items without a valid target job are dropped;
// an item whose summary can't be read keeps summary: null.
export function parseReadinessOverviewResponse(raw: unknown): JobReadiness[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.readiness)) return null;

  const items: JobReadiness[] = [];

  for (const item of raw.readiness) {
    if (!isRecord(item)) continue;
    const targetJob = parseTargetJob(item.targetJob);
    if (!targetJob) continue;
    items.push({ targetJob, summary: parseReadinessSummary(item.summary) });
  }

  return items;
}

// Upcoming interviews first (soonest first), then ones without a date, then
// past ones (most recent first).
export function sortByInterviewDate(items: JobReadiness[], today: Date = new Date()): JobReadiness[] {
  const rank = (item: JobReadiness) => {
    const days = daysUntil(item.targetJob.interviewDate, today);
    if (days === null) return { group: 1, days: 0 };
    return days >= 0 ? { group: 0, days } : { group: 2, days: -days };
  };

  return [...items].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    return ra.group - rb.group || ra.days - rb.days || a.targetJob.jobTitle.localeCompare(b.targetJob.jobTitle);
  });
}

export function targetJobName(job: { jobTitle: string; company: string | null }): string {
  return job.company ? `${job.jobTitle} at ${job.company}` : job.jobTitle;
}
