// Interview Readiness Summary (Issue #34).
//
// Readiness for one real interview (a target job with an interview date),
// calculated from the practice sessions attached to that target job. It is
// deterministic: it only uses the scores that saved feedback reports (#30)
// already hold, and never calls the AI.
//
//   readinessScore  average overallScore of the last WINDOW_SIZE scored practice
//                   sessions (newest first)
//   level           the same bands as the feedback report's scores
//                   (frontend/src/lib/feedback/feedback-score.ts)
//   confidence      "early" until STEADY_MIN_SESSIONS sessions are scored
//   focus/strongest the lowest and highest category averages over those sessions
//
// A session only counts when its report is READY and its scores are valid.
// Anything else is counted as waiting or not scorable, never scored as a guess.
// With nothing scored, status is "no_scores" and every score field is null.

const READINESS_VERSION = 1;
const WINDOW_SIZE = 5;
const STEADY_MIN_SESSIONS = 3;

const FINISHED_STATUSES = new Set(["COMPLETED", "ABANDONED"]);
const IN_PROGRESS_STATUSES = new Set(["ACTIVE", "PAUSED"]);

// Feedback states that can still turn into a score: not requested yet,
// being generated, or failed (it can be retried).
const AWAITING_FEEDBACK = new Set([null, "GENERATING", "FAILED"]);

function isScore(value) {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function levelFor(score) {
  if (score >= 80) return "ready";
  if (score >= 60) return "nearly_ready";
  if (score >= 40) return "developing";
  return "not_ready";
}

// The parts of a saved feedback report that readiness uses, or null when the
// report doesn't have a valid overall score.
function readReport(report) {
  if (!report || typeof report !== "object" || !isScore(report.overallScore)) {
    return null;
  }

  const categories = [];

  for (const category of Array.isArray(report.categories) ? report.categories : []) {
    if (
      !category ||
      typeof category.key !== "string" ||
      !category.key ||
      !isScore(category.score)
    ) {
      continue;
    }

    categories.push({
      key: category.key,
      label:
        typeof category.label === "string" && category.label.trim()
          ? category.label.trim()
          : category.key,
      score: category.score,
    });
  }

  return { overallScore: report.overallScore, categories };
}

function timeOf(value) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

// When the session finished; sessions without a completion time fall back to
// when they started.
function finishedTime(session) {
  return timeOf(session.completedAt) ?? timeOf(session.startedAt) ?? 0;
}

function toIso(value) {
  const time = timeOf(value);
  return time === null ? null : new Date(time).toISOString();
}

// Newest first. Ties are broken by id so the result is always the same.
function newestFirst(a, b) {
  return finishedTime(b) - finishedTime(a) || String(a.id).localeCompare(String(b.id));
}

function averageCategories(scored) {
  const byKey = new Map();

  for (const item of scored) {
    for (const category of item.parsed.categories) {
      const entry = byKey.get(category.key);

      if (entry) {
        entry.total += category.score;
        entry.count += 1;
      } else {
        // Labels come from the newest report that has the category.
        byKey.set(category.key, {
          key: category.key,
          label: category.label,
          total: category.score,
          count: 1,
        });
      }
    }
  }

  return [...byKey.values()].map((entry) => ({
    key: entry.key,
    label: entry.label,
    average: Math.round(entry.total / entry.count),
    sessions: entry.count,
  }));
}

// Lowest average is the focus area, highest is the strongest. When every
// category has the same average there is no clear strongest one.
function pickFocusAndStrongest(categories) {
  if (categories.length === 0) return { focus: null, strongest: null };

  let focus = categories[0];
  let strongest = categories[0];

  for (const category of categories) {
    if (category.average < focus.average) focus = category;
    if (category.average > strongest.average) strongest = category;
  }

  const brief = ({ key, label, average }) => ({ key, label, average });

  return {
    focus: brief(focus),
    strongest: strongest.average > focus.average ? brief(strongest) : null,
  };
}

// sessions: every practice session attached to one target job:
//   { id, title, status, startedAt, completedAt, feedbackStatus, report }
//   feedbackStatus is the interview_feedback_reports status, or null when no
//   report has been requested.
// options.asOfSessionId: readiness as of that session, so only sessions that
//   finished at or before it count (used for the snapshot stored with it).
function calculateReadiness(sessions, { asOfSessionId = null } = {}) {
  const all = Array.isArray(sessions) ? sessions.filter((s) => s && s.id) : [];

  let inScope = all;

  if (asOfSessionId) {
    const anchor = all.find((s) => s.id === asOfSessionId);
    const cutoff = anchor ? finishedTime(anchor) : Infinity;

    inScope = all.filter(
      (s) =>
        FINISHED_STATUSES.has(s.status) &&
        (s.id === asOfSessionId || finishedTime(s) <= cutoff)
    );
  }

  const finished = inScope.filter((s) => FINISHED_STATUSES.has(s.status)).sort(newestFirst);

  const practice = {
    finished: finished.length,
    inProgress: asOfSessionId ? 0 : inScope.filter((s) => IN_PROGRESS_STATUSES.has(s.status)).length,
    scored: 0,
    awaitingFeedback: 0,
    notScorable: 0,
  };

  const scored = [];

  for (const session of finished) {
    const feedbackStatus = session.feedbackStatus || null;

    if (feedbackStatus === "READY") {
      const parsed = readReport(session.report);

      if (parsed) {
        scored.push({ session, parsed });
        practice.scored += 1;
      } else {
        practice.notScorable += 1;
      }
    } else if (AWAITING_FEEDBACK.has(feedbackStatus)) {
      practice.awaitingFeedback += 1;
    } else {
      // UNAVAILABLE: not enough material in that interview to score.
      practice.notScorable += 1;
    }
  }

  const recent = scored.slice(0, WINDOW_SIZE);

  const base = {
    version: READINESS_VERSION,
    windowSize: WINDOW_SIZE,
    practice,
  };

  if (recent.length === 0) {
    return {
      ...base,
      status: "no_scores",
      readinessScore: null,
      level: null,
      latestScore: null,
      sessionsCounted: 0,
      confidence: null,
      categories: [],
      focus: null,
      strongest: null,
      basedOn: [],
    };
  }

  const readinessScore = Math.round(
    recent.reduce((total, item) => total + item.parsed.overallScore, 0) / recent.length
  );

  const categories = averageCategories(recent);

  return {
    ...base,
    status: "ready",
    readinessScore,
    level: levelFor(readinessScore),
    latestScore: recent[0].parsed.overallScore,
    sessionsCounted: recent.length,
    confidence: recent.length >= STEADY_MIN_SESSIONS ? "steady" : "early",
    categories,
    ...pickFocusAndStrongest(categories),
    basedOn: recent.map(({ session, parsed }) => ({
      sessionId: session.id,
      title: typeof session.title === "string" ? session.title : "",
      completedAt: toIso(session.completedAt ?? session.startedAt),
      overallScore: parsed.overallScore,
    })),
  };
}

module.exports = {
  READINESS_VERSION,
  STEADY_MIN_SESSIONS,
  WINDOW_SIZE,
  calculateReadiness,
  levelFor,
  readReport,
};
