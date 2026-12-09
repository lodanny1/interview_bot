"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Video, VideoOff } from "lucide-react";

import {
  createCameraController,
  type CameraStatus,
} from "@/lib/visual-analysis/camera-controller";

export type CameraController =
  ReturnType<typeof createCameraController>;

interface Props {
  onController: (controller: CameraController | null) => void;
  disabled?: boolean;
  compact?: boolean;
  controls?: ReactNode;
  onStatusChange?: (status: CameraStatus) => void;
}

export default function VisualAnalysisPanel({
  onController,
  disabled = false,
  compact = false,
  controls,
  onStatusChange,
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
        onStatusChange?.(nextStatus);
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
  }, [onController, onStatusChange]);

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
    <section className={`relative flex ${compact ? "min-h-[220px]" : "min-h-[320px] flex-1"} flex-col overflow-hidden rounded-xl border-2 border-cta bg-slate-950 text-white`}>
      <div className={`relative flex ${compact ? "min-h-[140px]" : "min-h-[220px]"} flex-1 items-center justify-center overflow-hidden`}>
        <video ref={videoRef} muted playsInline autoPlay
          className="absolute inset-0 h-full w-full object-contain"
          style={{ transform: "scaleX(-1)" }} />
        {!active && <div className="relative flex flex-col items-center gap-3 p-6 text-center text-slate-300"><VideoOff className="size-12" /><p>Camera is off</p><p className="text-sm">Enable your camera to start visual analysis.</p></div>}
        <div className="absolute left-3 top-3 rounded-md bg-black/70 px-3 py-2 text-xs">
          <span className="font-semibold">You</span> · {status === "ready" ? "Analysis active" : status === "calibrating" ? "Calibrating" : status === "loading" ? "Loading camera" : "Camera off"}
        </div>
        {(status === "loading" || status === "calibrating" || error) && <div role={error ? "alert" : "status"} className="absolute bottom-3 left-3 right-3 rounded-md bg-black/80 p-3 text-center text-sm">{error ? `${error}. You can continue without camera analysis.` : status === "loading" ? "Loading visual analysis models…" : "Sit naturally upright, face the camera, and keep your shoulders visible."}</div>}
      </div>
      <div className="flex flex-col items-center gap-2 border-t border-white/10 bg-slate-900 p-3">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button type="button" disabled={disabled} onClick={() => active ? controllerRef.current?.stop() : void startCamera()}
            aria-label={active ? "Turn camera off" : "Enable camera"} title={active ? "Turn camera off" : "Enable camera"}
            className="flex size-11 items-center justify-center rounded-full bg-slate-700 text-white hover:bg-slate-600 disabled:opacity-50">
            {active ? <Video className="size-5" /> : <VideoOff className="size-5" />}
          </button>
          {controls}
        </div>
        <p className="text-center text-xs text-slate-300">Video is processed on your device. Camera footage is not uploaded.</p>
      </div>
    </section>
  );
}
