interface VisualAnswer {
  questionNumber: number;
  messageId: string;
  cameraFacingPercentage: number | null;
  slouchingPercentage: number | null;
  evidenceQuality: number | null;
  handMovementEvents: number | null;
  samples: number;
}

interface VisualEvent {
  questionNumber: number;
  messageId: string;
  behavior: string;
  startSeconds: number;
  endSeconds: number;
  evidenceQuality: number;
}

export interface VisualFeedback {
  status: "ready";
  answersAnalyzed: number;
  answersSubmitted: number;
  samples: number;
  faceCoverage: number | null;
  cameraFacingPercentage: number | null;
  slouchingPercentage: number | null;
  lookingAwaySeconds: number | null;
  handMovementEvents: number | null;
  headMovementEvents: number | null;
  evidenceQuality: number | null;
  answers: VisualAnswer[];
  events: VisualEvent[];
  coaching: {
    summary: string;
    suggestions: string[];
    answerCoaching?: {
      answerNumber: number;
      observation: string;
      improvement: string;
      exercise: string;
    }[];
  } | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value &&
    typeof value === "object" &&
    !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function number(
  value: unknown,
  max = Number.MAX_SAFE_INTEGER
): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max
    ? value
    : null;
}

function count(value: unknown): number | null {
  const result = number(value);

  return result !== null && Number.isInteger(result)
    ? result
    : null;
}

const BEHAVIORS = new Set([
  "browLowering",
  "browRaising",
  "frowning",
  "lipPressing",
  "smiling",
  "eyeSquinting",
  "jawOpening",
]);

export function parseVisualFeedback(
  value: unknown
): VisualFeedback | null {
  const raw = record(value);

  if (!raw || raw.status !== "ready" || raw.version !== 1) {
    return null;
  }

  const samples = count(raw.samples);
  const answersAnalyzed = count(raw.answersAnalyzed);
  const answersSubmitted = count(raw.answersSubmitted);

  if (
    samples === null ||
    samples === 0 ||
    answersAnalyzed === null ||
    answersAnalyzed === 0 ||
    answersSubmitted === null ||
    answersAnalyzed > answersSubmitted
  ) return null;

  const answers: VisualAnswer[] = [];
  const events: VisualEvent[] = [];

  for (const item of Array.isArray(raw.answers)
    ? raw.answers
    : []) {
    const answer = record(item);
    const metrics = record(answer?.metrics);
    const behavior = record(metrics?.behavior);

    if (!answer || !metrics) continue;

    const questionNumber = count(answer.questionNumber);
    const answerSamples = count(metrics.samples);

    if (
      !questionNumber ||
      questionNumber > answersSubmitted ||
      !answerSamples ||
      typeof answer.messageId !== "string"
    ) continue;

    answers.push({
      questionNumber,
      messageId: answer.messageId,
      samples: answerSamples,
      cameraFacingPercentage: number(
        metrics.cameraFacingPercentage, 100
      ),
      slouchingPercentage: number(
        metrics.slouchingPercentage, 100
      ),
      handMovementEvents: count(metrics.handMovementEvents),
      evidenceQuality: number(behavior?.evidenceQuality, 100),
    });
  }

  const answerIds = new Map(
    answers.map(answer => [
      answer.messageId,
      answer.questionNumber,
    ])
  );

  for (const item of Array.isArray(raw.events)
    ? raw.events
    : []) {
    const event = record(item);

    if (!event) continue;

    const start = number(event.startSeconds, 7200);
    const end = number(event.endSeconds, 7200);
    const quality = number(event.evidenceQuality, 100);
    const questionNumber = count(event.questionNumber);

    if (
      start === null ||
      end === null ||
      end <= start ||
      quality === null ||
      quality < 65 ||
      !questionNumber ||
      typeof event.messageId !== "string" ||
      answerIds.get(event.messageId) !== questionNumber ||
      typeof event.behavior !== "string" ||
      !BEHAVIORS.has(event.behavior)
    ) continue;

    events.push({
      questionNumber,
      messageId: event.messageId,
      behavior: event.behavior,
      startSeconds: start,
      endSeconds: end,
      evidenceQuality: quality,
    });
  }

  const coaching = record(raw.coaching);

  const answerCoaching: NonNullable<
    NonNullable<VisualFeedback["coaching"]>["answerCoaching"]
  > = [];

  const seen = new Set<number>();

  for (const item of Array.isArray(coaching?.answerCoaching)
    ? coaching.answerCoaching
    : []) {

    const entry = record(item);
    if (!entry) continue;

    const answerNumber = count(entry.answerNumber);

    if (
      !answerNumber ||
      seen.has(answerNumber) ||
      !answers.some(a => a.questionNumber === answerNumber) ||
      typeof entry.observation !== "string" ||
      typeof entry.improvement !== "string" ||
      typeof entry.exercise !== "string"
    ) continue;

    if (
      !entry.observation.trim() ||
      !entry.improvement.trim() ||
      !entry.exercise.trim()
    ) continue;

    seen.add(answerNumber);

    answerCoaching.push({
      answerNumber,
      observation: entry.observation.slice(0, 2400),
      improvement: entry.improvement.slice(0, 2400),
      exercise: entry.exercise.slice(0, 2400),
    });
  }

  return {
    status: "ready",
    samples,
    answersAnalyzed,
    answersSubmitted,
    faceCoverage: number(raw.faceCoverage, 100),
    cameraFacingPercentage: number(
      raw.cameraFacingPercentage, 100
    ),
    slouchingPercentage: number(
      raw.slouchingPercentage, 100
    ),
    lookingAwaySeconds: number(raw.lookingAwaySeconds),
    handMovementEvents: count(raw.handMovementEvents),
    headMovementEvents: count(raw.headMovementEvents),
    evidenceQuality: number(raw.evidenceQuality, 100),
    answers,
    events,
    coaching:
      coaching?.status === "ready" &&
      typeof coaching.summary === "string"
        ? {
            summary: coaching.summary.slice(0, 2400),
            ...(answerCoaching.length > 0 && {
              answerCoaching,
            }),
            suggestions: Array.isArray(coaching.suggestions)
              ? coaching.suggestions
                  .filter((s): s is string =>
                    typeof s === "string"
                  )
                  .slice(0, 4)
                  .map(s => s.slice(0, 600))
              : [],
          }
        : null,
  };
}
