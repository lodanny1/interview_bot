import {
  createVisualAnalyzer,
  type VisualMetrics,
} from "./visual-metrics";

export type CameraStatus =
  | "idle"
  | "loading"
  | "calibrating"
  | "ready"
  | "failed"
  | "stopped";

export function createCameraController(
  onStatus?: (status: CameraStatus, error?: string) => void
) {
  const analyzer = createVisualAnalyzer();

  let stream: MediaStream | null = null;
  let video: HTMLVideoElement | null = null;

  let faceModel:
    import("@mediapipe/tasks-vision").FaceLandmarker | null = null;

  let poseModel:
    import("@mediapipe/tasks-vision").PoseLandmarker | null = null;

  let animationId: number | null = null;
  let running = false;
  let collecting = false;
  let calibrated = false;
  let lastSample = -Infinity;
  let lastVideoTime = -1;
  let generation = 0;

  const SAMPLE_INTERVAL = 200;

  function stop() {
    generation++;
    running = false;
    collecting = false;

    if (animationId !== null) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }

    stream?.getTracks().forEach((track) => track.stop());
    stream = null;

    if (video) {
      video.pause();
      video.srcObject = null;
    }

    faceModel?.close();
    poseModel?.close();

    faceModel = null;
    poseModel = null;
    video = null;

    onStatus?.("stopped");
  }

  function processFrame(timestamp: number) {
    if (!running || !video) return;

    try {
      if (
        timestamp - lastSample >= SAMPLE_INTERVAL &&
        video.readyState >= 2 &&
        video.currentTime !== lastVideoTime &&
        (!calibrated || collecting)
      ) {
        lastSample = timestamp;
        lastVideoTime = video.currentTime;

        const face = faceModel?.detectForVideo(
          video,
          timestamp
        );

        const pose = poseModel?.detectForVideo(
          video,
          timestamp
        );

        const blendshapes: Record<string, number> = {};

        for (
          const category of
          face?.faceBlendshapes?.[0]?.categories ?? []
        ) {
          blendshapes[category.categoryName] =
            category.score;
        }

        const frame = {
          timestamp,
          face: face?.faceLandmarks?.[0],
          pose: pose?.landmarks?.[0],
          blendshapes,
        };

        if (!calibrated) {
          analyzer.calibrateBehavior(frame);
        }

        analyzer.addFrame(frame);

        if (!calibrated && analyzer.isCalibrated()) {
          calibrated = true;
          analyzer.resetAnswer();
          onStatus?.("ready");
        }
      }

      animationId = requestAnimationFrame(processFrame);
    } catch (error) {
      stop();

      onStatus?.(
        "failed",
        error instanceof Error
          ? error.message
          : "Visual analysis failed."
      );
    }
  }

  async function start(element: HTMLVideoElement) {
    stop();

    const currentGeneration = generation;
    const cancelled = () =>
      currentGeneration !== generation;

    video = element;
    calibrated = analyzer.isCalibrated();
    lastSample = -Infinity;
    lastVideoTime = -1;

    onStatus?.("loading");

    try {
      const {
        FilesetResolver,
        FaceLandmarker,
        PoseLandmarker,
      } = await import("@mediapipe/tasks-vision");

      if (cancelled()) return;

      const vision = await FilesetResolver.forVisionTasks(
        "/mediapipe/wasm"
      );

      if (cancelled()) return;

      const face = await FaceLandmarker.createFromOptions(
        vision,
        {
          baseOptions: {
            modelAssetPath:
              "/mediapipe/models/face_landmarker.task",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
        }
      );

      if (cancelled()) {
        face.close();
        return;
      }

      faceModel = face;

      const pose = await PoseLandmarker.createFromOptions(
        vision,
        {
          baseOptions: {
            modelAssetPath:
              "/mediapipe/models/pose_landmarker_lite.task",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numPoses: 1,
        }
      );

      if (cancelled()) {
        pose.close();
        return;
      }

      poseModel = pose;

      const camera =
        await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: "user",
          },
          audio: false,
        });

      if (cancelled()) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }

      stream = camera;

      element.srcObject = stream;
      element.muted = true;
      element.playsInline = true;

      await element.play();

      if (cancelled()) return;

      running = true;

      onStatus?.(
        calibrated ? "ready" : "calibrating"
      );

      animationId = requestAnimationFrame(processFrame);
    } catch (error) {
      if (cancelled()) return;

      stop();

      onStatus?.(
        "failed",
        error instanceof Error
          ? error.message
          : "Unable to initialize camera."
      );
    }
  }

  function startAnswer() {
    analyzer.resetAnswer();
    collecting = true;
  }

  function finishAnswer(): VisualMetrics {
    collecting = false;

    const metrics = analyzer.getMetrics();

    analyzer.resetAnswer();

    return metrics;
  }

  return {
    start,
    stop,
    startAnswer,
    finishAnswer,
    getMetrics: analyzer.getMetrics,
    isCalibrated: analyzer.isCalibrated,
  };
}
