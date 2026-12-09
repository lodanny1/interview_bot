// Tests the transcription route over real HTTP with fake auth, database and
// signer.

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

const { createTranscriptionRouter } = require("./transcription-routes");

const USER = { id: "user-1" };
const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const SECRET = "internal-detail-do-not-leak";

const STREAM = {
  url: "wss://transcribestreaming.us-west-2.amazonaws.com:8443/stream-transcription-websocket?X-Amz-Signature=abc",
  expiresAt: "2026-11-30T12:05:00.000Z",
  languageCode: "en-US",
  mediaEncoding: "pcm",
  sampleRate: 16000,
};

describe("POST /interviews/:id/transcription", () => {
  let server;
  let baseUrl;
  let auth;
  let sessions;
  let repositoryFails;
  let presignerFails;
  let presignCalls;
  let lookups;

  const repository = {
    async getInterviewSession(userId, sessionId) {
      lookups.push({ userId, sessionId });
      if (repositoryFails) throw new Error(`db down ${SECRET}`);
      return sessions.get(`${userId}:${sessionId}`) ?? null;
    },
  };

  const presigner = {
    async createStreamUrl() {
      presignCalls += 1;
      if (presignerFails) throw new Error(`AccessDenied ${SECRET}`);
      return STREAM;
    },
  };

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(
      createTranscriptionRouter({
        requireActiveUser: async () => auth,
        repository,
        presigner,
        logger: { error() {} },
      }),
    );

    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    auth = { ok: true, user: USER };
    sessions = new Map([
      [`${USER.id}:${SESSION_ID}`, { id: SESSION_ID, status: "ACTIVE" }],
    ]);
    repositoryFails = false;
    presignerFails = false;
    presignCalls = 0;
    lookups = [];
  });

  const post = (id = SESSION_ID) =>
    fetch(`${baseUrl}/interviews/${id}/transcription`, { method: "POST" });

  it("returns a signed stream URL for the user's active interview", async () => {
    const response = await post();

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), STREAM);
    assert.deepEqual(lookups, [{ userId: USER.id, sessionId: SESSION_ID }]);
    assert.equal(presignCalls, 1);
  });

  it("rejects transcription in text-only sessions", async () => {
    sessions.set(`${USER.id}:${SESSION_ID}`, { id: SESSION_ID, status: "ACTIVE", mode: "text" });
    const response = await post();
    assert.equal(response.status, 403);
    assert.equal(presignCalls, 0);
  });

  it("rejects unauthenticated requests without signing", async () => {
    auth = { ok: false, status: 401, error: "Missing or invalid Authorization header" };

    const response = await post();

    assert.equal(response.status, 401);
    assert.equal(presignCalls, 0);
    assert.equal(lookups.length, 0);
  });

  it("returns 404 for a session that isn't the user's", async () => {
    auth = { ok: true, user: { id: "someone-else" } };

    const response = await post();

    assert.equal(response.status, 404);
    assert.equal(presignCalls, 0);
  });

  for (const status of ["PAUSED", "COMPLETED", "ABANDONED"]) {
    it(`returns 409 when the interview is ${status}`, async () => {
      sessions.set(`${USER.id}:${SESSION_ID}`, { id: SESSION_ID, status });

      const response = await post();

      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), {
        error: "Interview session is not active",
      });
      assert.equal(presignCalls, 0);
    });
  }

  it("returns 503 without internal details when signing fails", async () => {
    presignerFails = true;

    const response = await post();
    const body = await response.text();

    assert.equal(response.status, 503);
    assert.match(body, /Speech-to-text is unavailable/);
    assert.ok(!body.includes(SECRET));
  });

  it("returns 500 without internal details when the lookup fails", async () => {
    repositoryFails = true;

    const response = await post();
    const body = await response.text();

    assert.equal(response.status, 500);
    assert.ok(!body.includes(SECRET));
    assert.equal(presignCalls, 0);
  });
});
