const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  WINDOW_SIZE,
  calculateReadiness,
  levelFor,
  readReport,
} = require("./readiness-calculator");

// A saved feedback report (#30/#31) with the four standard categories.
function report(overallScore, { relevance, structure, clarity, examples } = {}) {
  const score = (value) => (value === undefined ? overallScore : value);

  return {
    version: 2,
    overallScore,
    summary: "Summary text.",
    categories: [
      { key: "relevance", label: "Relevance", score: score(relevance), comment: "" },
      { key: "structure", label: "Structure", score: score(structure), comment: "" },
      { key: "clarity", label: "Clarity", score: score(clarity), comment: "" },
      { key: "examples", label: "Specific examples", score: score(examples), comment: "" },
    ],
    strengths: [],
    improvements: [],
    questions: [],
    questionsAnswered: 3,
  };
}

let counter = 0;

// A practice session attached to the target job. day is the day of
// November 2026 it finished on.
function session(day, { status = "COMPLETED", feedbackStatus = "READY", score = 70, categories, reportOverride } = {}) {
  counter += 1;
  const at = `2026-11-${String(day).padStart(2, "0")}T15:00:00.000Z`;

  return {
    id: `session-${counter}`,
    title: `Practice ${day}`,
    status,
    startedAt: at,
    completedAt: status === "ACTIVE" || status === "PAUSED" ? null : at,
    feedbackStatus,
    report:
      reportOverride !== undefined
        ? reportOverride
        : feedbackStatus === "READY"
          ? report(score, categories)
          : null,
  };
}

describe("levelFor", () => {
  it("uses the feedback report's score bands", () => {
    assert.equal(levelFor(100), "ready");
    assert.equal(levelFor(80), "ready");
    assert.equal(levelFor(79), "nearly_ready");
    assert.equal(levelFor(60), "nearly_ready");
    assert.equal(levelFor(59), "developing");
    assert.equal(levelFor(40), "developing");
    assert.equal(levelFor(39), "not_ready");
    assert.equal(levelFor(0), "not_ready");
  });
});

describe("readReport", () => {
  it("keeps valid categories and drops broken ones", () => {
    const parsed = readReport({
      overallScore: 70,
      categories: [
        { key: "relevance", label: "Relevance", score: 80 },
        { key: "structure", score: 101 },
        { key: "", score: 50 },
        null,
        { key: "clarity", label: "  ", score: 60 },
      ],
    });

    assert.deepEqual(parsed, {
      overallScore: 70,
      categories: [
        { key: "relevance", label: "Relevance", score: 80 },
        { key: "clarity", label: "clarity", score: 60 },
      ],
    });
  });

  it("rejects a report without a valid overall score", () => {
    assert.equal(readReport(null), null);
    assert.equal(readReport("text"), null);
    assert.equal(readReport({ overallScore: "80" }), null);
    assert.equal(readReport({ overallScore: 70.5 }), null);
    assert.equal(readReport({ overallScore: -1 }), null);
  });
});

