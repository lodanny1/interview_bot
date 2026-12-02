// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PICKER_COPY } from "@/components/readiness/AttachInterviewPicker";
import { READINESS_COPY, ReadinessSummaryCard } from "@/components/readiness/ReadinessSummaryCard";
import { FOCUS_TIPS, READINESS_MESSAGES } from "@/lib/readiness/readiness-state";

afterEach(cleanup);

const SESSION_ID = "11111111-2222-3333-4444-555555555555";

const targetJob = {
  id: "job-1",
  jobTitle: "Software Engineer",
  company: "Acme",
  interviewDate: "2099-12-15",
};

const readySummary = {
  status: "ready",
  readinessScore: 70,
  level: "nearly_ready",
  latestScore: 80,
  sessionsCounted: 2,
  windowSize: 5,
  confidence: "early",
  practice: { finished: 3, inProgress: 0, scored: 2, awaitingFeedback: 1, notScorable: 0 },
  categories: [],
  focus: { key: "examples", label: "Specific examples", average: 60 },
  strongest: { key: "relevance", label: "Relevance", average: 82 },
  basedOn: [
    { sessionId: SESSION_ID, title: "This practice", completedAt: "2026-11-25T15:20:00.000Z", overallScore: 80 },
    { sessionId: "older-session", title: "First practice", completedAt: "2026-11-20T15:20:00.000Z", overallScore: 60 },
  ],
};

