// Performance Progress Tracking (Issue #36).
// Shared contract for the progress view. Backend route: GET /progress
// (backend/src/progress/progress-routes.js). The app proxies it at
// /api/progress. Safe to import from client and server code.

export const PROGRESS_API_URL = "/api/progress";

export type ProgressStatus =
  | "no_interviews"
  | "no_scored_interviews"
  | "baseline"
  | "ready";

export type Trend = "improving" | "steady" | "declining";

export type InterviewPointStatus =
  | "scored"
  | "not_generated"
  | "generating"
  | "unavailable"
  | "failed";

export interface InterviewPoint {
  sessionId: string;
  title: string;
  focusArea: string | null;
  mode: string | null;
  completedAt: string | null;
  scored: boolean;
  status: InterviewPointStatus;
  reason: string | null;
  // null when not scored; no score is made up.
  overallScore: number | null;
  categoryScores: Record<string, number>;
  questionsAnswered: number | null;
  fillerPercentage: number | null;
}

export interface OverallProgress {
  averageScore: number;
  bestScore: number;
  firstScore: number;
  latestScore: number;
  change: number | null;
  recentAverage: number | null;
  earlierAverage: number | null;
  trendDelta: number | null;
  trend: Trend | null;
}

export interface CategoryProgress {
  key: string;
  label: string;
  scoredInterviews: number;
  averageScore: number | null;
  firstScore: number | null;
  latestScore: number | null;
  change: number | null;
  trend: Trend | null;
}

export interface FillerProgress {
  measuredInterviews: number;
  averagePercentage: number;
  firstPercentage: number;
  latestPercentage: number;
  change: number | null;
  trend: Trend | null;
}

export interface PerformanceProgress {
  status: ProgressStatus;
  totals: {
    completedInterviews: number;
    scoredInterviews: number;
    unscoredInterviews: number;
  };
  overall: OverallProgress | null;
  categories: CategoryProgress[];
  fillers: FillerProgress | null;
  interviews: InterviewPoint[];
  calculatedAt: string | null;
}

export const PROGRESS_MESSAGES = {
  noInterviews:
    "You haven't finished an interview yet. Complete one and your progress will show up here.",
  noScored:
    "None of your finished interviews has a feedback score yet, so there's nothing to track. Open an interview to generate its feedback report.",
  baseline:
    "This is your starting point. Finish another interview to see how you're improving.",
  loadError: "We couldn't load your progress right now.",
  unscoredNote: (count: number) =>
    `${count} finished interview${count === 1 ? " isn't" : "s aren't"} scored and ${count === 1 ? "isn't" : "aren't"} counted in your progress.`,
} as const;

// Why an interview has no score. Keys match the backend.
export function unscoredLabel(point: Pick<InterviewPoint, "status" | "reason">): string {
  switch (point.status) {
    case "not_generated":
      return "No feedback report yet";
    case "generating":
      return "Report generating";
    case "failed":
      return "Report failed — open to retry";
    case "unavailable":
      if (point.reason === "no_answers") return "No answers to score";
      if (point.reason === "not_enough_detail" || point.reason === "insufficient_evidence") {
        return "Answers too short to score";
      }
      return "Score unavailable";
    default:
      return "Not scored";
  }
}

export const TREND_LABELS: Record<Trend, string> = {
  improving: "Improving",
  steady: "Steady",
  declining: "Needs attention",
};

// ---- Parsing ---------------------------------------------------------------
// The response is checked here so a bad or partial body shows the error state
// instead of crashing the page (Scenario 2).

