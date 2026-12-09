const test = require("node:test");
const assert = require("node:assert/strict");
const { allows, enforceMode, filterReport, filterMessages } = require("./subscription-policy");
test("mode entitlements and legacy premium", () => {
  enforceMode("BASIC", "text");
  assert.throws(() => enforceMode("BASIC", "voice"), { code: "upgrade_required", requiredTier: "STANDARD" });
  assert.throws(() => enforceMode("STANDARD", "avatar"), { requiredTier: "PRO" });
  enforceMode("STANDARD", "voice"); enforceMode("PREMIUM", "avatar");
  assert.equal(allows(undefined, "STANDARD"), false);
});
test("history is filtered without mutating saved data", () => {
  const original = { overallScore: 80, questions: [1], fillerMetrics: {}, visualFeedback: {} };
  assert.deepEqual(filterReport(original, "BASIC"), { overallScore: 80, questions: [] });
  assert.equal(filterReport(original, "STANDARD").visualFeedback, undefined);
  assert.deepEqual(filterReport(original, "PRO"), original);
  assert.deepEqual(filterMessages([{ content: "hello", words: [], visual_metrics: {} }], "BASIC"), [{ content: "hello" }]);
  assert.equal(original.questions.length, 1);
});
