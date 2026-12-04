const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");

const { createProgressRouter } = require("./progress-routes");

async function withServer(router, run) {
  const app = express();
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

const activeAuth = async () => ({ ok: true, user: { id: "user-123" } });
const silentLogger = { error: () => {} };

test("GET /progress returns the user's progress", async () => {
  const calls = [];

  const router = createProgressRouter({
    requireActiveUser: activeAuth,
    progressRepository: {
      listCompletedInterviewsWithScores: async (userId) => {
        calls.push(userId);
        return [
          {
            session_id: "s1",
            title: "Behavioral practice",
            completed_at: "2026-11-01T10:00:00Z",
            report_status: "READY",
            overall_score: 55,
            categories: [],
          },
          {
            session_id: "s2",
            title: "Behavioral practice 2",
            completed_at: "2026-11-08T10:00:00Z",
            report_status: "READY",
            overall_score: 71,
            categories: [],
          },
        ];
      },
    },
    now: () => new Date("2026-12-01T00:00:00Z"),
  });

  await withServer(router, async (base) => {
    const response = await fetch(`${base}/progress`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(calls, ["user-123"]);
    assert.equal(body.progress.status, "ready");
    assert.equal(body.progress.overall.change, 16);
    assert.equal(body.progress.calculatedAt, "2026-12-01T00:00:00.000Z");
  });
});

test("GET /progress passes auth failures through", async () => {
  const router = createProgressRouter({
    requireActiveUser: async () => ({ ok: false, status: 401, error: "Authentication failed" }),
    progressRepository: {
      listCompletedInterviewsWithScores: async () => {
        throw new Error("should not be called");
      },
    },
  });

  await withServer(router, async (base) => {
    const response = await fetch(`${base}/progress`);
    assert.equal(response.status, 401);
  });
});

test("GET /progress returns a clean error when the database fails (Scenario 2)", async () => {
  const router = createProgressRouter({
    requireActiveUser: activeAuth,
    progressRepository: {
      listCompletedInterviewsWithScores: async () => {
        throw new Error("connection refused");
      },
    },
    logger: silentLogger,
  });

  await withServer(router, async (base) => {
    const response = await fetch(`${base}/progress`);
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.equal(body.code, "unavailable");
  });
});
