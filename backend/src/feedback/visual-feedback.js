const {
  sanitizeVisualMetrics,
} = require("../interview/visual-metrics");

function round(value) {
  return Math.round(value * 10) / 10;
}

function weightedAverage(items, metric, weight) {
  let total = 0;
  let count = 0;

  for (const item of items) {
    const value = item[metric];
    const samples = item[weight];

    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      !Number.isFinite(samples) ||
      samples <= 0
    ) continue;

    total += value * samples;
    count += samples;
  }

  return count ? round(total / count) : null;
}

function sum(items, field) {
  return round(items.reduce(
    (total, item) =>
      total + (
        Number.isFinite(item[field])
          ? item[field]
          : 0
      ),
    0
  ));
}

function buildVisualFeedback(messages) {
  const answers = [];
  let questionNumber = 0;

  for (const message of messages || []) {
    if (message.role !== "candidate") continue;

    questionNumber += 1;

    const metrics = sanitizeVisualMetrics(
      message.visual_metrics
    );

    if (!metrics) continue;

    answers.push({
      questionNumber,
      messageId: message.id,
      metrics,
    });
  }

  if (!answers.length) {
    return {
      status: "unavailable",
      reason: "no_visual_data",
    };
  }

  const metrics = answers.map(answer => answer.metrics);

  const samples = sum(metrics, "samples");
  const faceSamples = sum(metrics, "faceSamples");
  const postureSamples = sum(metrics, "postureSamples");
  const handSamples = sum(metrics, "handSamples");

  const behavior = metrics
    .filter(item => item.behavior)
    .map(item => ({
      ...item.behavior,
      expressionSamples: item.expressionSamples,
    }));

  const events = answers.flatMap(answer =>
    (answer.metrics.behavior?.events || []).map(event => ({
      questionNumber: answer.questionNumber,
      messageId: answer.messageId,
      ...event,
    }))
  );

  const signals = {};

  for (const event of events) {
    signals[event.behavior] =
      (signals[event.behavior] || 0) + 1;
  }

  return {
    status: "ready",
    version: 1,
    answersAnalyzed: answers.length,
    answersSubmitted: questionNumber,
    samples,
    faceSamples,
    postureSamples,
    handSamples,

    faceCoverage: samples
      ? round(faceSamples / samples * 100)
      : null,

    cameraFacingPercentage: weightedAverage(
      metrics,
      "cameraFacingPercentage",
      "faceSamples"
    ),

    lookingAwaySeconds: faceSamples
      ? sum(metrics, "lookingAwaySeconds")
      : null,

    slouchingPercentage: weightedAverage(
      metrics,
      "slouchingPercentage",
      "postureSamples"
    ),

    handMovementEvents: handSamples
      ? sum(metrics, "handMovementEvents")
      : null,

    headMovementEvents: faceSamples
      ? sum(metrics, "headMovementEvents")
      : null,

    evidenceQuality: weightedAverage(
      behavior,
      "evidenceQuality",
      "expressionSamples"
    ),

    behavioralEventCounts: signals,
    events,
    answers,
  };
}

function buildCurrentVisualContext(value) {
  const metrics = sanitizeVisualMetrics(value);

  if (!metrics) return "";

  const observation = {
    samples: metrics.samples,
    faceCoverage: metrics.faceCoverage,
    cameraFacingPercentage:
      metrics.cameraFacingPercentage,
    evidenceQuality:
      metrics.behavior?.evidenceQuality ?? null,
    observedFacialEvents:
      (metrics.behavior?.events || [])
        .slice(0, 10)
        .map(event => ({
          behavior: event.behavior,
          startSeconds: event.startSeconds,
          endSeconds: event.endSeconds,
          evidenceQuality: event.evidenceQuality,
        })),
  };

  return [
    "Optional camera observations for the latest answer only.",
    "These are approximate, client-reported observations.",
    "Never infer emotion, honesty, confidence, knowledge,",
    "competence, personality or employability from appearance.",
    "Do not change answer scores or question difficulty based",
    "on visual characteristics.",
    "Base follow-up questions on the spoken answer.",
    "If clarification is useful, ask neutrally.",
    "Do not mention facial measurements during the interview.",
    JSON.stringify(observation),
  ].join("\n");
}

module.exports = {
  buildVisualFeedback,
  buildCurrentVisualContext,
};
