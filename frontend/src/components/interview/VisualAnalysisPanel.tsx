"use client";

import { useEffect, useRef, useState } from "react";

import {
  createCameraController,
  type CameraStatus,
} from "@/lib/visual-analysis/camera-controller";

export type CameraController =
  ReturnType<typeof createCameraController>;

interface Props {
  onController: (controller: CameraController | null) => void;
  disabled?: boolean;
}

export default function VisualAnalysisPanel({
  onController,
  disabled = false,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controllerRef = useRef<CameraController | null>(null);

  const [status, setStatus] =
    useState<CameraStatus>("idle");

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = createCameraController(
      (nextStatus, message) => {
        setStatus(nextStatus);
        setError(message ?? null);
      }
    );

    controllerRef.current = controller;
    onController(controller);

    return () => {
      controller.stop();
      controllerRef.current = null;
      onController(null);
    };
  }, [onController]);

  useEffect(() => {
    if (disabled) {
      controllerRef.current?.stop();
    }
  }, [disabled]);

  async function startCamera() {
    if (!videoRef.current || disabled) return;

    await controllerRef.current?.start(videoRef.current);
  }

  const active =
    status === "ready" ||
    status === "calibrating" ||
    status === "loading";

  return (
    <section className="w-full max-w-xl rounded-xl border border-line-subtle bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-primary">
          Camera Analysis
        </h2>

        <span className="text-xs text-secondary">
          {status === "ready" ? "Analysis ready" : status}
        </span>
      </div>

      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        className="aspect-video w-full rounded-lg bg-black object-contain"
        style={{ transform: "scaleX(-1)" }}
      />

      <div className="mt-3 space-y-2">
        {status === "loading" && (
          <p role="status" className="text-sm text-secondary">
            Loading visual analysis models...
          </p>
        )}

        {status === "calibrating" && (
          <p role="status" className="text-sm text-secondary">
            Sit naturally upright, face the camera, and
            keep your shoulders visible for calibration.
          </p>
        )}

        {status === "ready" && (
          <p role="status" className="text-sm text-secondary">
            Calibration complete. Visual analysis is ready.
          </p>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}. You can continue without camera analysis.
          </p>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            active
              ? controllerRef.current?.stop()
              : void startCamera()
          }
          className="rounded-lg border border-line-subtle px-4 py-2 text-sm font-medium text-primary disabled:opacity-50"
        >
          {active ? "Turn camera off" : "Enable camera"}
        </button>

        <p className="text-xs text-tertiary">
          Video is processed on your device.
          Camera footage is not uploaded.
        </p>
      </div>
    </section>
  );
}
