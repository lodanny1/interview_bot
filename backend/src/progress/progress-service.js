// Performance Progress Tracking (Issue #36).
//
// Builds the user's progress across completed interviews from the feedback
// reports that are already saved with each interview (Issues #30, #31, #26).
// Nothing is generated here and the AI is never called: every number comes
// from a stored, validated report.
//
//   1. Turn each completed interview into a "point": scored (its report is
//      READY and valid) or not scored (no report yet, unavailable, failed).
//   2. Interviews that aren't scored are listed with the reason, but never get
//      a made-up score and never count toward averages or trends (Scenario 3).
//   3. Summarize the scored interviews: averages, best, first vs latest, and a
//      trend that compares recent interviews with earlier ones.
//
// progress.status:
//   no_interviews         no completed interviews yet
//   no_scored_interviews  completed interviews exist, but none has a score
//   baseline              one scored interview: shown as the starting point,
//                         no trend yet
//   ready                 two or more scored interviews: full progress

const { CATEGORIES } = require("../feedback/feedback-report-service");

// Size of the "recent" window when comparing recent vs earlier interviews.
const RECENT_WINDOW = 3;

// A change smaller than this (in score points) counts as steady.
const TREND_THRESHOLD = 5;

const MAX_TITLE_CHARS = 200;

