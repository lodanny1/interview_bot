import { describe, expect, it } from "vitest";

import {
  countdownLabel,
  daysUntil,
  focusTip,
  formatInterviewDate,
  isInterviewDate,
  parseReadinessOverviewResponse,
  parseReadinessSummary,
  parseSessionReadinessResponse,
  sortByInterviewDate,
  targetJobName,
  type JobReadiness,
} from "@/lib/readiness/readiness-state";

const targetJob = {
  id: "job-1",
  jobTitle: "Software Engineer",
  company: "Acme",
  interviewDate: "2026-12-15",
};

// What the backend's calculator returns (backend/src/readiness/readiness-calculator.js).
const readySummary = {
  version: 1,
  status: "ready",
  readinessScore: 70,
  level: "nearly_ready",
  latestScore: 80,
  sessionsCounted: 2,
  windowSize: 5,
  confidence: "early",
  practice: { finished: 3, inProgress: 0, scored: 2, awaitingFeedback: 1, notScorable: 0 },
  categories: [
    { key: "relevance", label: "Relevance", average: 80, sessions: 2 },
    { key: "examples", label: "Specific examples", average: 60, sessions: 2 },
  ],
  focus: { key: "examples", label: "Specific examples", average: 60 },
  strongest: { key: "relevance", label: "Relevance", average: 80 },
  basedOn: [
    { sessionId: "s2", title: "Second", completedAt: "2026-11-25T15:20:00.000Z", overallScore: 80 },
    { sessionId: "s1", title: "First", completedAt: "2026-11-20T15:20:00.000Z", overallScore: 60 },
  ],
};

const noScoresSummary = {
  version: 1,
  status: "no_scores",
  readinessScore: null,
  level: null,
  latestScore: null,
  sessionsCounted: 0,
  windowSize: 5,
  confidence: null,
  practice: { finished: 1, inProgress: 0, scored: 0, awaitingFeedback: 0, notScorable: 1 },
  categories: [],
  focus: null,
  strongest: null,
  basedOn: [],
};

describe("parseReadinessSummary", () => {
  it("reads a ready summary", () => {
    const summary = parseReadinessSummary(readySummary);

    expect(summary).toMatchObject({
      status: "ready",
      readinessScore: 70,
      level: "nearly_ready",
      latestScore: 80,
      confidence: "early",
      sessionsCounted: 2,
      focus: { key: "examples", average: 60 },
    });
    expect(summary?.basedOn).toHaveLength(2);
    expect(summary?.practice.awaitingFeedback).toBe(1);
  });

  it("reads a no_scores summary without inventing a score", () => {
    const summary = parseReadinessSummary(noScoresSummary);

    expect(summary?.status).toBe("no_scores");
    expect(summary?.readinessScore).toBeNull();
    expect(summary?.level).toBeNull();
    expect(summary?.practice.notScorable).toBe(1);
  });

  it("rejects a ready summary without a valid score", () => {
    expect(parseReadinessSummary({ ...readySummary, readinessScore: null })).toBeNull();
    expect(parseReadinessSummary({ ...readySummary, readinessScore: 140 })).toBeNull();
    expect(parseReadinessSummary({ ...readySummary, readinessScore: "70" })).toBeNull();
    expect(
      parseReadinessSummary({ ...readySummary, sessionsCounted: 0, basedOn: [] })
    ).toBeNull();
    expect(parseReadinessSummary({ ...readySummary, status: "great" })).toBeNull();
    expect(parseReadinessSummary("ready")).toBeNull();
  });

  it("keeps the level in line with the score", () => {
    expect(parseReadinessSummary({ ...readySummary, level: "superb" })?.level).toBe("nearly_ready");
    expect(parseReadinessSummary({ ...readySummary, readinessScore: 85, level: undefined })?.level).toBe(
      "ready"
    );
  });

  it("drops malformed list entries and counts", () => {
    const summary = parseReadinessSummary({
      ...readySummary,
      practice: { finished: -2, scored: "2" },
      categories: [{ key: "relevance", average: 101 }, null, { key: "clarity", average: 50 }],
      basedOn: [{ sessionId: "", overallScore: 50 }, ...readySummary.basedOn],
      focus: { key: "x" },
    });

    expect(summary?.practice).toEqual({
      finished: 0,
      inProgress: 0,
      scored: 0,
      awaitingFeedback: 0,
      notScorable: 0,
    });
    expect(summary?.categories).toEqual([{ key: "clarity", label: "clarity", average: 50 }]);
    expect(summary?.basedOn).toHaveLength(2);
    expect(summary?.focus).toBeNull();
  });
});

