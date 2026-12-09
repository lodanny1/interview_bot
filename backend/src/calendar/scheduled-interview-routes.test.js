const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");

const { createScheduledInterviewRouter } = require("./scheduled-interview-routes");

const ID = "11111111-2222-3333-4444-555555555555";
const TARGET_ID = "22222222-3333-4444-5555-666666666666";
const OTHER_ID = "99999999-2222-3333-4444-555555555555";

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

function activeAuth(userId = "user-123") {
  return async () => ({ ok: true, user: { id: userId } });
}

function row(overrides = {}) {
  return {
    id: ID,
    user_id: "user-123",
    target_job_id: TARGET_ID,
    job_title: "Senior Frontend Engineer",
    company: "Acme",
    interview_type: "behavioral",
    difficulty: "medium",
    scheduled_at: new Date("2026-12-10T22:00:00.000Z"),
    duration_minutes: 45,
    notes: null,
    checklist: [{ id: "a", label: "Review STAR", done: false }],
    created_at: new Date("2026-12-01T00:00:00.000Z"),
    updated_at: new Date("2026-12-01T00:00:00.000Z"),
    ...overrides,
  };
}

// In-memory stand-in for scheduled-interview-repository.js.
function memoryRepo(rows = []) {
  const state = { rows: [...rows], listCalls: [] };

  return {
    state,
    listScheduledInterviews: async (userId, range) => {
      state.listCalls.push({ userId, range });
      return state.rows.filter((r) => r.user_id === userId);
    },
    createScheduledInterview: async (userId, value) => {
      const created = row({
        id: OTHER_ID,
        user_id: userId,
        job_title: value.jobTitle,
        company: value.company,
        interview_type: value.interviewType,
        difficulty: value.difficulty,
        scheduled_at: new Date(value.scheduledAt),
        duration_minutes: value.durationMinutes,
        notes: value.notes,
        checklist: value.checklist,
      });
      state.rows.push(created);
      return created;
    },
    updateScheduledInterview: async (userId, id, value) => {
      const index = state.rows.findIndex((r) => r.id === id && r.user_id === userId);
      if (index === -1) return null;
      state.rows[index] = {
        ...state.rows[index],
        job_title: value.jobTitle,
        checklist: value.checklist,
        scheduled_at: new Date(value.scheduledAt),
      };
      return state.rows[index];
    },
    deleteScheduledInterview: async (userId, id) => {
      const before = state.rows.length;
      state.rows = state.rows.filter((r) => !(r.id === id && r.user_id === userId));
      return state.rows.length < before;
    },
  };
}

const quietLogger = { error() {} };

function router(repo, auth = activeAuth()) {
  return createScheduledInterviewRouter({
    requireActiveUser: auth,
    scheduledInterviewRepository: repo,
    logger: quietLogger,
  });
}

