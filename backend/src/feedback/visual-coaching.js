function buildCoachingEvidence(visual) {
  if (!visual || visual.status !== "ready") return null;

  return {
    answersAnalyzed: visual.answersAnalyzed,
    answersSubmitted: visual.answersSubmitted,
    samples: visual.samples,
    faceCoverage: visual.faceCoverage,
    cameraFacingPercentage: visual.cameraFacingPercentage,
    slouchingPercentage: visual.slouchingPercentage,
    lookingAwaySeconds: visual.lookingAwaySeconds,
    handMovementEvents: visual.handMovementEvents,
    headMovementEvents: visual.headMovementEvents,
    evidenceQuality: visual.evidenceQuality,

    answers: visual.answers.slice(0, 50).map(answer => ({
      answerNumber: answer.questionNumber,
      samples: answer.metrics.samples,
      cameraFacingPercentage:
        answer.metrics.cameraFacingPercentage,
      slouchingPercentage:
        answer.metrics.slouchingPercentage,
      evidenceQuality:
        answer.metrics.behavior?.evidenceQuality ?? null,
    })),

    observedEvents: visual.events.slice(0, 50).map(event => ({
      answerNumber: event.questionNumber,
      behavior: event.behavior,
      startSeconds: event.startSeconds,
      endSeconds: event.endSeconds,
      evidenceQuality: event.evidenceQuality,
    })),
  };
}

function clean(value) {
  return typeof value === "string"
    ? value.trim().slice(0, 600)
    : "";
}

function parseCoaching(text) {
  if (typeof text !== "string") return null;

  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");

    if (start < 0 || end <= start) return null;

    const raw = JSON.parse(text.slice(start, end + 1));

    const summary = clean(raw.summary);

    const suggestions = Array.isArray(raw.suggestions)
      ? raw.suggestions.map(clean).filter(Boolean).slice(0, 4)
      : [];

    if (!summary) return null;

    return {
      status: "ready",
      summary,
      suggestions,
    };
  } catch {
    return null;
  }
}

async function generateVisualCoaching({
  visual,
  converse,
  logger = console,
}) {
  const evidence = buildCoachingEvidence(visual);

  if (!evidence || evidence.samples < 15) {
    return {
      status: "unavailable",
      reason: "insufficient_visual_evidence",
    };
  }

  try {
    const response = await converse({
      systemPrompt: [
        "You are a personal video interview practice coach.",
        "Provide optional presentation coaching, not hiring evaluation.",
        "Use only the supplied observable camera measurements.",
        "Measurements are approximate and client-reported.",
        "Evidence quality is not model accuracy.",
        "Camera-facing gaze is not proof of human eye contact.",
        "Do not infer emotions, honesty, confidence,",
        "personality, competence, disability or employability.",
        "Do not assign scores or assess suitability for employment.",
        "Do not assume that looking away or moving is negative.",
        "Do not interpret facial movements as mental states.",
        "Missing measurements mean unavailable, not zero.",
        "Discuss camera framing, observable movement and positioning.",
        "Offer practical, optional exercises for reviewing presentation.",
        "Acknowledge limited samples and incomplete coverage.",
        "Do not invent events or timestamps.",
        "Respond with JSON only.",
      ].join("\n"),

      messages: [{
        role: "user",
        content: [
          "Summarize the observable presentation measurements.",
          "Provide up to four optional practice suggestions.",
          'Return {"summary":"...", "suggestions":["..."]}.',
          JSON.stringify(evidence),
        ].join("\n"),
      }],

      maxTokens: 500,
    });

    return parseCoaching(response?.text) || {
      status: "failed",
      reason: "invalid_ai_output",
    };
  } catch (error) {
    logger.warn("[visual coaching] generation failed");

    return {
      status: "failed",
      reason: "ai_unavailable",
    };
  }
}

module.exports = {
  buildCoachingEvidence,
  parseCoaching,
  generateVisualCoaching,
};
