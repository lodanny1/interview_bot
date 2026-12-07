const MAX_PAYLOAD_BYTES = 500000;
const MAX_WINDOWS = 1000;
const MAX_EVENTS = 7000;
const MAX_SECONDS = 7200;
const MAX_SAMPLES = 50000;

const SIGNALS = [
  "browLowering",
  "browRaising",
  "frowning",
  "lipPressing",
  "smiling",
  "eyeSquinting",
  "jawOpening",
];

function isObject(value) {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value);
}

function number(value, min = 0, max = 100) {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
      ? value
      : null;
}

function integer(value, max = MAX_SAMPLES) {
  return Number.isInteger(value) &&
    value >= 0 &&
    value <= max
      ? value
      : null;
}

function cleanSignals(value, min = 0, max = 100) {
  if (!isObject(value)) return {};

  const result = {};

  for (const key of SIGNALS) {
    const parsed = number(value[key], min, max);
    if (parsed !== null) result[key] = parsed;
  }

  return result;
}

function sanitizeBehavior(value) {
  if (!isObject(value)) return null;

  const durationSeconds = number(
    value.durationSeconds, 0, MAX_SECONDS
  );

  if (durationSeconds === null) return null;

  const windows = [];
  const events = [];

  for (const item of (
    Array.isArray(value.windows)
      ? value.windows.slice(0, MAX_WINDOWS)
      : []
  )) {
    if (!isObject(item)) continue;

    const start = number(
      item.startSeconds, 0, durationSeconds
    );

    const end = number(
      item.endSeconds, 0, durationSeconds
    );

    const samples = integer(item.samples);
    const coverage = number(item.faceCoverage);
    const quality = number(item.evidenceQuality);

    if (
      start === null ||
      end === null ||
      end <= start ||
      samples === null ||
      samples === 0 ||
      coverage === null ||
      quality === null
    ) continue;

    windows.push({
      startSeconds: start,
      endSeconds: end,
      samples,
      faceCoverage: coverage,
      evidenceQuality: quality,
      signals: cleanSignals(item.signals),
      baselineDeviation: cleanSignals(
        item.baselineDeviation, -100, 100
      ),
    });
  }

  for (const item of (
    Array.isArray(value.events)
      ? value.events.slice(0, MAX_EVENTS)
      : []
  )) {
    if (!isObject(item)) continue;
    if (!SIGNALS.includes(item.behavior)) continue;

    const start = number(
      item.startSeconds, 0, durationSeconds
    );

    const end = number(
      item.endSeconds, 0, durationSeconds
    );

    const intensity = number(item.intensity);
    const quality = number(item.evidenceQuality);

    if (
      start === null ||
      end === null ||
      end <= start ||
      intensity === null ||
      quality === null ||
      quality < 65
    ) continue;

    events.push({
      startSeconds: start,
      endSeconds: end,
      behavior: item.behavior,
      intensity,
      evidenceQuality: quality,
    });
  }

  return {
    durationSeconds,
    evidenceQuality: number(value.evidenceQuality),
    baselineCalibrated: value.baselineCalibrated === true,
    windows,
    events,
    averageSignals: cleanSignals(value.averageSignals),
    sustainedActivityPercentage: cleanSignals(
      value.sustainedActivityPercentage
    ),
  };
}

function sanitizeVisualMetrics(value) {
  if (!isObject(value) || value.version !== 1) {
    return null;
  }

  if (
    Buffer.byteLength(JSON.stringify(value)) >
    MAX_PAYLOAD_BYTES
  ) return null;

  const samples = integer(value.samples);

  if (samples === null || samples === 0) return null;

  const faceSamples = integer(
    value.faceSamples, samples
  );

  const postureSamples = integer(
    value.postureSamples, samples
  );

  const handSamples = integer(
    value.handSamples, samples
  );

  const expressionSamples = integer(
    value.expressionSamples, samples
  );

  if (
    [faceSamples, postureSamples, handSamples, expressionSamples]
      .some(item => item === null)
  ) return null;

  const behavior = expressionSamples
    ? sanitizeBehavior(value.behavior)
    : null;

  return {
    version: 1,
    samples,
    faceSamples,
    postureSamples,
    handSamples,
    expressionSamples,

    cameraFacingPercentage: faceSamples
      ? number(value.cameraFacingPercentage)
      : null,

    lookingAwaySeconds: faceSamples
      ? number(value.lookingAwaySeconds, 0, MAX_SECONDS)
      : null,

    faceCoverage:
      Math.round(faceSamples / samples * 1000) / 10,

    slouchingPercentage: postureSamples
      ? number(value.slouchingPercentage)
      : null,

    averageShoulderTiltDegrees: postureSamples
      ? number(value.averageShoulderTiltDegrees, 0, 90)
      : null,

    handMovementEvents: handSamples
      ? integer(value.handMovementEvents, handSamples)
      : null,

    headMovementEvents: faceSamples
      ? integer(value.headMovementEvents, faceSamples)
      : null,

    smilePercentage: expressionSamples
      ? number(value.smilePercentage)
      : null,

    facialMovementScore: expressionSamples
      ? number(value.facialMovementScore)
      : null,

    behavior,
  };
}

module.exports = {
  sanitizeVisualMetrics,
};
