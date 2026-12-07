import type { VisualFrame } from "./visual-metrics";

const WINDOW_MS = 5000;
const SAMPLE_MS = 200;
const BASELINE_SAMPLES = 15;

const SIGNALS = {
  browLowering: ["browDownLeft", "browDownRight"],
  browRaising: ["browInnerUp", "browOuterUpLeft", "browOuterUpRight"],
  frowning: ["mouthFrownLeft", "mouthFrownRight"],
  lipPressing: ["mouthPressLeft", "mouthPressRight"],
  smiling: ["mouthSmileLeft", "mouthSmileRight"],
  eyeSquinting: ["eyeSquintLeft", "eyeSquintRight"],
  jawOpening: ["jawOpen"],
} as const;

type Signal = keyof typeof SIGNALS;

const signalNames = Object.keys(SIGNALS) as Signal[];

type SignalValues = Partial<Record<Signal, number>>;

export interface BehaviorWindow {
  startSeconds: number;
  endSeconds: number;
  samples: number;
  faceCoverage: number;
  evidenceQuality: number;
  signals: SignalValues;
  baselineDeviation: SignalValues;
}

export interface BehaviorEvent {
  startSeconds: number;
  endSeconds: number;
  behavior: Signal;
  intensity: number;
  evidenceQuality: number;
}

export interface BehaviorMetrics {
  durationSeconds: number;
  evidenceQuality: number | null;
  baselineCalibrated: boolean;
  windows: BehaviorWindow[];
  events: BehaviorEvent[];
  averageSignals: SignalValues;
  sustainedActivityPercentage: SignalValues;
}

const round = (n: number) => Math.round(n * 10) / 10;

function extractSignals(
  shapes: Record<string, number>
): SignalValues {
  const result: SignalValues = {};

  for (const name of signalNames) {
    const values = SIGNALS[name].map(key => shapes[key]);

    if (
      values.every(
        value => Number.isFinite(value) &&
          value >= 0 && value <= 1
      )
    ) {
      result[name] =
        values.reduce((a, b) => a + b, 0) /
        values.length;
    }
  }

  return result;
}

interface Bucket {
  samples: number;
  faceSamples: number;
  sums: SignalValues;
  counts: SignalValues;
  active: SignalValues;
}

function createBucket(): Bucket {
  return {
    samples: 0,
    faceSamples: 0,
    sums: {},
    counts: {},
    active: {},
  };
}

