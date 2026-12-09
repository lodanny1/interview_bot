import {
  createBehaviorAnalyzer,
  type BehaviorMetrics,
} from "./behavior-analysis";

export interface Landmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface VisualFrame {
  timestamp: number;
  face?: Landmark[];
  pose?: Landmark[];
  blendshapes?: Record<string, number>;
}

export interface VisualMetrics {
  version: 1;
  behavior: BehaviorMetrics;
  samples: number;
  faceSamples: number;
  postureSamples: number;
  handSamples: number;
  expressionSamples: number;

  cameraFacingPercentage: number | null;
  lookingAwaySeconds: number | null;
  faceCoverage: number | null;

  slouchingPercentage: number | null;
  averageShoulderTiltDegrees: number | null;
  handMovementEvents: number | null;
  headMovementEvents: number | null;

  smilePercentage: number | null;
  facialMovementScore: number | null;
}

const round = (n: number) => Math.round(n * 10) / 10;

const distance = (a: Landmark, b: Landmark) =>
  Math.hypot(a.x - b.x, a.y - b.y);

const percentage = (count: number, total: number) =>
  total > 0 ? round((count / total) * 100) : null;

function visible(point?: Landmark): point is Landmark {
  return Boolean(
    point &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    (point.visibility ?? 1) >= 0.65
  );
}