describe("calculateReadiness", () => {
  it("summarizes one scored practice session as an early estimate", () => {
    const only = session(3, { score: 72, categories: { examples: 55, relevance: 85 } });

    const summary = calculateReadiness([only]);

    assert.equal(summary.status, "ready");
    assert.equal(summary.readinessScore, 72);
    assert.equal(summary.level, "nearly_ready");
    assert.equal(summary.latestScore, 72);
    assert.equal(summary.sessionsCounted, 1);
    assert.equal(summary.confidence, "early");
    assert.deepEqual(summary.focus, { key: "examples", label: "Specific examples", average: 55 });
    assert.deepEqual(summary.strongest, { key: "relevance", label: "Relevance", average: 85 });
    assert.deepEqual(summary.basedOn, [
      {
        sessionId: only.id,
        title: "Practice 3",
        completedAt: "2026-11-03T15:00:00.000Z",
        overallScore: 72,
      },
    ]);
    assert.deepEqual(summary.practice, {
      finished: 1,
      inProgress: 0,
      scored: 1,
      awaitingFeedback: 0,
      notScorable: 0,
    });
  });

  it("averages the newest scored sessions and becomes steady at three", () => {
    const sessions = [
      session(1, { score: 40, categories: { structure: 30 } }),
      session(5, { score: 60, categories: { structure: 50 } }),
      session(9, { score: 80, categories: { structure: 70 } }),
    ];

    const summary = calculateReadiness(sessions);

    assert.equal(summary.readinessScore, 60);
    assert.equal(summary.level, "nearly_ready");
    assert.equal(summary.latestScore, 80);
    assert.equal(summary.confidence, "steady");
    assert.deepEqual(
      summary.basedOn.map((item) => item.title),
      ["Practice 9", "Practice 5", "Practice 1"]
    );
    assert.deepEqual(summary.focus, { key: "structure", label: "Structure", average: 50 });

    const relevance = summary.categories.find((c) => c.key === "relevance");
    assert.deepEqual(relevance, { key: "relevance", label: "Relevance", average: 60, sessions: 3 });
  });

  it("only uses the newest five scored sessions", () => {
    const sessions = [
      session(1, { score: 10 }),
      session(2, { score: 90 }),
      session(3, { score: 90 }),
      session(4, { score: 90 }),
      session(5, { score: 90 }),
      session(6, { score: 90 }),
    ];

    const summary = calculateReadiness(sessions);

    assert.equal(summary.sessionsCounted, WINDOW_SIZE);
    assert.equal(summary.readinessScore, 90);
    assert.equal(summary.level, "ready");
    assert.equal(summary.practice.scored, 6);
    assert.ok(!summary.basedOn.some((item) => item.title === "Practice 1"));
  });

  it("never scores sessions without a usable report", () => {
    const sessions = [
      session(1, { feedbackStatus: "UNAVAILABLE" }),
      session(2, { feedbackStatus: null }),
      session(3, { feedbackStatus: "GENERATING" }),
      session(4, { feedbackStatus: "FAILED" }),
      session(5, { reportOverride: { overallScore: "great" } }),
      session(6, { status: "ACTIVE", feedbackStatus: null }),
      session(7, { status: "PAUSED", feedbackStatus: null }),
    ];

    const summary = calculateReadiness(sessions);

    assert.equal(summary.status, "no_scores");
    assert.equal(summary.readinessScore, null);
    assert.equal(summary.level, null);
    assert.equal(summary.confidence, null);
    assert.equal(summary.focus, null);
    assert.deepEqual(summary.basedOn, []);
    assert.deepEqual(summary.practice, {
      finished: 5,
      inProgress: 2,
      scored: 0,
      awaitingFeedback: 3,
      notScorable: 2,
    });
  });

  it("counts abandoned sessions that have a report", () => {
    const summary = calculateReadiness([session(2, { status: "ABANDONED", score: 55 })]);

    assert.equal(summary.status, "ready");
    assert.equal(summary.readinessScore, 55);
  });

  it("returns no_scores for no sessions", () => {
    for (const input of [[], null, undefined, [null, {}]]) {
      const summary = calculateReadiness(input);

      assert.equal(summary.status, "no_scores");
      assert.equal(summary.practice.finished, 0);
    }
  });

  it("has no strongest category when every category is equal", () => {
    const summary = calculateReadiness([session(1, { score: 70 })]);

    assert.deepEqual(summary.focus, { key: "relevance", label: "Relevance", average: 70 });
    assert.equal(summary.strongest, null);
  });

  it("handles a report with no categories", () => {
    const summary = calculateReadiness([
      session(1, { reportOverride: { overallScore: 65, summary: "Old report" } }),
    ]);

    assert.equal(summary.readinessScore, 65);
    assert.deepEqual(summary.categories, []);
    assert.equal(summary.focus, null);
    assert.equal(summary.strongest, null);
  });

  it("as of a session, leaves out practice that finished after it", () => {
    const first = session(1, { score: 50 });
    const anchor = session(5, { score: 70 });
    const later = session(9, { score: 100 });
    const active = session(10, { status: "ACTIVE", feedbackStatus: null });

    const summary = calculateReadiness([later, first, anchor, active], {
      asOfSessionId: anchor.id,
    });

    assert.equal(summary.readinessScore, 60);
    assert.equal(summary.latestScore, 70);
    assert.deepEqual(
      summary.basedOn.map((item) => item.sessionId),
      [anchor.id, first.id]
    );
    assert.equal(summary.practice.finished, 2);
    assert.equal(summary.practice.inProgress, 0);
  });

  it("as of a session without a score, uses the earlier scored ones", () => {
    const first = session(1, { score: 64 });
    const anchor = session(5, { feedbackStatus: "UNAVAILABLE" });

    const summary = calculateReadiness([first, anchor], { asOfSessionId: anchor.id });

    assert.equal(summary.status, "ready");
    assert.equal(summary.readinessScore, 64);
    assert.equal(summary.practice.notScorable, 1);
    assert.ok(!summary.basedOn.some((item) => item.sessionId === anchor.id));
  });

  it("gives the same result for the same input in any order", () => {
    const sessions = [session(1, { score: 50 }), session(2, { score: 60 }), session(3, { score: 75 })];

    assert.deepEqual(
      calculateReadiness([...sessions].reverse()),
      calculateReadiness(sessions)
    );
  });
});
