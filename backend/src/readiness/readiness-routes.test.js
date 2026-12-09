const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");

const { createReadinessRouter, stableStringify } = require("./readiness-routes");

const SESSION_ID = "11111111-2222-3333-4444-555555555555";
const EARLIER_ID = "11111111-2222-3333-4444-000000000001";
const JOB_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const OTHER_JOB_ID = "aaaaaaaa-bbbb-cccc-dddd-000000000002";
const UNDATED_JOB_ID = "aaaaaaaa-bbbb-cccc-dddd-000000000003";
const UNUSED_JOB_ID = "aaaaaaaa-bbbb-cccc-dddd-000000000004";

async function withServer(router, run) {
  const app = express();
  app.use(express.json());
  app.use(router);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

function activeAuth() {
  return async () => ({ ok: true, user: { id: "user-123", access_tier: "PREMIUM" } });
}

function report(overallScore) {
  return {
    overallScore,
    summary: "Summary.",
    categories: [
      { key: "relevance", label: "Relevance", score: overallScore + 10 },
      { key: "examples", label: "Specific examples", score: overallScore - 10 },
    ],
  };
}

const JOBS = {
  [JOB_ID]: {
    id: JOB_ID,
    job_title: "Software Engineer",
    company: "Acme",
    interview_date: "2026-12-15",
  },
  [OTHER_JOB_ID]: {
    id: OTHER_JOB_ID,
    job_title: "Data Analyst",
    company: null,
    interview_date: "2026-12-05",
  },
  [UNDATED_JOB_ID]: {
    id: UNDATED_JOB_ID,
    job_title: "Backend Developer",
    company: "Initech",
    interview_date: null,
  },
  [UNUSED_JOB_ID]: {
    id: UNUSED_JOB_ID,
    job_title: "No practice, no date",
    company: null,
    interview_date: null,
  },
};

// In-memory stand-in for readiness-repository.js. sessions holds the
// attached-session view; attachments maps session id -> session info.
function memoryRepo({
  status = "COMPLETED",
  targetJobId = JOB_ID,
  feedbackStatus = "READY",
  sessions,
  snapshot = null,
} = {}) {
  const state = {
    snapshot,
    saves: [],
    attachCalls: [],
    session: { id: SESSION_ID, status, targetJobId, feedbackStatus },
  };

  const attached =
    sessions ||
    [
      {
        id: EARLIER_ID,
        targetJobId: JOB_ID,
        title: "First practice",
        status: "COMPLETED",
        startedAt: "2026-11-20T15:00:00.000Z",
        completedAt: "2026-11-20T15:20:00.000Z",
        feedbackStatus: "READY",
        report: report(60),
      },
      {
        id: SESSION_ID,
        targetJobId: JOB_ID,
        title: "Second practice",
        status,
        startedAt: "2026-11-25T15:00:00.000Z",
        completedAt: "2026-11-25T15:20:00.000Z",
        feedbackStatus,
        report: feedbackStatus === "READY" ? report(80) : null,
      },
    ];

  return {
    state,
    getSessionAttachment: async (userId, sessionId) =>
      sessionId === SESSION_ID ? state.session : null,
    listSessionsForTargetJob: async (userId, jobId) =>
      attached.filter((s) => s.targetJobId === jobId),
    listAttachedSessions: async () => attached,
    getReadinessSnapshot: async () => state.snapshot,
    saveReadinessSnapshot: async ({ sessionId, targetJobId: jobId, summary }) => {
      state.saves.push({ sessionId, targetJobId: jobId, summary });
      // Simulate JSONB: keys come back in a different order.
      const reordered = JSON.parse(stableStringify(summary));
      state.snapshot = {
        session_id: sessionId,
        target_job_id: jobId,
        summary: reordered,
        computed_at: "2026-11-30T12:00:00.000Z",
      };
      return state.snapshot;
    },
    setSessionTargetJob: async ({ userId, sessionId, targetJobId: jobId }) => {
      state.attachCalls.push({ userId, sessionId, targetJobId: jobId });
      state.session = { ...state.session, targetJobId: jobId };
      return { id: sessionId, targetJobId: jobId };
    },
  };
}

function router({ repository = memoryRepo(), jobs = JOBS, logger } = {}) {
  return createReadinessRouter({
    requireActiveUser: activeAuth(),
    repository,
    getTargetJobById: async (userId, id) => jobs[id] || null,
    listTargetJobs: async () => Object.values(jobs),
    logger: logger || { error: () => {} },
  });
}

async function getJson(url) {
  const response = await fetch(url);
  return { status: response.status, body: await response.json() };
}

async function putJson(url, body) {
  const response = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("GET readiness returns the summary as of this session and stores it", async () => {
  const repository = memoryRepo();

  await withServer(router({ repository }), async (base) => {
    const { status, body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

    assert.equal(status, 200);
    assert.equal(body.readiness.status, "ready");
    assert.equal(body.readiness.sessionFeedback, "ready");
    assert.deepEqual(body.readiness.targetJob, {
      id: JOB_ID,
      jobTitle: "Software Engineer",
      company: "Acme",
      interviewDate: "2026-12-15",
    });
    assert.equal(body.readiness.summary.readinessScore, 70);
    assert.equal(body.readiness.summary.latestScore, 80);
    assert.equal(body.readiness.summary.focus.key, "examples");
    assert.equal(body.readiness.computedAt, "2026-11-30T12:00:00.000Z");
    assert.equal(repository.state.saves.length, 1);
    assert.equal(repository.state.saves[0].targetJobId, JOB_ID);
  });
});

test("GET readiness reuses a stored snapshot whose inputs haven't changed", async () => {
  const repository = memoryRepo();

  await withServer(router({ repository }), async (base) => {
    await getJson(`${base}/interviews/${SESSION_ID}/readiness`);
    const second = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

    assert.equal(second.body.readiness.status, "ready");
    assert.equal(repository.state.saves.length, 1);
  });
});

test("GET readiness recalculates a stored snapshot that no longer matches", async () => {
  const repository = memoryRepo({
    snapshot: {
      session_id: SESSION_ID,
      target_job_id: JOB_ID,
      summary: { status: "ready", readinessScore: 12 },
      computed_at: "2026-11-01T00:00:00.000Z",
    },
  });

  await withServer(router({ repository }), async (base) => {
    const { body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

    assert.equal(body.readiness.summary.readinessScore, 70);
    assert.equal(repository.state.saves.length, 1);
  });
});

test("GET readiness for an unfinished interview says so and writes nothing", async () => {
  for (const status of ["ACTIVE", "PAUSED"]) {
    const repository = memoryRepo({ status, feedbackStatus: null });

    await withServer(router({ repository }), async (base) => {
      const { status: code, body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

      assert.equal(code, 200);
      assert.equal(body.readiness.status, "not_completed");
      assert.equal(body.readiness.summary, null);
      assert.equal(repository.state.saves.length, 0);
    });
  }
});

test("GET readiness for a session that isn't attached", async () => {
  const repository = memoryRepo({ targetJobId: null });

  await withServer(router({ repository }), async (base) => {
    const { body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

    assert.equal(body.readiness.status, "not_attached");
    assert.equal(body.readiness.targetJob, null);
    assert.equal(repository.state.saves.length, 0);
  });
});

test("GET readiness waits while this session's feedback is being made", async () => {
  for (const feedbackStatus of [null, "GENERATING"]) {
    const repository = memoryRepo({ feedbackStatus });

    await withServer(router({ repository }), async (base) => {
      const { body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

      assert.equal(body.readiness.status, "pending_feedback");
      assert.equal(body.readiness.targetJob.id, JOB_ID);
      assert.equal(body.readiness.summary, null);
      assert.equal(repository.state.saves.length, 0);
    });
  }
});

test("GET readiness without any usable score returns no_scores and stores nothing", async () => {
  const repository = memoryRepo({
    feedbackStatus: "UNAVAILABLE",
    sessions: [
      {
        id: SESSION_ID,
        targetJobId: JOB_ID,
        title: "Short practice",
        status: "COMPLETED",
        startedAt: "2026-11-25T15:00:00.000Z",
        completedAt: "2026-11-25T15:05:00.000Z",
        feedbackStatus: "UNAVAILABLE",
        report: null,
      },
    ],
  });

  await withServer(router({ repository }), async (base) => {
    const { body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

    assert.equal(body.readiness.status, "no_scores");
    assert.equal(body.readiness.sessionFeedback, "unavailable");
    assert.equal(body.readiness.summary.readinessScore, null);
    assert.equal(body.readiness.summary.practice.notScorable, 1);
    assert.equal(repository.state.saves.length, 0);
  });
});

test("GET readiness returns 404 for an unknown or malformed id", async () => {
  await withServer(router(), async (base) => {
    const unknown = await getJson(`${base}/interviews/99999999-2222-3333-4444-555555555555/readiness`);
    const malformed = await getJson(`${base}/interviews/not-a-uuid/readiness`);

    assert.equal(unknown.status, 404);
    assert.equal(malformed.status, 404);
  });
});

test("GET readiness returns 500 without details when the database fails", async () => {
  const repository = memoryRepo();
  repository.getSessionAttachment = async () => {
    throw new Error("connection refused");
  };

  await withServer(router({ repository }), async (base) => {
    const { status, body } = await getJson(`${base}/interviews/${SESSION_ID}/readiness`);

    assert.equal(status, 500);
    assert.equal(body.code, "unavailable");
    assert.doesNotMatch(JSON.stringify(body), /connection refused/);
  });
});

test("PUT target-job attaches a finished session to the user's target job", async () => {
  const repository = memoryRepo({ targetJobId: null });

  await withServer(router({ repository }), async (base) => {
    const { status, body } = await putJson(`${base}/interviews/${SESSION_ID}/target-job`, {
      targetJobId: OTHER_JOB_ID,
    });

    assert.equal(status, 200);
    assert.deepEqual(body.session, { id: SESSION_ID, targetJobId: OTHER_JOB_ID });
    assert.deepEqual(repository.state.attachCalls, [
      { userId: "user-123", sessionId: SESSION_ID, targetJobId: OTHER_JOB_ID },
    ]);
  });
});

test("PUT target-job with null detaches the session", async () => {
  const repository = memoryRepo();

  await withServer(router({ repository }), async (base) => {
    const { status, body } = await putJson(`${base}/interviews/${SESSION_ID}/target-job`, {
      targetJobId: null,
    });

    assert.equal(status, 200);
    assert.equal(body.session.targetJobId, null);
    assert.equal(repository.state.attachCalls[0].targetJobId, null);
  });
});

test("PUT target-job rejects a missing or malformed target job id", async () => {
  const repository = memoryRepo();

  await withServer(router({ repository }), async (base) => {
    for (const payload of [{}, { targetJobId: "" }, { targetJobId: "abc" }, { targetJobId: 42 }]) {
      const { status } = await putJson(`${base}/interviews/${SESSION_ID}/target-job`, payload);
      assert.equal(status, 400, JSON.stringify(payload));
    }

    assert.equal(repository.state.attachCalls.length, 0);
  });
});

test("PUT target-job won't attach someone else's or a missing target job", async () => {
  const repository = memoryRepo({ targetJobId: null });

  await withServer(router({ repository }), async (base) => {
    const { status, body } = await putJson(`${base}/interviews/${SESSION_ID}/target-job`, {
      targetJobId: "aaaaaaaa-bbbb-cccc-dddd-999999999999",
    });

    assert.equal(status, 404);
    assert.equal(body.code, "target_job_not_found");
    assert.equal(repository.state.attachCalls.length, 0);
  });
});

test("PUT target-job leaves an interview in progress alone", async () => {
  for (const status of ["ACTIVE", "PAUSED"]) {
    const repository = memoryRepo({ status, targetJobId: null, feedbackStatus: null });

    await withServer(router({ repository }), async (base) => {
      const response = await putJson(`${base}/interviews/${SESSION_ID}/target-job`, {
        targetJobId: JOB_ID,
      });

      assert.equal(response.status, 409);
      assert.equal(response.body.code, "not_completed");
      assert.equal(repository.state.attachCalls.length, 0);
    });
  }
});

test("GET /me/readiness lists dated or practiced target jobs, soonest first", async () => {
  const repository = memoryRepo({
    sessions: [
      {
        id: EARLIER_ID,
        targetJobId: JOB_ID,
        title: "Acme practice",
        status: "COMPLETED",
        startedAt: "2026-11-20T15:00:00.000Z",
        completedAt: "2026-11-20T15:20:00.000Z",
        feedbackStatus: "READY",
        report: report(70),
      },
      {
        id: SESSION_ID,
        targetJobId: UNDATED_JOB_ID,
        title: "Initech practice",
        status: "COMPLETED",
        startedAt: "2026-11-21T15:00:00.000Z",
        completedAt: "2026-11-21T15:20:00.000Z",
        feedbackStatus: null,
        report: null,
      },
    ],
  });

  await withServer(router({ repository }), async (base) => {
    const { status, body } = await getJson(`${base}/me/readiness`);

    assert.equal(status, 200);
    assert.deepEqual(
      body.readiness.map((item) => item.targetJob.id),
      [OTHER_JOB_ID, JOB_ID, UNDATED_JOB_ID]
    );

    const [dataAnalyst, acme, initech] = body.readiness;

    assert.equal(dataAnalyst.summary.status, "no_scores");
    assert.equal(dataAnalyst.summary.practice.finished, 0);
    assert.equal(acme.summary.status, "ready");
    assert.equal(acme.summary.readinessScore, 70);
    assert.equal(initech.summary.status, "no_scores");
    assert.equal(initech.summary.practice.awaitingFeedback, 1);
    assert.equal(repository.state.saves.length, 0);
  });
});

test("GET /me/readiness returns an empty list when nothing is dated or attached", async () => {
  const repository = memoryRepo({ sessions: [] });

  await withServer(
    router({ repository, jobs: { [UNUSED_JOB_ID]: JOBS[UNUSED_JOB_ID] } }),
    async (base) => {
      const { status, body } = await getJson(`${base}/me/readiness`);

      assert.equal(status, 200);
      assert.deepEqual(body.readiness, []);
    }
  );
});

test("stableStringify ignores key order", () => {
  assert.equal(
    stableStringify({ b: 1, a: [{ d: 2, c: null }] }),
    stableStringify({ a: [{ c: null, d: 2 }], b: 1 })
  );
  assert.notEqual(stableStringify({ a: 1 }), stableStringify({ a: 2 }));
});