export function createVisualAnalyzer() {
  const behavior = createBehaviorAnalyzer();
  let samples = 0;
  let faceSamples = 0;
  let facingSamples = 0;
  let awayMs = 0;
  let postureSamples = 0;
  let slouchSamples = 0;
  let shoulderTiltSum = 0;
  let handSamples = 0;
  let handMovements = 0;
  let headMovements = 0;
  let expressionSamples = 0;
  let smileSamples = 0;
  let expressionChanges = 0;

  let baseline: number | null = null;
  const calibration: number[] = [];

  let previousTimestamp: number | null = null;
  let previousFacing = false;
  let previousHead: Landmark | null = null;
  let previousLeftWrist: Landmark | null = null;
  let previousRightWrist: Landmark | null = null;
  let previousExpression: number[] | null = null;

  function addFrame(frame: VisualFrame) {
    behavior.addFrame(frame);
    samples++;

    const elapsed = previousTimestamp === null
      ? 0
      : Math.max(
          0,
          Math.min(frame.timestamp - previousTimestamp, 500)
        );

    previousTimestamp = frame.timestamp;

    const face = frame.face;
    const pose = frame.pose;

    // Issue #38: approximate camera-facing direction.
    if (face && face.length >= 478) {
      const nose = face[1];
      const leftEye = face[33];
      const rightEye = face[263];

      const leftIris = face[468];
      const rightIris = face[473];

      const leftInner = face[133];
      const rightInner = face[362];

      const eyeWidth = distance(leftEye, rightEye);

      if (eyeWidth > 0.001) {
        faceSamples++;

        const leftDistance = distance(nose, leftEye);
        const rightDistance = distance(nose, rightEye);

        const symmetry =
          Math.min(leftDistance, rightDistance) /
          Math.max(leftDistance, rightDistance);

        const leftCenter =
          (leftEye.x + leftInner.x) / 2;

        const rightCenter =
          (rightEye.x + rightInner.x) / 2;

        const leftOffset =
          Math.abs(leftIris.x - leftCenter) /
          Math.max(
            Math.abs(leftEye.x - leftInner.x),
            0.001
          );

        const rightOffset =
          Math.abs(rightIris.x - rightCenter) /
          Math.max(
            Math.abs(rightEye.x - rightInner.x),
            0.001
          );

        const facing =
          symmetry >= 0.65 &&
          leftOffset <= 0.25 &&
          rightOffset <= 0.25;

        if (facing) facingSamples++;
        if (!facing && !previousFacing) awayMs += elapsed;

        previousFacing = facing;

        if (
          previousHead &&
          distance(nose, previousHead) / eyeWidth > 0.12
        ) {
          headMovements++;
        }

        previousHead = { ...nose };
      }
    } else {
      previousHead = null;
      previousFacing = true;
    }

    // Issue #39: posture and shoulder analysis.
    if (pose) {
      const nose = pose[0];
      const leftShoulder = pose[11];
      const rightShoulder = pose[12];
      const leftWrist = pose[15];
      const rightWrist = pose[16];

      if (
        visible(leftShoulder) &&
        visible(rightShoulder)
      ) {
        const width = distance(
          leftShoulder,
          rightShoulder
        );

        if (width > 0.01) {
          const shoulderY =
            (leftShoulder.y + rightShoulder.y) / 2;

          const tilt =
            Math.atan2(
              Math.abs(leftShoulder.y - rightShoulder.y),
              Math.abs(leftShoulder.x - rightShoulder.x)
            ) * 180 / Math.PI;

          if (visible(nose)) {
            const posture =
              (shoulderY - nose.y) / width;

            if (baseline === null) {
              calibration.push(posture);

              if (calibration.length >= 15) {
                baseline =
                  calibration.reduce((a, b) => a + b, 0) /
                  calibration.length;
              }
            } else {
              postureSamples++;
              shoulderTiltSum += tilt;

              if (posture < baseline * 0.8) {
                slouchSamples++;
              }
            }
          }

          if (visible(leftWrist) || visible(rightWrist)) {
            handSamples++;

            let moved = false;

            if (visible(leftWrist)) {
              if (
                previousLeftWrist &&
                distance(leftWrist, previousLeftWrist) /
                  width > 0.12
              ) {
                moved = true;
              }

              previousLeftWrist = { ...leftWrist };
            } else {
              previousLeftWrist = null;
            }

            if (visible(rightWrist)) {
              if (
                previousRightWrist &&
                distance(rightWrist, previousRightWrist) /
                  width > 0.12
              ) {
                moved = true;
              }

              previousRightWrist = { ...rightWrist };
            } else {
              previousRightWrist = null;
            }

            if (moved) handMovements++;
          } else {
            previousLeftWrist = null;
            previousRightWrist = null;
          }
        }
      }
    } else {
      previousLeftWrist = null;
      previousRightWrist = null;
    }

    // Observable facial movements, not emotion recognition.
    const shapes = frame.blendshapes;

    if (shapes && Object.keys(shapes).length > 0) {
      expressionSamples++;

      const smile =
        ((shapes.mouthSmileLeft ?? 0) +
          (shapes.mouthSmileRight ?? 0)) / 2;

      if (smile >= 0.35) smileSamples++;

      const expression = [
        smile,
        shapes.browInnerUp ?? 0,
        shapes.browDownLeft ?? 0,
        shapes.browDownRight ?? 0,
        shapes.eyeSquintLeft ?? 0,
        shapes.eyeSquintRight ?? 0,
      ];

      if (previousExpression) {
        expressionChanges += expression.reduce(
          (total, value, index) =>
            total + Math.abs(
              value - previousExpression![index]
            ),
          0
        ) / expression.length;
      }

      previousExpression = expression;
    } else {
      previousExpression = null;
    }
  }

  function getMetrics(): VisualMetrics {
    return {
      version: 1,
      behavior: behavior.getMetrics(),
      samples,
      faceSamples,
      postureSamples,
      handSamples,
      expressionSamples,

      cameraFacingPercentage:
        percentage(facingSamples, faceSamples),

      lookingAwaySeconds:
        faceSamples > 0 ? round(awayMs / 1000) : null,

      faceCoverage: percentage(faceSamples, samples),

      slouchingPercentage:
        percentage(slouchSamples, postureSamples),

      averageShoulderTiltDegrees:
        postureSamples > 0
          ? round(shoulderTiltSum / postureSamples)
          : null,

      handMovementEvents:
        handSamples > 0 ? handMovements : null,

      headMovementEvents:
        faceSamples > 0 ? headMovements : null,

      smilePercentage:
        percentage(smileSamples, expressionSamples),

      facialMovementScore:
        expressionSamples > 1
          ? round(
              expressionChanges /
              (expressionSamples - 1) * 100
            )
          : null,
    };
  }

  function resetAnswer() {
    behavior.resetAnswer();
    samples = 0;
    faceSamples = 0;
    facingSamples = 0;
    awayMs = 0;
    postureSamples = 0;
    slouchSamples = 0;
    shoulderTiltSum = 0;
    handSamples = 0;
    handMovements = 0;
    headMovements = 0;
    expressionSamples = 0;
    smileSamples = 0;
    expressionChanges = 0;

    previousTimestamp = null;
    previousFacing = false;
    previousHead = null;
    previousLeftWrist = null;
    previousRightWrist = null;
    previousExpression = null;
  }

  return {
    addFrame,
    calibrateBehavior: behavior.calibrate,
    getMetrics,
    resetAnswer,
    isCalibrated: () => baseline !== null,
  };
}