export function createBehaviorAnalyzer() {
  let baseline: SignalValues = {};
  let baselineBucket = createBucket();

  let answerStart: number | null = null;
  let lastTimestamp: number | null = null;
  let total = createBucket();

  const buckets = new Map<number, Bucket>();

  function isCalibrated() {
    return baselineBucket.faceSamples >= BASELINE_SAMPLES;
  }

  function calibrate(frame: VisualFrame) {
    if (
      isCalibrated() ||
      !frame.face ||
      !frame.blendshapes
    ) return;

    const values = extractSignals(frame.blendshapes);

    if (!signalNames.every(key => values[key] !== undefined)) {
      return;
    }

    baselineBucket.faceSamples++;

    for (const key of signalNames) {
      baselineBucket.sums[key] =
        (baselineBucket.sums[key] ?? 0) +
        values[key]!;
    }

    if (isCalibrated()) {
      baseline = {};

      for (const key of signalNames) {
        baseline[key] =
          baselineBucket.sums[key]! /
          baselineBucket.faceSamples;
      }
    }
  }

  function updateBucket(
    bucket: Bucket,
    frame: VisualFrame
  ) {
    bucket.samples++;

    if (!frame.face || !frame.blendshapes) return;

    const values = extractSignals(frame.blendshapes);

    if (Object.keys(values).length === 0) return;

    bucket.faceSamples++;

    for (const key of signalNames) {
      const value = values[key];

      if (value === undefined) continue;

      bucket.sums[key] =
        (bucket.sums[key] ?? 0) + value;

      bucket.counts[key] =
        (bucket.counts[key] ?? 0) + 1;

      // Require both noticeable activity and deviation
      // from the candidate's calibrated baseline.
      const threshold = isCalibrated()
        ? Math.max(0.35, (baseline[key] ?? 0) + 0.15)
        : 0.35;

      if (value >= threshold) {
        bucket.active[key] =
          (bucket.active[key] ?? 0) + 1;
      }
    }
  }

  function addFrame(frame: VisualFrame) {
    if (!Number.isFinite(frame.timestamp)) return;

    if (
      lastTimestamp !== null &&
      frame.timestamp <= lastTimestamp
    ) return;

    if (answerStart === null) {
      answerStart = frame.timestamp;
    }

    lastTimestamp = frame.timestamp;

    const index = Math.floor(
      (frame.timestamp - answerStart) / WINDOW_MS
    );

    let bucket = buckets.get(index);

    if (!bucket) {
      bucket = createBucket();
      buckets.set(index, bucket);
    }

    updateBucket(bucket, frame);
    updateBucket(total, frame);
  }

  function quality(bucket: Bucket, durationMs: number) {
    if (!bucket.faceSamples || !bucket.samples) return 0;

    const coverage = bucket.faceSamples / bucket.samples;

    const expected = Math.max(
      1,
      Math.ceil(durationMs / SAMPLE_MS)
    );

    const sampling = Math.min(
      1,
      bucket.samples / expected
    );

    const evidence = Math.min(
      1,
      bucket.faceSamples / 15
    );

    return round(100 * (
      coverage * 0.5 +
      sampling * 0.25 +
      evidence * 0.15 +
      (isCalibrated() ? 1 : 0) * 0.1
    ));
  }

  function getMetrics(): BehaviorMetrics {
    const durationMs =
      answerStart !== null && lastTimestamp !== null
        ? lastTimestamp - answerStart + SAMPLE_MS
        : 0;

    const windows: BehaviorWindow[] = [];
    const events: BehaviorEvent[] = [];

    for (const [index, bucket] of buckets.entries()) {
      const start = index * WINDOW_MS;
      const end = Math.min(start + WINDOW_MS, durationMs);

      const signals: SignalValues = {};
      const deviation: SignalValues = {};

      for (const key of signalNames) {
        const count = bucket.counts[key] ?? 0;
        if (!count) continue;

        const average = (bucket.sums[key] ?? 0) / count;

        signals[key] = round(average * 100);

        if (isCalibrated()) {
          deviation[key] = round(
            (average - (baseline[key] ?? 0)) * 100
          );
        }
      }

      const evidenceQuality = quality(bucket, end - start);

      windows.push({
        startSeconds: round(start / 1000),
        endSeconds: round(end / 1000),
        samples: bucket.samples,
        faceCoverage: round(
          bucket.faceSamples / bucket.samples * 100
        ),
        evidenceQuality,
        signals,
        baselineDeviation: deviation,
      });

      // Suppress events with weak or insufficient evidence.
      if (evidenceQuality < 65 || bucket.faceSamples < 10) {
        continue;
      }

      for (const key of signalNames) {
        const count = bucket.counts[key] ?? 0;

        if (!count || key === "jawOpening") continue;

        const activeRatio =
          (bucket.active[key] ?? 0) / count;

        if (activeRatio >= 0.6) {
          events.push({
            startSeconds: round(start / 1000),
            endSeconds: round(end / 1000),
            behavior: key,
            intensity: signals[key]!,
            evidenceQuality,
          });
        }
      }
    }

    const averageSignals: SignalValues = {};
    const sustainedActivityPercentage: SignalValues = {};

    for (const key of signalNames) {
      const count = total.counts[key] ?? 0;
      if (!count) continue;

      averageSignals[key] = round(
        (total.sums[key] ?? 0) / count * 100
      );

      sustainedActivityPercentage[key] = round(
        (total.active[key] ?? 0) / count * 100
      );
    }

    return {
      durationSeconds: round(durationMs / 1000),
      evidenceQuality: total.faceSamples > 0
        ? quality(total, durationMs)
        : null,
      baselineCalibrated: isCalibrated(),
      windows,
      events,
      averageSignals,
      sustainedActivityPercentage,
    };
  }

  function resetAnswer() {
    answerStart = null;
    lastTimestamp = null;
    total = createBucket();
    buckets.clear();
  }

  function resetCalibration() {
    baseline = {};
    baselineBucket = createBucket();
    resetAnswer();
  }

  return {
    calibrate,
    addFrame,
    getMetrics,
    resetAnswer,
    resetCalibration,
    isCalibrated,
  };
}
