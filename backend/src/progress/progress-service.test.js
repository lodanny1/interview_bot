const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildPerformanceProgress,
  recentVsEarlier,
  toInterviewPoint,
  trendFromDelta,
} = require("./progress-service");

let counter = 0;

// A completed interview row as progress-repository.js returns it.
function row({
  day,
  score,
  categories = { relevance: score, structure: score, clarity: score, examples: score },
  status = "READY",
  reason = null,
  filler = null,
  title,
} = {}) {
  counter += 1;
  const ready = status === "READY";

  return {
    session_id: `session-${counter}`,
    title: title ?? `Interview ${counter}`,
    focus_area: "behavioral",
    mode: "voice",
    created_at: new Date(`2026-11-${String(day).padStart(2, "0")}T17:00:00Z`),
    completed_at: new Date(`2026-11-${String(day).padStart(2, "0")}T17:30:00Z`),
    report_status: status,
    unavailable_reason: reason,
    overall_score: ready ? score : null,
    categories: ready
      ? Object.entries(categories).map(([key, value]) => ({ key, score: value }))
      : null,
    questions_answered: ready ? 4 : null,
    filler_metrics:
      filler === null
        ? null
        : { status: "ready", data: { fillerPercentage: filler } },
  };
}

test("no completed interviews gives an empty state, not zeros", () => {
  const progress = buildPerformanceProgress([]);

  assert.equal(progress.status, "no_interviews");
  assert.equal(progress.overall, null);
  assert.equal(progress.fillers, null);
  assert.deepEqual(progress.interviews, []);
  assert.ok(progress.categories.every((c) => c.averageScore === null));
});

test("interviews without a usable report are listed but never scored (Scenario 3)", () => {
  const progress = buildPerformanceProgress([
    { ...row({ day: 1 }), report_status: null },
    row({ day: 2, status: "UNAVAILABLE", reason: "not_enough_detail" }),
    row({ day: 3, status: "FAILED", reason: "ai_unavailable" }),
  ]);

  assert.equal(progress.status, "no_scored_interviews");
  assert.equal(progress.overall, null);
  assert.deepEqual(progress.totals, {
    completedInterviews: 3,
    scoredInterviews: 0,
    unscoredInterviews: 3,
  });
  assert.deepEqual(
    progress.interviews.map((i) => [i.status, i.reason, i.overallScore]),
    [
      ["not_generated", null, null],
      ["unavailable", "not_enough_detail", null],
      ["failed", "ai_unavailable", null],
    ]
  );
});

test("one scored interview is a baseline with no trend", () => {
  const progress = buildPerformanceProgress([row({ day: 5, score: 62 })]);

  assert.equal(progress.status, "baseline");
  assert.equal(progress.overall.latestScore, 62);
  assert.equal(progress.overall.change, null);
  assert.equal(progress.overall.trend, null);
});

test("tracks improvement across representative sessions", () => {
  const progress = buildPerformanceProgress([
    // Given out of order on purpose; points come back oldest first.
    row({ day: 20, score: 78, filler: 3.1, categories: { relevance: 82, structure: 75, clarity: 80, examples: 74 } }),
    row({ day: 2, score: 52, filler: 7.4, categories: { relevance: 60, structure: 45, clarity: 55, examples: 48 } }),
    row({ day: 9, score: 61, filler: 5.0, categories: { relevance: 66, structure: 58, clarity: 62, examples: 57 } }),
    row({ day: 12, status: "UNAVAILABLE", reason: "no_answers" }),
    row({ day: 15, score: 70, filler: 4.2, categories: { relevance: 74, structure: 66, clarity: 71, examples: 69 } }),
  ]);

  assert.equal(progress.status, "ready");
  assert.equal(progress.totals.scoredInterviews, 4);
  assert.equal(progress.totals.unscoredInterviews, 1);

  // Chronological, unscored one kept in place.
  assert.deepEqual(
    progress.interviews.map((i) => i.overallScore),
    [52, 61, null, 70, 78]
  );

  assert.equal(progress.overall.firstScore, 52);
  assert.equal(progress.overall.latestScore, 78);
  assert.equal(progress.overall.change, 26);
  assert.equal(progress.overall.bestScore, 78);
  assert.equal(progress.overall.averageScore, 65.3);
  // 4 scored: recent 2 (70, 78) vs earlier 2 (52, 61).
  assert.equal(progress.overall.recentAverage, 74);
  assert.equal(progress.overall.earlierAverage, 56.5);
  assert.equal(progress.overall.trend, "improving");

  const structure = progress.categories.find((c) => c.key === "structure");
  assert.equal(structure.label, "Structure");
  assert.equal(structure.firstScore, 45);
  assert.equal(structure.latestScore, 75);
  assert.equal(structure.change, 30);
  assert.equal(structure.trend, "improving");

  // Fewer filler words is better.
  assert.equal(progress.fillers.firstPercentage, 7.4);
  assert.equal(progress.fillers.latestPercentage, 3.1);
  assert.equal(progress.fillers.trend, "improving");
});

test("a declining run is reported as declining", () => {
  const progress = buildPerformanceProgress([
    row({ day: 1, score: 80 }),
    row({ day: 2, score: 64 }),
  ]);

  assert.equal(progress.overall.change, -16);
  assert.equal(progress.overall.trend, "declining");
});

test("a READY report with an invalid score is treated as unavailable", () => {
  const point = toInterviewPoint({ ...row({ day: 3, score: 70 }), overall_score: 140 });

  assert.equal(point.scored, false);
  assert.equal(point.status, "unavailable");
  assert.equal(point.reason, "invalid_report");
  assert.equal(point.overallScore, null);
});

test("bad category scores are dropped instead of guessed", () => {
  const point = toInterviewPoint({
    ...row({ day: 3, score: 70 }),
    categories: [
      { key: "relevance", score: 72 },
      { key: "clarity", score: "high" },
      { key: "made_up", score: 90 },
      null,
    ],
  });

  assert.deepEqual(point.categoryScores, { relevance: 72 });
});

test("trend helpers", () => {
  assert.equal(trendFromDelta(null), null);
  assert.equal(trendFromDelta(5), "improving");
  assert.equal(trendFromDelta(4.9), "steady");
  assert.equal(trendFromDelta(-5), "declining");

  assert.equal(recentVsEarlier([70]), null);
  // 7 values: window of 3 recent vs 4 earlier.
  assert.deepEqual(recentVsEarlier([50, 50, 50, 50, 80, 80, 80]), {
    recentAverage: 80,
    earlierAverage: 50,
    recentCount: 3,
    delta: 30,
  });
});