function readiness(status: string, extra: Record<string, unknown> = {}) {
  return {
    readiness: {
      sessionId: SESSION_ID,
      status,
      targetJob: null,
      summary: null,
      computedAt: null,
      sessionFeedback: "ready",
      ...extra,
    },
  };
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

const jobsReply = () =>
  reply(200, {
    targetJobs: [
      { id: "job-1", job_title: "Software Engineer", company: "Acme", interview_date: "2099-12-15" },
      { id: "job-2", job_title: "Data Analyst", company: null, interview_date: null },
    ],
  });

// Each call takes the next response from the list.
function stubFetch(...responses: Array<Response | Error>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input;
    void init;
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("ReadinessSummaryCard", () => {
  it("shows readiness for the linked interview (Scenario 1)", async () => {
    const fetchMock = stubFetch(reply(200, readiness("ready", { targetJob, summary: readySummary })));

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByLabelText("Readiness score 70 out of 100")).toBeTruthy();
    expect(screen.getByText("Almost ready")).toBeTruthy();
    expect(screen.getByText("Software Engineer at Acme")).toBeTruthy();
    expect(screen.getByText(/Interview .*Dec 15, 2099/)).toBeTruthy();
    expect(screen.getByText(/Focus next: Specific examples/)).toBeTruthy();
    expect(screen.getByText(FOCUS_TIPS.examples)).toBeTruthy();
    expect(screen.getByText("Relevance")).toBeTruthy();
    expect(screen.getByText(READINESS_MESSAGES.early)).toBeTruthy();
    expect(screen.getByText(/1 waiting for feedback/)).toBeTruthy();
    // This practice isn't a link to itself; the earlier one is.
    expect(screen.getByText("(this one)")).toBeTruthy();
    expect(screen.getByRole("link", { name: "First practice" }).getAttribute("href")).toBe(
      "/interviews/older-session"
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      `/api/interview/readiness?id=${SESSION_ID}`
    );
  });

  it("doesn't load anything for an interview in progress (Scenario 3)", () => {
    const fetchMock = stubFetch();

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="PAUSED" />);

    expect(screen.getByText(READINESS_MESSAGES.notCompleted)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("waits for this interview's feedback, then reloads when it's ready", async () => {
    const fetchMock = stubFetch(
      reply(200, readiness("pending_feedback", { targetJob, sessionFeedback: "generating" })),
      reply(200, readiness("ready", { targetJob, summary: readySummary }))
    );

    const { rerender } = render(
      <ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" feedbackStatus={null} />
    );

    expect(await screen.findByText(READINESS_MESSAGES.pendingFeedback)).toBeTruthy();

    rerender(
      <ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" feedbackStatus="ready" />
    );

    expect(await screen.findByLabelText("Readiness score 70 out of 100")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("explains when no practice has a score yet, without making one up (Scenario 2)", async () => {
    stubFetch(
      reply(
        200,
        readiness("no_scores", {
          targetJob,
          sessionFeedback: "unavailable",
          summary: {
            status: "no_scores",
            practice: { finished: 1, inProgress: 0, scored: 0, awaitingFeedback: 0, notScorable: 1 },
          },
        })
      )
    );

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByText(READINESS_MESSAGES.noScores)).toBeTruthy();
    expect(screen.getByText(READINESS_MESSAGES.sessionUnavailable)).toBeTruthy();
    expect(screen.queryByLabelText(/Readiness score/)).toBeNull();
  });

  it("shows an error with a retry when readiness can't be loaded (Scenario 2)", async () => {
    stubFetch(
      reply(503, { error: "down" }),
      reply(200, readiness("ready", { targetJob, summary: readySummary }))
    );

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByText(READINESS_MESSAGES.loadError)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: READINESS_COPY.retry }));

    expect(await screen.findByLabelText("Readiness score 70 out of 100")).toBeTruthy();
  });

  it("treats a malformed response as an error, not a result", async () => {
    stubFetch(reply(200, readiness("ready", { targetJob, summary: { status: "ready" } })));

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByText(READINESS_MESSAGES.loadError)).toBeTruthy();
    expect(screen.queryByLabelText(/Readiness score/)).toBeNull();
  });

  it("links unlinked practice to a target job and reloads", async () => {
    const fetchMock = stubFetch(
      reply(200, readiness("not_attached")),
      jobsReply(),
      reply(200, { session: { id: SESSION_ID, targetJobId: "job-1" } }),
      reply(200, readiness("ready", { targetJob, summary: readySummary }))
    );

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByText(READINESS_MESSAGES.notAttached)).toBeTruthy();

    const select = await screen.findByLabelText(PICKER_COPY.label);
    expect(screen.getByRole("option", { name: /Data Analyst · no date/ })).toBeTruthy();

    await userEvent.selectOptions(select, "job-1");
    await userEvent.click(screen.getByRole("button", { name: PICKER_COPY.link }));

    expect(await screen.findByLabelText("Readiness score 70 out of 100")).toBeTruthy();

    const [url, init] = fetchMock.mock.calls[2];
    expect(url).toBe("/api/interview/readiness");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ sessionId: SESSION_ID, targetJobId: "job-1" });
  });

  it("can unlink practice from its interview", async () => {
    const fetchMock = stubFetch(
      reply(200, readiness("ready", { targetJob, summary: readySummary })),
      jobsReply(),
      reply(200, { session: { id: SESSION_ID, targetJobId: null } }),
      reply(200, readiness("not_attached"))
    );

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    await userEvent.click(await screen.findByRole("button", { name: READINESS_COPY.change }));
    await userEvent.click(await screen.findByRole("button", { name: PICKER_COPY.unlink }));

    expect(await screen.findByText(READINESS_MESSAGES.notAttached)).toBeTruthy();
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      sessionId: SESSION_ID,
      targetJobId: null,
    });
  });

  it("keeps the picker usable when linking fails", async () => {
    stubFetch(
      reply(200, readiness("not_attached")),
      jobsReply(),
      reply(503, { error: "We couldn't update this practice right now." })
    );

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    await userEvent.selectOptions(await screen.findByLabelText(PICKER_COPY.label), "job-2");
    expect(screen.getByText(PICKER_COPY.noDateNote)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: PICKER_COPY.link }));

    expect(await screen.findByText(READINESS_MESSAGES.attachError)).toBeTruthy();
    expect(screen.getByRole("button", { name: PICKER_COPY.link })).toBeTruthy();
  });

  it("explains when target jobs can't be loaded", async () => {
    stubFetch(reply(200, readiness("not_attached")), reply(503, { error: "Backend unavailable" }));

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByText(READINESS_MESSAGES.jobsError)).toBeTruthy();
  });

  it("points to Target Jobs when there are none", async () => {
    stubFetch(reply(200, readiness("not_attached")), reply(200, { targetJobs: [] }));

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    await waitFor(() => expect(screen.getByText(/You don't have any target jobs yet/)).toBeTruthy());
    expect(
      screen.getByRole("link", { name: "Add one with its interview date" }).getAttribute("href")
    ).toBe("/target-job");
  });

  it("offers to add a date when the target job has none", async () => {
    stubFetch(
      reply(
        200,
        readiness("ready", { targetJob: { ...targetJob, interviewDate: null }, summary: readySummary })
      )
    );

    render(<ReadinessSummaryCard sessionId={SESSION_ID} sessionStatus="COMPLETED" />);

    expect(await screen.findByText(READINESS_MESSAGES.noDate)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add one" }).getAttribute("href")).toBe("/target-job");
  });
});
