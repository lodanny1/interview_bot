const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  buildSpokenEvidence,
  calculateFillerMetrics,
} = require("./filler-analysis");

const evidence = [{
  answerNumber: 1,
  words: ["I", "was", "like", "really", "unsure"],
}];

test("calculates contextually identified fillers", () => {
  const result = calculateFillerMetrics(
    [{ answerNumber: 1, start: 2, end: 2 }],
    evidence
  );

  assert.equal(result.status, "ready");
  assert.equal(result.data.totalFillers, 1);
  assert.equal(result.data.fillerPercentage, 20);
  assert.deepEqual(result.data.breakdown, [
    { word: "like", count: 1 },
  ]);
});

test("supports multi-word filler phrases", () => {
  const result = calculateFillerMetrics(
    [{ answerNumber: 1, start: 0, end: 1 }],
    [{
      answerNumber: 1,
      words: ["You", "know", "I", "used", "AWS"],
    }]
  );

  assert.equal(result.data.totalFillers, 1);
  assert.equal(result.data.fillerWordCount, 2);
  assert.equal(result.data.fillerPercentage, 40);
});

test("supports speech without fillers", () => {
  const result = calculateFillerMetrics([], evidence);

  assert.equal(result.status, "ready");
  assert.equal(result.data.totalFillers, 0);
});

test("rejects nonexistent word positions", () => {
  const result = calculateFillerMetrics(
    [{ answerNumber: 1, start: 100, end: 100 }],
    evidence
  );

  assert.equal(result.status, "failed");
});

test("rejects duplicate occurrences", () => {
  const occurrence = {
    answerNumber: 1,
    start: 2,
    end: 2,
  };

  const result = calculateFillerMetrics(
    [occurrence, occurrence],
    evidence
  );

  assert.equal(result.status, "failed");
});

test("handles missing spoken transcripts", () => {
  const result = calculateFillerMetrics([], []);

  assert.equal(result.status, "unavailable");
});

test("handles missing AI results", () => {
  const result = calculateFillerMetrics(undefined, evidence);

  assert.equal(result.status, "failed");
});

test("excludes interviewer and text-only messages", () => {
  const result = buildSpokenEvidence([
    { role: "interviewer", words: [{ text: "Hello" }] },
    { role: "candidate", content: "Typed answer" },
    { role: "candidate", words: [{ text: "Um" }] },
  ]);

  assert.deepEqual(result, [
    { answerNumber: 1, words: ["Um"] },
  ]);
});