const STATUSES: ProgressStatus[] = ["no_interviews", "no_scored_interviews", "baseline", "ready"];
const TRENDS: Trend[] = ["improving", "steady", "declining"];
const POINT_STATUSES: InterviewPointStatus[] = [
  "scored",
  "not_generated",
  "generating",
  "unavailable",
  "failed",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isScore(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function trend(value: unknown): Trend | null {
  return TRENDS.includes(value as Trend) ? (value as Trend) : null;
}

function parsePoint(raw: unknown): InterviewPoint | null {
  if (!isRecord(raw) || typeof raw.sessionId !== "string" || !raw.sessionId) return null;

  const status = POINT_STATUSES.includes(raw.status as InterviewPointStatus)
    ? (raw.status as InterviewPointStatus)
    : "unavailable";

  // Only trust a score the backend marked as real and that is in range.
  const scored = raw.scored === true && status === "scored" && isScore(raw.overallScore);

  const categoryScores: Record<string, number> = {};
  if (scored && isRecord(raw.categoryScores)) {
    for (const [key, value] of Object.entries(raw.categoryScores)) {
      if (isScore(value)) categoryScores[key] = value;
    }
  }

  return {
    sessionId: raw.sessionId,
    title: str(raw.title) ?? "Untitled interview",
    focusArea: str(raw.focusArea),
    mode: str(raw.mode),
    completedAt: str(raw.completedAt),
    scored,
    status: scored ? "scored" : status === "scored" ? "unavailable" : status,
    reason: str(raw.reason),
    overallScore: scored ? (raw.overallScore as number) : null,
    categoryScores,
    questionsAnswered: scored ? num(raw.questionsAnswered) : null,
    fillerPercentage: scored ? num(raw.fillerPercentage) : null,
  };
}

function parseOverall(raw: unknown): OverallProgress | null {
  if (!isRecord(raw)) return null;

  const averageScore = num(raw.averageScore);
  const bestScore = num(raw.bestScore);
  const firstScore = num(raw.firstScore);
  const latestScore = num(raw.latestScore);

  if (averageScore === null || bestScore === null || firstScore === null || latestScore === null) {
    return null;
  }

  return {
    averageScore,
    bestScore,
    firstScore,
    latestScore,
    change: num(raw.change),
    recentAverage: num(raw.recentAverage),
    earlierAverage: num(raw.earlierAverage),
    trendDelta: num(raw.trendDelta),
    trend: trend(raw.trend),
  };
}

function parseCategory(raw: unknown): CategoryProgress | null {
  if (!isRecord(raw) || typeof raw.key !== "string") return null;

  return {
    key: raw.key,
    label: str(raw.label) ?? raw.key,
    scoredInterviews: count(raw.scoredInterviews),
    averageScore: num(raw.averageScore),
    firstScore: num(raw.firstScore),
    latestScore: num(raw.latestScore),
    change: num(raw.change),
    trend: trend(raw.trend),
  };
}

function parseFillers(raw: unknown): FillerProgress | null {
  if (!isRecord(raw)) return null;

  const averagePercentage = num(raw.averagePercentage);
  const firstPercentage = num(raw.firstPercentage);
  const latestPercentage = num(raw.latestPercentage);

  if (averagePercentage === null || firstPercentage === null || latestPercentage === null) {
    return null;
  }

  return {
    measuredInterviews: count(raw.measuredInterviews),
    averagePercentage,
    firstPercentage,
    latestPercentage,
    change: num(raw.change),
    trend: trend(raw.trend),
  };
}

function compact<T>(items: unknown, parse: (raw: unknown) => T | null): T[] {
  return Array.isArray(items)
    ? items.map(parse).filter((item): item is T => item !== null)
    : [];
}

// Accepts { progress } or the progress object itself. Returns null when the
// body can't be trusted.
export function parseProgressResponse(body: unknown): PerformanceProgress | null {
  const raw = isRecord(body) && isRecord(body.progress) ? body.progress : body;
  if (!isRecord(raw) || !STATUSES.includes(raw.status as ProgressStatus)) return null;

  const status = raw.status as ProgressStatus;
  const interviews = compact(raw.interviews, parsePoint);
  const overall = parseOverall(raw.overall);

  // A status that needs scores must come with them.
  if ((status === "baseline" || status === "ready") && !overall) return null;

  const scoredCount = interviews.filter((point) => point.scored).length;

  return {
    status,
    totals: {
      completedInterviews: interviews.length,
      scoredInterviews: scoredCount,
      unscoredInterviews: interviews.length - scoredCount,
    },
    overall: status === "baseline" || status === "ready" ? overall : null,
    categories: compact(raw.categories, parseCategory),
    fillers: parseFillers(raw.fillers),
    interviews,
    calculatedAt: str(raw.calculatedAt),
  };
}
