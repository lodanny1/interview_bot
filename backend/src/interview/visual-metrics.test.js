const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  sanitizeVisualMetrics,
} = require("./visual-metrics");

function sample(overrides = {}) {
  return {
    version: 1,
    samples: 25,
    faceSamples: 20,
    postureSamples: 18,
    handSamples: 15,
    expressionSamples: 20,
    cameraFacingPercentage: 80,
    lookingAwaySeconds: 1,
    slouchingPercentage: 10,
    averageShoulderTiltDegrees: 3,
    handMovementEvents: 5,
    headMovementEvents: 3,
    smilePercentage: 20,
    facialMovementScore: 10,
    behavior: {
      durationSeconds: 5,
      evidenceQuality: 90,
      baselineCalibrated: true,
      windows: [],
      events: [],
      averageSignals: { frowning: 20 },
      sustainedActivityPercentage: { frowning: 15 },
    },
    ...overrides,
  };
}

test("accepts valid visual metrics", () => {
  const result = sanitizeVisualMetrics(sample());

  assert.equal(result.cameraFacingPercentage, 80);
  assert.equal(result.faceCoverage, 80);
  assert.equal(result.handMovementEvents, 5);
  assert.equal(result.behavior.evidenceQuality, 90);
});

test("accepts missing visual data", () => {
  assert.equal(sanitizeVisualMetrics(null), null);
  assert.equal(sanitizeVisualMetrics(undefined), null);
});

test("rejects impossible sample counts", () => {
  assert.equal(
    sanitizeVisualMetrics(sample({ faceSamples: 50 })),
    null
  );
});

test("removes invalid measurements", () => {
  const result = sanitizeVisualMetrics(sample({
    cameraFacingPercentage: 999,
    handMovementEvents: -1,
  }));

  assert.equal(result.cameraFacingPercentage, null);
  assert.equal(result.handMovementEvents, null);
});

test("does not fabricate measurements without landmarks", () => {
  const result = sanitizeVisualMetrics(sample({
    faceSamples: 0,
    postureSamples: 0,
    handSamples: 0,
    expressionSamples: 0,
  }));

  assert.equal(result.cameraFacingPercentage, null);
  assert.equal(result.slouchingPercentage, null);
  assert.equal(result.handMovementEvents, null);
  assert.equal(result.behavior, null);
});

test("drops unknown behavioral labels and low quality events", () => {
  const data = sample();

  data.behavior.events = [
    {
      startSeconds: 0,
      endSeconds: 5,
      behavior: "frowning",
      intensity: 70,
      evidenceQuality: 90,
    },
    {
      startSeconds: 0,
      endSeconds: 5,
      behavior: "frowning",
      intensity: 80,
      evidenceQuality: 30,
    },
    {
      startSeconds: 0,
      endSeconds: 5,
      behavior: "dishonest",
      intensity: 100,
      evidenceQuality: 100,
    },
  ];

  const result = sanitizeVisualMetrics(data);

  assert.equal(result.behavior.events.length, 1);
  assert.equal(result.behavior.events[0].behavior, "frowning");
});

test("rejects unsupported versions", () => {
  assert.equal(
    sanitizeVisualMetrics(sample({ version: 99 })),
    null
  );
});
