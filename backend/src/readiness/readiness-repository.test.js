const assert = require("node:assert/strict");
const test = require("node:test");

const postgres = require("../db/postgres");

const originalCreatePool = postgres.createPool;

test.afterEach(() => {
  postgres.createPool = originalCreatePool;
  delete require.cache[require.resolve("./readiness-repository")];
});

// Records every query. results maps a regex source to the rows it returns.
function stubPool(results = []) {
  const queries = [];
  let released = false;

  const run = async (sql, params) => {
    queries.push({ sql, params });
    const match = results.find(([pattern]) => pattern.test(sql));
    return { rows: match ? match[1] : [] };
  };

  const client = {
    query: run,
    release: () => {
      released = true;
    },
  };

  postgres.createPool = async () => ({
    query: run,
    connect: async () => client,
    end: async () => {},
  });

  return { queries, wasReleased: () => released };
}

function load() {
  return require("./readiness-repository");
}

test("setSessionTargetJob only updates finished sessions and the user's own target job", async () => {
  const pool = stubPool([[/UPDATE interview_sessions/, [{ id: "s1", target_job_id: "job-1" }]]]);

  const result = await load().setSessionTargetJob({
    userId: "user-1",
    sessionId: "s1",
    targetJobId: "job-1",
  });

  assert.deepEqual(result, { id: "s1", targetJobId: "job-1" });

  const sql = pool.queries.map((q) => q.sql.trim().split(/\s+/).slice(0, 3).join(" "));
  assert.deepEqual(sql, [
    "BEGIN",
    "UPDATE interview_sessions SET",
    "DELETE FROM interview_readiness_summaries",
    "COMMIT",
  ]);

  const update = pool.queries[1];
  assert.match(update.sql, /status IN \('COMPLETED', 'ABANDONED'\)/);
  assert.match(update.sql, /FROM target_jobs\s+WHERE id = \$3::uuid\s+AND user_id = \$2/);
  assert.deepEqual(update.params, ["s1", "user-1", "job-1"]);
  assert.ok(pool.wasReleased());
});

test("setSessionTargetJob returns null and keeps the snapshot when nothing matched", async () => {
  const pool = stubPool();

  const result = await load().setSessionTargetJob({
    userId: "user-1",
    sessionId: "s1",
    targetJobId: null,
  });

  assert.equal(result, null);
  assert.deepEqual(pool.queries[1].params, ["s1", "user-1", null]);
  assert.ok(!pool.queries.some((q) => /DELETE/.test(q.sql)));
});

test("setSessionTargetJob rolls back when a query fails", async () => {
  const queries = [];
  const client = {
    query: async (sql) => {
      queries.push(sql.trim().split(/\s+/)[0]);
      if (/DELETE/.test(sql)) throw new Error("boom");
      return { rows: [{ id: "s1", target_job_id: "job-1" }] };
    },
    release: () => {},
  };
  postgres.createPool = async () => ({ connect: async () => client, end: async () => {} });

  await assert.rejects(
    load().setSessionTargetJob({ userId: "user-1", sessionId: "s1", targetJobId: "job-1" }),
    /boom/
  );
  assert.deepEqual(queries, ["BEGIN", "UPDATE", "DELETE", "ROLLBACK"]);
});

test("listSessionsForTargetJob joins the feedback report and maps rows", async () => {
  const pool = stubPool([
    [
      /FROM interview_sessions s/,
      [
        {
          id: "s1",
          target_job_id: "job-1",
          title: "Practice",
          status: "COMPLETED",
          started_at: "2026-11-01T00:00:00.000Z",
          completed_at: "2026-11-01T00:20:00.000Z",
          feedback_status: "READY",
          report: { overallScore: 70 },
        },
        {
          id: "s2",
          target_job_id: "job-1",
          title: "No report",
          status: "COMPLETED",
          started_at: "2026-11-02T00:00:00.000Z",
          completed_at: null,
          feedback_status: null,
          report: null,
        },
      ],
    ],
  ]);

  const sessions = await load().listSessionsForTargetJob("user-1", "job-1");

  assert.match(pool.queries[0].sql, /LEFT JOIN interview_feedback_reports r/);
  assert.match(pool.queries[0].sql, /s\.user_id = \$1\s+AND s\.target_job_id = \$2/);
  assert.deepEqual(pool.queries[0].params, ["user-1", "job-1"]);
  assert.deepEqual(sessions[0], {
    id: "s1",
    targetJobId: "job-1",
    title: "Practice",
    status: "COMPLETED",
    startedAt: "2026-11-01T00:00:00.000Z",
    completedAt: "2026-11-01T00:20:00.000Z",
    feedbackStatus: "READY",
    report: { overallScore: 70 },
  });
  assert.equal(sessions[1].feedbackStatus, null);
  assert.equal(sessions[1].report, null);
});

test("saveReadinessSnapshot upserts only the user's own row", async () => {
  const pool = stubPool([[/INSERT INTO interview_readiness_summaries/, [{ session_id: "s1" }]]]);
  const summary = { status: "ready", readinessScore: 70 };

  await load().saveReadinessSnapshot({
    userId: "user-1",
    sessionId: "s1",
    targetJobId: "job-1",
    summary,
  });

  assert.match(pool.queries[0].sql, /ON CONFLICT \(session_id\) DO UPDATE/);
  assert.match(pool.queries[0].sql, /WHERE interview_readiness_summaries\.user_id = EXCLUDED\.user_id/);
  assert.deepEqual(pool.queries[0].params, ["s1", "user-1", "job-1", summary]);
});

test("functions reject missing ids before touching the database", async () => {
  const pool = stubPool();
  const repository = load();

  await assert.rejects(repository.getSessionAttachment("user-1", ""), /required/);
  await assert.rejects(repository.listSessionsForTargetJob("user-1"), /required/);
  await assert.rejects(repository.listAttachedSessions(), /required/);
  await assert.rejects(repository.setSessionTargetJob({ userId: "user-1" }), /required/);
  await assert.rejects(
    repository.saveReadinessSnapshot({ userId: "user-1", sessionId: "s1", targetJobId: "job-1" }),
    /required/
  );
  assert.equal(pool.queries.length, 0);
});