function json(body) {
  return {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

const validBody = {
  jobTitle: "Data Engineer",
  company: "Globex",
  interviewType: "technical",
  difficulty: "hard",
  scheduledAt: "2026-12-15T17:30:00.000Z",
  durationMinutes: 60,
};

test("GET lists the user's interviews in the response shape", async () => {
  const repo = memoryRepo([row(), row({ id: OTHER_ID, user_id: "someone-else" })]);

  await withServer(router(repo), async (base) => {
    const res = await fetch(`${base}/me/scheduled-interviews`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.scheduledInterviews.length, 1);
    assert.deepEqual(body.scheduledInterviews[0], {
      id: ID,
      targetJobId: TARGET_ID,
      jobTitle: "Senior Frontend Engineer",
      company: "Acme",
      interviewType: "behavioral",
      difficulty: "medium",
      scheduledAt: "2026-12-10T22:00:00.000Z",
      durationMinutes: 45,
      notes: null,
      checklist: [{ id: "a", label: "Review STAR", done: false }],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
  });
});

test("GET passes the date range and rejects bad dates", async () => {
  const repo = memoryRepo();

  await withServer(router(repo), async (base) => {
    const ok = await fetch(
      `${base}/me/scheduled-interviews?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z`
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(repo.state.listCalls[0].range, {
      from: "2026-12-01T00:00:00.000Z",
      to: "2027-01-01T00:00:00.000Z",
    });

    const bad = await fetch(`${base}/me/scheduled-interviews?from=yesterday-ish`);
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, "invalid");
  });
});

test("requires an active user", async () => {
  const auth = async () => ({ ok: false, status: 401, error: "Missing token" });

  await withServer(router(memoryRepo(), auth), async (base) => {
    const res = await fetch(`${base}/me/scheduled-interviews`);
    assert.equal(res.status, 401);
  });
});

test("POST creates an interview with a starter checklist", async () => {
  const repo = memoryRepo();

  await withServer(router(repo), async (base) => {
    const res = await fetch(`${base}/me/scheduled-interviews`, {
      method: "POST",
      ...json(validBody),
    });
    assert.equal(res.status, 201);
    const { scheduledInterview } = await res.json();
    assert.equal(scheduledInterview.jobTitle, "Data Engineer");
    assert.equal(scheduledInterview.scheduledAt, "2026-12-15T17:30:00.000Z");
    assert.equal(scheduledInterview.checklist.length, 4);
    assert.equal(repo.state.rows.length, 1);
  });
});

test("POST returns field errors and saves nothing for invalid input", async () => {
  const repo = memoryRepo();

  await withServer(router(repo), async (base) => {
    const res = await fetch(`${base}/me/scheduled-interviews`, {
      method: "POST",
      ...json({ jobTitle: "", scheduledAt: "nope" }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.code, "invalid");
    assert.ok(body.fieldErrors.jobTitle);
    assert.ok(body.fieldErrors.scheduledAt);
    assert.equal(repo.state.rows.length, 0);
  });
});

test("PUT updates the interview, including checklist progress", async () => {
  const repo = memoryRepo([row()]);

  await withServer(router(repo), async (base) => {
    const res = await fetch(`${base}/me/scheduled-interviews/${ID}`, {
      method: "PUT",
      ...json({
        ...validBody,
        jobTitle: "Staff Engineer",
        checklist: [{ id: "a", label: "Review STAR", done: true }],
      }),
    });
    assert.equal(res.status, 200);
    const { scheduledInterview } = await res.json();
    assert.equal(scheduledInterview.jobTitle, "Staff Engineer");
    assert.equal(scheduledInterview.checklist[0].done, true);
  });
});

test("PUT and DELETE return 404 for bad ids and other users' interviews", async () => {
  const repo = memoryRepo([row({ user_id: "someone-else" })]);

  await withServer(router(repo), async (base) => {
    const badId = await fetch(`${base}/me/scheduled-interviews/not-a-uuid`, {
      method: "PUT",
      ...json(validBody),
    });
    assert.equal(badId.status, 404);

    const notMine = await fetch(`${base}/me/scheduled-interviews/${ID}`, {
      method: "PUT",
      ...json(validBody),
    });
    assert.equal(notMine.status, 404);

    const del = await fetch(`${base}/me/scheduled-interviews/${ID}`, { method: "DELETE" });
    assert.equal(del.status, 404);
    assert.equal(repo.state.rows.length, 1);
  });
});

test("DELETE removes the interview", async () => {
  const repo = memoryRepo([row()]);

  await withServer(router(repo), async (base) => {
    const res = await fetch(`${base}/me/scheduled-interviews/${ID}`, { method: "DELETE" });
    assert.equal(res.status, 204);
    assert.equal(repo.state.rows.length, 0);
  });
});

test("database failures return 500 without crashing", async () => {
  const broken = {
    listScheduledInterviews: async () => {
      throw new Error("db down");
    },
    createScheduledInterview: async () => {
      throw new Error("db down");
    },
  };

  await withServer(router(broken), async (base) => {
    const list = await fetch(`${base}/me/scheduled-interviews`);
    assert.equal(list.status, 500);
    assert.equal((await list.json()).code, "unavailable");

    const create = await fetch(`${base}/me/scheduled-interviews`, {
      method: "POST",
      ...json(validBody),
    });
    assert.equal(create.status, 500);
  });
});