function isScore(value) {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function isPercentage(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function average(values) {
  if (values.length === 0) return null;
  return round1(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function cleanTitle(value) {
  if (typeof value !== "string" || !value.trim()) return "Untitled interview";
  const trimmed = value.trim();
  return trimmed.length > MAX_TITLE_CHARS ? `${trimmed.slice(0, MAX_TITLE_CHARS)}…` : trimmed;
}

// Category scores keyed by category key; invalid or missing scores are left out.
function readCategoryScores(rawCategories) {
  const scores = {};
  if (!Array.isArray(rawCategories)) return scores;

  for (const item of rawCategories) {
    if (!item || typeof item !== "object") continue;
    const known = CATEGORIES.some((category) => category.key === item.key);
    if (known && isScore(item.score) && !(item.key in scores)) {
      scores[item.key] = item.score;
    }
  }

  return scores;
}

function readFillerPercentage(fillerMetrics) {
  if (!fillerMetrics || fillerMetrics.status !== "ready") return null;
  const value = fillerMetrics.data?.fillerPercentage;
  return isPercentage(value) ? round1(value) : null;
}

const ROW_STATUS = {
  GENERATING: "generating",
  UNAVAILABLE: "unavailable",
  FAILED: "failed",
};

// One completed interview, scored or not.
function toInterviewPoint(row) {
  const base = {
    sessionId: row.session_id,
    title: cleanTitle(row.title),
    focusArea: typeof row.focus_area === "string" ? row.focus_area : null,
    mode: typeof row.mode === "string" ? row.mode : null,
    completedAt: toIso(row.completed_at) || toIso(row.created_at),
  };

  const notScored = (status, reason = null) => ({
    ...base,
    scored: false,
    status,
    reason,
    overallScore: null,
    categoryScores: {},
    questionsAnswered: null,
    fillerPercentage: null,
  });

  if (!row.report_status) return notScored("not_generated");

  if (row.report_status !== "READY") {
    return notScored(ROW_STATUS[row.report_status] || "failed", row.unavailable_reason || null);
  }

  // A READY row whose score doesn't check out is treated as unavailable,
  // never patched up with a guessed number.
  if (!isScore(row.overall_score)) {
    return notScored("unavailable", "invalid_report");
  }

  return {
    ...base,
    scored: true,
    status: "scored",
    reason: null,
    overallScore: row.overall_score,
    categoryScores: readCategoryScores(row.categories),
    questionsAnswered:
      Number.isInteger(row.questions_answered) && row.questions_answered >= 0
        ? row.questions_answered
        : null,
    fillerPercentage: readFillerPercentage(row.filler_metrics),
  };
}

function trendFromDelta(delta) {
  if (delta === null) return null;
  if (delta >= TREND_THRESHOLD) return "improving";
  if (delta <= -TREND_THRESHOLD) return "declining";
  return "steady";
}

// Compares the average of the most recent interviews with the average of the
// ones before them. With two interviews this is simply latest vs first.
function recentVsEarlier(values) {
  if (values.length < 2) return null;

  const window = Math.min(RECENT_WINDOW, Math.floor(values.length / 2));
  const recent = values.slice(-window);
  const earlier = values.slice(0, values.length - window);

  const recentAverage = average(recent);
  const earlierAverage = average(earlier);

  return {
    recentAverage,
    earlierAverage,
    recentCount: recent.length,
    delta: round1(recentAverage - earlierAverage),
  };
}

function summarizeOverall(scored) {
  if (scored.length === 0) return null;

  const scores = scored.map((point) => point.overallScore);
  const comparison = recentVsEarlier(scores);

  return {
    averageScore: average(scores),
    bestScore: Math.max(...scores),
    firstScore: scores[0],
    latestScore: scores[scores.length - 1],
    change: scores.length >= 2 ? scores[scores.length - 1] - scores[0] : null,
    recentAverage: comparison ? comparison.recentAverage : null,
    earlierAverage: comparison ? comparison.earlierAverage : null,
    trendDelta: comparison ? comparison.delta : null,
    trend: comparison ? trendFromDelta(comparison.delta) : null,
  };
}

function summarizeCategories(scored) {
  return CATEGORIES.map((category) => {
    const scores = scored
      .map((point) => point.categoryScores[category.key])
      .filter(isScore);

    const comparison = recentVsEarlier(scores);

    return {
      key: category.key,
      label: category.label,
      scoredInterviews: scores.length,
      averageScore: average(scores),
      firstScore: scores.length ? scores[0] : null,
      latestScore: scores.length ? scores[scores.length - 1] : null,
      change: scores.length >= 2 ? scores[scores.length - 1] - scores[0] : null,
      trend: comparison ? trendFromDelta(comparison.delta) : null,
    };
  });
}

// Filler words: lower is better, so the trend is flipped.
function summarizeFillers(scored) {
  const values = scored
    .map((point) => point.fillerPercentage)
    .filter((value) => value !== null);

  if (values.length === 0) return null;

  const comparison = recentVsEarlier(values);

  return {
    measuredInterviews: values.length,
    averagePercentage: average(values),
    firstPercentage: values[0],
    latestPercentage: values[values.length - 1],
    change: values.length >= 2 ? round1(values[values.length - 1] - values[0]) : null,
    // A 1-point drop in filler percentage is meaningful, unlike scores.
    trend: comparison
      ? comparison.delta <= -1
        ? "improving"
        : comparison.delta >= 1
          ? "declining"
          : "steady"
      : null,
  };
}

function compareByCompletedAt(a, b) {
  const aTime = a.completedAt ? Date.parse(a.completedAt) : 0;
  const bTime = b.completedAt ? Date.parse(b.completedAt) : 0;
  return aTime - bTime;
}

// rows: completed interviews joined with their feedback report
// (progress-repository.js). Returns the progress object sent to the client.
function buildPerformanceProgress(rows, { now = new Date() } = {}) {
  const interviews = (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.session_id)
    .map(toInterviewPoint)
    .sort(compareByCompletedAt);

  const scored = interviews.filter((point) => point.scored);

  let status;
  if (interviews.length === 0) status = "no_interviews";
  else if (scored.length === 0) status = "no_scored_interviews";
  else if (scored.length === 1) status = "baseline";
  else status = "ready";

  return {
    status,
    totals: {
      completedInterviews: interviews.length,
      scoredInterviews: scored.length,
      unscoredInterviews: interviews.length - scored.length,
    },
    overall: summarizeOverall(scored),
    categories: summarizeCategories(scored),
    fillers: summarizeFillers(scored),
    interviews,
    calculatedAt: toIso(now),
  };
}

module.exports = {
  RECENT_WINDOW,
  TREND_THRESHOLD,
  buildPerformanceProgress,
  recentVsEarlier,
  toInterviewPoint,
  trendFromDelta,
};
