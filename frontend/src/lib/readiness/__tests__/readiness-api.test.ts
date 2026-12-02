import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockSession } from "@/lib/interview/interview-mock";
import {
  attachSessionToTargetJob,
  loadReadinessOverview,
  loadSessionReadiness,
} from "@/lib/readiness/readiness-api";

const SESSION_ID = "11111111-2222-3333-4444-555555555555";
const JOB_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function mockFetch(response: { status: number; body?: unknown } | Error) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    void _input;
    void _init;
    if (response instanceof Error) throw response;
    return new Response(JSON.stringify(response.body ?? {}), { status: response.status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const readyBody = {
  readiness: {
    sessionId: SESSION_ID,
    status: "ready",
    targetJob: { id: JOB_ID, jobTitle: "Engineer", company: null, interviewDate: "2026-12-15" },
    summary: {
      status: "ready",
      readinessScore: 72,
      level: "nearly_ready",
      latestScore: 72,
      sessionsCounted: 1,
      windowSize: 5,
      confidence: "early",
      practice: { finished: 1, inProgress: 0, scored: 1, awaitingFeedback: 0, notScorable: 0 },
      categories: [],
      focus: null,
      strongest: null,
      basedOn: [{ sessionId: SESSION_ID, title: "Practice", completedAt: null, overallScore: 72 }],
    },
    computedAt: "2026-11-30T12:00:00.000Z",
    sessionFeedback: "ready",
  },
};

describe("readiness API (backend)", () => {
  beforeEach(() => {
    vi.stubEnv("BACKEND_URL", "http://backend.test/");
    vi.stubEnv("USE_MOCK_DATA", "false");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("loads a session's readiness with the user's token and no caching", async () => {
    const fetchMock = mockFetch({ status: 200, body: readyBody });

    const result = await loadSessionReadiness("id-token", SESSION_ID);

    expect(result.ok && result.readiness.summary?.readinessScore).toBe(72);
    expect(fetchMock).toHaveBeenCalledWith(
      `http://backend.test/interviews/${SESSION_ID}/readiness`,
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer id-token" },
        cache: "no-store",
      })
    );
  });

  it("maps backend failures without passing on a made-up result", async () => {
    mockFetch({ status: 401 });
    expect(await loadSessionReadiness("t", SESSION_ID)).toEqual({ ok: false, reason: "unauthenticated" });

    mockFetch({ status: 404 });
    expect(await loadSessionReadiness("t", SESSION_ID)).toEqual({ ok: false, reason: "not-found" });

    mockFetch({ status: 500 });
    expect(await loadSessionReadiness("t", SESSION_ID)).toEqual({ ok: false, reason: "unavailable" });

    mockFetch({ status: 200, body: { readiness: { sessionId: SESSION_ID, status: "ready" } } });
    expect(await loadSessionReadiness("t", SESSION_ID)).toEqual({ ok: false, reason: "unavailable" });

    mockFetch(new Error("ECONNREFUSED"));
    expect(await loadSessionReadiness("t", SESSION_ID)).toEqual({ ok: false, reason: "unavailable" });
  });

  it("reports unavailable when BACKEND_URL isn't set", async () => {
    vi.stubEnv("BACKEND_URL", "");
    const fetchMock = mockFetch({ status: 200, body: readyBody });

    expect(await loadSessionReadiness("t", SESSION_ID)).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("links a session with PUT and the target job id", async () => {
    const fetchMock = mockFetch({
      status: 200,
      body: { session: { id: SESSION_ID, targetJobId: JOB_ID } },
    });

    const result = await attachSessionToTargetJob("id-token", SESSION_ID, JOB_ID);

    expect(result).toEqual({ ok: true, targetJobId: JOB_ID });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`http://backend.test/interviews/${SESSION_ID}/target-job`);
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ targetJobId: JOB_ID });
  });

  it("maps link failures", async () => {
    mockFetch({ status: 409, body: { code: "not_completed" } });
    expect(await attachSessionToTargetJob("t", SESSION_ID, JOB_ID)).toEqual({
      ok: false,
      reason: "not-completed",
    });

    mockFetch({ status: 404, body: { code: "target_job_not_found" } });
    expect(await attachSessionToTargetJob("t", SESSION_ID, JOB_ID)).toEqual({
      ok: false,
      reason: "target-job-not-found",
    });

    mockFetch({ status: 404, body: { code: "not_found" } });
    expect(await attachSessionToTargetJob("t", SESSION_ID, JOB_ID)).toEqual({
      ok: false,
      reason: "not-found",
    });

    mockFetch({ status: 400 });
    expect(await attachSessionToTargetJob("t", SESSION_ID, "x")).toEqual({ ok: false, reason: "invalid" });
  });

  it("loads the overview", async () => {
    mockFetch({ status: 200, body: { readiness: [{ targetJob: readyBody.readiness.targetJob, summary: readyBody.readiness.summary }] } });

    const result = await loadReadinessOverview("t");

    expect(result.ok && result.readiness).toHaveLength(1);
  });

  it("treats a malformed overview as unavailable", async () => {
    mockFetch({ status: 200, body: { readiness: "nope" } });

    expect(await loadReadinessOverview("t")).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("readiness API (mock mode)", () => {
  beforeEach(() => {
    vi.stubEnv("USE_MOCK_DATA", "true");
    vi.stubEnv("BACKEND_URL", "");
  });

  it("never calls the backend and keeps working", async () => {
    const fetchMock = mockFetch(new Error("should not be called"));
    const session = createMockSession({ goal: "general", title: "Mock practice", focusArea: "behavioral", mode: "text" });

    // An active mock session isn't finished yet.
    const active = await loadSessionReadiness("mock-token", session.id);
    expect(active.ok && active.readiness.status).toBe("not_completed");
    expect(await attachSessionToTargetJob("mock-token", session.id, null)).toEqual({
      ok: false,
      reason: "not-completed",
    });

    session.status = "COMPLETED";

    const ready = await loadSessionReadiness("mock-token", session.id);
    expect(ready.ok && ready.readiness.status).toBe("ready");

    expect(await attachSessionToTargetJob("mock-token", session.id, null)).toEqual({
      ok: true,
      targetJobId: null,
    });
    const unlinked = await loadSessionReadiness("mock-token", session.id);
    expect(unlinked.ok && unlinked.readiness.status).toBe("not_attached");

    const overview = await loadReadinessOverview("mock-token");
    expect(overview.ok && overview.readiness[0].summary?.status).toBe("ready");

    expect(await loadSessionReadiness("mock-token", "not-a-mock-id")).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
