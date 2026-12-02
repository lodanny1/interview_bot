// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { OVERVIEW_COPY, ReadinessOverview } from "@/components/readiness/ReadinessOverview";
import { READINESS_MESSAGES } from "@/lib/readiness/readiness-state";

afterEach(cleanup);

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const ready = {
  status: "ready",
  readinessScore: 84,
  level: "ready",
  latestScore: 88,
  sessionsCounted: 3,
  windowSize: 5,
  confidence: "steady",
  practice: { finished: 3, inProgress: 0, scored: 3, awaitingFeedback: 0, notScorable: 0 },
  categories: [],
  focus: { key: "structure", label: "Structure", average: 76 },
  strongest: null,
  basedOn: [{ sessionId: "s1", title: "Practice", completedAt: null, overallScore: 88 }],
};

const empty = {
  status: "no_scores",
  practice: { finished: 0, inProgress: 0, scored: 0, awaitingFeedback: 0, notScorable: 0 },
};

describe("ReadinessOverview", () => {
  it("lists readiness for each interview, soonest first", async () => {
    stubFetch(
      reply(200, {
        readiness: [
          {
            targetJob: { id: "later", jobTitle: "Backend Developer", company: "Initech", interviewDate: "2099-03-01" },
            summary: empty,
          },
          {
            targetJob: { id: "soon", jobTitle: "Software Engineer", company: "Acme", interviewDate: "2099-01-10" },
            summary: ready,
          },
          {
            targetJob: { id: "broken", jobTitle: "Data Analyst", company: null, interviewDate: "2099-02-01" },
            summary: { status: "ready" },
          },
        ],
      })
    );

    render(<ReadinessOverview />);

    const list = await screen.findByRole("list", { name: "Readiness by interview" });
    const items = Array.from(list.children) as HTMLElement[];
    const names = items.map((item) => item.querySelector("p")?.textContent);
    expect(names).toEqual(["Software Engineer at Acme", "Data Analyst", "Backend Developer at Initech"]);

    expect(within(items[0]).getByLabelText("Readiness score 84 out of 100")).toBeTruthy();
    expect(within(items[0]).getByText("Interview ready")).toBeTruthy();
    expect(within(items[0]).queryByText(READINESS_MESSAGES.early)).toBeNull();
    expect(within(items[1]).getByText(READINESS_MESSAGES.summaryError)).toBeTruthy();
    expect(within(items[2]).getByText(READINESS_MESSAGES.noPractice)).toBeTruthy();
  });

  it("shows how to get started when nothing has a date yet", async () => {
    stubFetch(reply(200, { readiness: [] }));

    render(<ReadinessOverview />);

    expect(await screen.findByText(READINESS_MESSAGES.overviewEmpty)).toBeTruthy();
    expect(screen.getByRole("link", { name: OVERVIEW_COPY.addDate }).getAttribute("href")).toBe(
      "/target-job"
    );
    expect(screen.getByRole("link", { name: OVERVIEW_COPY.practice }).getAttribute("href")).toBe(
      "/interview/setup"
    );
  });

  it("shows an error with a retry instead of crashing", async () => {
    stubFetch(reply(503, { error: "down" }), reply(200, { readiness: [] }));

    render(<ReadinessOverview />);

    expect(await screen.findByText(READINESS_MESSAGES.loadError)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: OVERVIEW_COPY.retry }));

    expect(await screen.findByText(READINESS_MESSAGES.overviewEmpty)).toBeTruthy();
  });
});
