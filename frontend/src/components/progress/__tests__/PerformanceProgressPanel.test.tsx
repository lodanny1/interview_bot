// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PROGRESS_COPY, PerformanceProgressPanel } from "@/components/progress/PerformanceProgressPanel";
import { PROGRESS_MESSAGES } from "@/lib/progress/progress-state";

afterEach(cleanup);

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function stubFetch(...responses: Array<Response | Error>) {
  const fetchMock = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const categories = [
  { key: "relevance", label: "Relevance", scoredInterviews: 2, averageScore: 70, firstScore: 60, latestScore: 80, change: 20, trend: "improving" },
  { key: "structure", label: "Structure", scoredInterviews: 2, averageScore: 60, firstScore: 45, latestScore: 75, change: 30, trend: "improving" },
];

const readyProgress = {
  progress: {
    status: "ready",
    overall: {
      averageScore: 65,
      bestScore: 78,
      firstScore: 52,
      latestScore: 78,
      change: 26,
      recentAverage: 78,
      earlierAverage: 52,
      trendDelta: 26,
      trend: "improving",
    },
    categories,
    fillers: { measuredInterviews: 2, averagePercentage: 5.3, firstPercentage: 7.4, latestPercentage: 3.1, change: -4.3, trend: "improving" },
    interviews: [
      { sessionId: "s1", title: "Behavioral warm-up", completedAt: "2026-11-02T17:30:00.000Z", scored: true, status: "scored", overallScore: 52, categoryScores: {} },
      { sessionId: "s2", title: "Short attempt", completedAt: "2026-11-05T17:30:00.000Z", scored: false, status: "unavailable", reason: "not_enough_detail", overallScore: null, categoryScores: {} },
      { sessionId: "s3", title: "Google SWE mock", completedAt: "2026-11-20T17:30:00.000Z", scored: true, status: "scored", overallScore: 78, categoryScores: {} },
    ],
  },
};

describe("PerformanceProgressPanel", () => {
  it("shows progress, trend, skills, and each interview", async () => {
    stubFetch(reply(200, readyProgress));

    render(<PerformanceProgressPanel />);

    expect(await screen.findByText("Improving")).toBeTruthy();
    expect(screen.getByText("+26 since first")).toBeTruthy();
    expect(screen.getByRole("img", { name: `${PROGRESS_COPY.chart}: 52, 78` })).toBeTruthy();
    expect(screen.getByText("Structure")).toBeTruthy();
    expect(screen.getByText("+30")).toBeTruthy();
    expect(screen.getByText(/Filler words: 3.1%/)).toBeTruthy();

    // Unscored interview is listed with its reason, not a score (Scenario 3).
    expect(screen.getByText("Answers too short to score")).toBeTruthy();
    expect(screen.getByText(PROGRESS_MESSAGES.unscoredNote(1))).toBeTruthy();
    expect(screen.getByLabelText("Score 78 out of 100")).toBeTruthy();

    const link = screen.getByText("Google SWE mock").closest("a");
    expect(link?.getAttribute("href")).toBe("/interviews/s3");
  });

  it("shows a baseline message with one scored interview", async () => {
    stubFetch(
      reply(200, {
        progress: {
          ...readyProgress.progress,
          status: "baseline",
          overall: { ...readyProgress.progress.overall, change: null, trend: null, latestScore: 61 },
          interviews: [readyProgress.progress.interviews[0]],
        },
      })
    );

    render(<PerformanceProgressPanel />);

    expect(await screen.findByText(PROGRESS_MESSAGES.baseline)).toBeTruthy();
    expect(screen.getByText("Your starting point")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows an empty state with no completed interviews", async () => {
    stubFetch(reply(200, { progress: { status: "no_interviews", overall: null, categories: [], interviews: [] } }));

    render(<PerformanceProgressPanel />);

    expect(await screen.findByText(PROGRESS_MESSAGES.noInterviews)).toBeTruthy();
    expect(screen.getByText(PROGRESS_COPY.start).closest("a")?.getAttribute("href")).toBe("/interview/setup");
  });

  it("shows an error without crashing and can retry (Scenario 2)", async () => {
    const fetchMock = stubFetch(reply(503, { error: "down" }), reply(200, readyProgress));

    render(<PerformanceProgressPanel />);

    expect(await screen.findByText(PROGRESS_MESSAGES.loadError)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: PROGRESS_COPY.retry }));

    expect(await screen.findByText("Improving")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a malformed response as an error", async () => {
    stubFetch(reply(200, { progress: { status: "ready" } }));

    render(<PerformanceProgressPanel />);

    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