describe("parseSessionReadinessResponse", () => {
  function response(readiness: Record<string, unknown>) {
    return {
      readiness: {
        sessionId: "s2",
        targetJob: null,
        summary: null,
        computedAt: null,
        sessionFeedback: "ready",
        ...readiness,
      },
    };
  }

  it("reads every status", () => {
    expect(parseSessionReadinessResponse(response({ status: "not_completed" }))?.status).toBe(
      "not_completed"
    );
    expect(parseSessionReadinessResponse(response({ status: "not_attached" }))?.status).toBe(
      "not_attached"
    );
    expect(
      parseSessionReadinessResponse(response({ status: "pending_feedback", targetJob }))?.targetJob
    ).toEqual(targetJob);
    expect(
      parseSessionReadinessResponse(
        response({ status: "no_scores", targetJob, summary: noScoresSummary })
      )?.summary?.status
    ).toBe("no_scores");

    const ready = parseSessionReadinessResponse(
      response({
        status: "ready",
        targetJob,
        summary: readySummary,
        computedAt: "2026-11-30T12:00:00.000Z",
      })
    );
    expect(ready?.summary?.readinessScore).toBe(70);
    expect(ready?.computedAt).toBe("2026-11-30T12:00:00.000Z");
  });

  it("rejects a ready response without a valid summary or target job", () => {
    expect(parseSessionReadinessResponse(response({ status: "ready", targetJob }))).toBeNull();
    expect(
      parseSessionReadinessResponse(response({ status: "ready", summary: readySummary }))
    ).toBeNull();
    expect(
      parseSessionReadinessResponse(
        response({ status: "ready", targetJob, summary: noScoresSummary })
      )
    ).toBeNull();
  });

  it("rejects unknown statuses and missing ids", () => {
    expect(parseSessionReadinessResponse(response({ status: "done" }))).toBeNull();
    expect(parseSessionReadinessResponse({ readiness: { status: "ready" } })).toBeNull();
    expect(parseSessionReadinessResponse(null)).toBeNull();
  });

  it("ignores an invalid interview date instead of showing it", () => {
    const parsed = parseSessionReadinessResponse(
      response({ status: "pending_feedback", targetJob: { ...targetJob, interviewDate: "2026-02-30" } })
    );

    expect(parsed?.targetJob?.interviewDate).toBeNull();
  });
});

describe("parseReadinessOverviewResponse", () => {
  it("keeps valid items and marks unreadable summaries", () => {
    const items = parseReadinessOverviewResponse({
      readiness: [
        { targetJob, summary: readySummary },
        { targetJob: { ...targetJob, id: "job-2" }, summary: { status: "ready" } },
        { targetJob: { id: "", jobTitle: "x" }, summary: readySummary },
        "junk",
      ],
    });

    expect(items).toHaveLength(2);
    expect(items?.[0].summary?.readinessScore).toBe(70);
    expect(items?.[1].summary).toBeNull();
  });

  it("returns null for a malformed body", () => {
    expect(parseReadinessOverviewResponse({ readiness: "none" })).toBeNull();
    expect(parseReadinessOverviewResponse(null)).toBeNull();
  });
});

describe("dates", () => {
  const today = new Date(2026, 11, 2, 21, 30); // Dec 2, 2026, 9:30 PM local time

  it("counts calendar days from the viewer's today", () => {
    expect(daysUntil("2026-12-02", today)).toBe(0);
    expect(daysUntil("2026-12-03", today)).toBe(1);
    expect(daysUntil("2026-12-15", today)).toBe(13);
    expect(daysUntil("2026-11-30", today)).toBe(-2);
    expect(daysUntil("2027-01-01", today)).toBe(30);
    expect(daysUntil(null, today)).toBeNull();
    expect(daysUntil("2026-02-30", today)).toBeNull();
  });

  it("labels the countdown", () => {
    expect(countdownLabel(0)).toBe("Today");
    expect(countdownLabel(1)).toBe("Tomorrow");
    expect(countdownLabel(13)).toBe("In 13 days");
    expect(countdownLabel(-1)).toBe("Yesterday");
    expect(countdownLabel(-4)).toBe("4 days ago");
  });

  it("formats the date without shifting it by time zone", () => {
    expect(formatInterviewDate("2026-12-15", "en-US")).toBe("Tue, Dec 15, 2026");
    expect(formatInterviewDate("not a date", "en-US")).toBe("not a date");
  });

  it("checks for real calendar dates", () => {
    expect(isInterviewDate("2026-12-15")).toBe(true);
    expect(isInterviewDate("2026-02-29")).toBe(false);
    expect(isInterviewDate("2028-02-29")).toBe(true);
    expect(isInterviewDate("12/15/2026")).toBe(false);
    expect(isInterviewDate(null)).toBe(false);
  });

  it("sorts upcoming interviews first, then undated, then past", () => {
    const item = (id: string, interviewDate: string | null): JobReadiness => ({
      targetJob: { id, jobTitle: id, company: null, interviewDate },
      summary: null,
    });

    const sorted = sortByInterviewDate(
      [
        item("past-far", "2026-10-01"),
        item("undated", null),
        item("later", "2026-12-20"),
        item("past-near", "2026-11-28"),
        item("soon", "2026-12-04"),
        item("today", "2026-12-02"),
      ],
      today
    );

    expect(sorted.map((i) => i.targetJob.id)).toEqual([
      "today",
      "soon",
      "later",
      "undated",
      "past-near",
      "past-far",
    ]);
  });
});

describe("copy helpers", () => {
  it("has a tip for every feedback category and a fallback", () => {
    for (const key of ["relevance", "structure", "clarity", "examples"]) {
      expect(focusTip({ key, label: key, average: 50 }).length).toBeGreaterThan(20);
    }
    expect(focusTip({ key: "poise", label: "Poise", average: 50 })).toBe(
      "Focus your next practice on poise."
    );
  });

  it("names the target job", () => {
    expect(targetJobName(targetJob)).toBe("Software Engineer at Acme");
    expect(targetJobName({ jobTitle: "Analyst", company: null })).toBe("Analyst");
  });
});
