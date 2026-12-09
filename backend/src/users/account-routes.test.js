const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");
const { createAccountRouter } = require("./account-routes");

async function run(overrides, fn) {
  const calls = [];
  const app = express();
  app.use(express.json());
  app.use(createAccountRouter({
    requireActiveUser: async () => ({ ok: true, user: { id: "own-user" } }),
    verifyIdToken: async () => ({ sub: "own-sub" }),
    updateSubscription: async (id, tier) => { calls.push([id, tier]); return tier; },
    deleteAccount: async (sub) => { calls.push([sub]); },
    logger: { error() {} },
    ...overrides,
  }));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  try {
    await fn(async (path, method, body, token = true) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer token" } : {}) }, body: JSON.stringify(body),
    }), calls);
  } finally { server.close(); }
}
test("simulated checkout updates only the authenticated account", async () => run({}, async (request, calls) => {
  const response = await request("/me/subscription/demo", "PATCH", { tier: "STANDARD", simulated: true, userId: "other-user", role: "ADMIN" });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [["own-user", "STANDARD"]]);
}));
test("invalid tiers and unconfirmed simulated checkout are rejected", async () => run({}, async (request, calls) => {
  assert.equal((await request("/me/subscription/demo", "PATCH", { tier: "ADMIN", simulated: true })).status, 400);
  assert.equal((await request("/me/subscription/demo", "PATCH", { tier: "PRO" })).status, 400);
  assert.equal(calls.length, 0);
}));
test("unauthenticated user cannot change plans", async () => run({ requireActiveUser: async () => ({ ok: false, status: 401, error: "Not authenticated" }) }, async (request, calls) => {
  assert.equal((await request("/me/subscription/demo", "PATCH", { tier: "PRO", simulated: true })).status, 401);
  assert.equal(calls.length, 0);
}));
test("account deletion uses only the verified Cognito subject and requires confirmation", async () => run({}, async (request, calls) => {
  assert.equal((await request("/me/account", "DELETE", { confirm: "DELETE" }, false)).status, 401);
  assert.equal((await request("/me/account", "DELETE", {})).status, 400);
  assert.equal((await request("/me/account", "DELETE", { confirm: "DELETE", sub: "someone-else" })).status, 200);
  assert.deepEqual(calls, [["own-sub"]]);
}));
test("incomplete account deletion is not reported as successful", async () => run({ deleteAccount: async () => { throw Object.assign(new Error("Retry cleanup"), { status: 503 }); } }, async (request) => {
  const response = await request("/me/account", "DELETE", { confirm: "DELETE" });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "Retry cleanup");
}));
