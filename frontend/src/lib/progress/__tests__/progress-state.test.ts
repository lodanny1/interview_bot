import { describe, expect, it } from "vitest";

import { parseProgressResponse, unscoredLabel } from "@/lib/progress/progress-state";

const overall = {
  averageScore: 65.3,
  bestScore: 78,
  firstScore: 52,
  latestScore: 78,
  change: 26,
  recentAverage: 74,
  earlierAverage: 56.5,
  trendDelta: 17.5,
  trend: "improving",
};

function point(id: string, extra: Record<string, unknown> = {}) {
  return {
    sessionId: id,
    title: `Interview ${id}`,
    completedAt: "2026-11-02T17:30:00.000Z",
    scored: true,
    status: "scored",
    overallScore: 60,
    categoryScores: { relevance: 70 },
    ...extra,
  };
}

describe("parseProgressResponse", () => {
  it("parses a ready progress response", () => {
    const progress = parseProgressResponse({
      progress: {
        status: "ready",
        overall,
        categories: [{ key: "structure", label: "Structure", scoredInterviews: 2, latestScore: 75, change: 30 }],
        fillers: null,
        interviews: [point("a"), point("b", { overallScore: 78 })],
      },
    });

    expect(progress?.status).toBe("ready");
    expect(progress?.overall?.change).toBe(26);
    expect(progress?.overall?.trend).toBe("improving");
    expect(progress?.categories[0].label).toBe("Structure");
    expect(progress?.totals).toEqual({ completedInterviews: 2, scoredInterviews: 2, unscoredInterviews: 0 });
  });

  it("never shows a score for an interview that isn't marked scored", () => {
    const progress = parseProgressResponse({
      progress: {
        status: "no_scored_interviews",
        overall: null,
        interviews: [
          point("a", { scored: false, status: "unavailable", reason: "no_answers", overallScore: 90 }),
          point("b", { scored: true, status: "scored", overallScore: 150 }),
        ],
      },
    });

    expect(progress?.interviews.map((p) => p.overallScore)).toEqual([null, null]);
    expect(progress?.interviews.map((p) => p.scored)).toEqual([false, false]);
    expect(progress?.totals.unscoredInterviews).toBe(2);
  });

  it("rejects bodies it can't trust", () => {
    expect(parseProgressResponse(null)).toBeNull();
    expect(parseProgressResponse({ progress: { status: "whatever" } })).toBeNull();
    // A ready status with no overall numbers is inconsistent.
    expect(parseProgressResponse({ progress: { status: "ready", overall: null, interviews: [] } })).toBeNull();
  });

  it("labels unscored interviews by reason", () => {
    expect(unscoredLabel({ status: "not_generated", reason: null })).toBe("No feedback report yet");
    expect(unscoredLabel({ status: "unavailable", reason: "not_enough_detail" })).toBe("Answers too short to score");
    expect(unscoredLabel({ status: "failed", reason: "ai_unavailable" })).toMatch(/retry/);
  });
});
