const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  buildVisualFeedback,
  buildCurrentVisualContext,
} = require("./visual-feedback");

function metrics(samples = 20, facing = 80) {
  return {
    version: 1,
    samples,
    faceSamples: samples,
    postureSamples: samples,
    handSamples: 0,
    expressionSamples: samples,
    cameraFacingPercentage: facing,
    lookingAwaySeconds: 1,
    slouchingPercentage: 10,
    headMovementEvents: 2,
    behavior: {
      durationSeconds: 5,
      evidenceQuality: 90,
      baselineCalibrated: true,
      windows: [],
      events: [],
      averageSignals: {},
      sustainedActivityPercentage: {},
    },
  };
}

test("returns unavailable without visual evidence", () => {
  assert.equal(
    buildVisualFeedback([]).status,
    "unavailable"
  );
});

test("weights metrics by valid sample count", () => {
  const report = buildVisualFeedback([
    {
      role: "candidate",
      id: "a",
      visual_metrics: metrics(20, 100),
    },
    {
      role: "candidate",
      id: "b",
      visual_metrics: metrics(60, 50),
    },
  ]);

  assert.equal(report.status, "ready");
  assert.equal(report.samples, 80);
  assert.equal(report.cameraFacingPercentage, 62.5);
  assert.equal(report.answersAnalyzed, 2);
});

test("preserves missing hand evidence", () => {
  const report = buildVisualFeedback([
    {
      role: "candidate",
      visual_metrics: metrics(),
    },
  ]);

  assert.equal(report.handMovementEvents, null);
});

test("ignores interviewer metrics", () => {
  const report = buildVisualFeedback([
    {
      role: "interviewer",
      visual_metrics: metrics(),
    },
  ]);

  assert.equal(report.status, "unavailable");
});

test("preserves answer numbering for missing metrics", () => {
  const report = buildVisualFeedback([
    { role: "candidate" },
    {
      role: "candidate",
      visual_metrics: metrics(),
    },
  ]);

  assert.equal(report.answersSubmitted, 2);
  assert.equal(report.answersAnalyzed, 1);
  assert.equal(report.answers[0].questionNumber, 2);
});

test("omits absent visual context", () => {
  assert.equal(buildCurrentVisualContext(null), "");
});

test("includes restrictions on visual inference", () => {
  const context = buildCurrentVisualContext(metrics());

  assert.ok(context.includes("latest answer only"));
  assert.ok(context.includes("Never infer emotion"));
  assert.ok(context.includes("cameraFacingPercentage"));
});

