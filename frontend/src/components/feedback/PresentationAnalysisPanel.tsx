"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import VisualFeedbackCard from "./VisualFeedbackCard";

import {
  parsePresentation,
  type PresentationAnalysis,
} from "@/lib/feedback/presentation-state";

import type {
  FillerMetrics,
} from "@/lib/feedback/feedback-state";

interface Props {
  sessionId: string;
  sessionStatus: string;
  mode: string;
  onGaze?: (percentage: number | null) => void;
  onFillerMetrics?: (metrics: FillerMetrics | null) => void;
}

export function PresentationAnalysisPanel({
  sessionId,
  sessionStatus,
  mode,
  onGaze,
  onFillerMetrics,
}: Props) {
  const [result, setResult] = useState<{
    sessionId: string;
    data: PresentationAnalysis;
  } | null>(null);

  const [phase, setPhase] = useState<
    "loading" | "coaching" | "ready" | "error"
  >("loading");

  const [attempt, setAttempt] = useState(0);

  const finished =
    sessionStatus === "COMPLETED" ||
    sessionStatus === "ABANDONED";

  const enabled = finished && (
    mode === "avatar" || mode === "voice"
  );

  const data = result?.sessionId === sessionId
    ? result.data
    : null;

  const fillers = data?.fillerMetrics ?? null;
  const gaze = data?.visualFeedback?.cameraFacingPercentage ?? null;

  useEffect(() => {
    onGaze?.(enabled ? gaze : null);
  }, [enabled, gaze, onGaze]);

  useEffect(() => {
    onFillerMetrics?.(enabled ? fillers : null);
  }, [enabled, fillers, onFillerMetrics]);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();

    const url =
      `/api/interview/presentation?id=${encodeURIComponent(sessionId)}`;

    async function load() {
      setPhase("loading");

      try {
        const response = await fetch(url, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Presentation request failed");
        }

        const measured = parsePresentation(
          await response.json()
        );

        if (!measured) {
          throw new Error("Invalid presentation response");
        }

        if (controller.signal.aborted) return;

        setResult({
          sessionId,
          data: measured,
        });

        if (!measured.needsAI) {
          setPhase("ready");
          return;
        }

        setPhase("coaching");

        const aiResponse = await fetch(url, {
          method: "POST",
          signal: controller.signal,
        });

        if (!aiResponse.ok) {
          throw new Error("Coaching request failed");
        }

        const coached = parsePresentation(
          await aiResponse.json()
        );

        if (!coached) {
          throw new Error("Invalid coaching response");
        }

        if (controller.signal.aborted) return;

        setResult({
          sessionId,
          data: {
            ...coached,
            visualFeedback:
              coached.visualFeedback ??
              measured.visualFeedback,
            fillerMetrics:
              coached.fillerMetrics ??
              measured.fillerMetrics,
          },
        });

        setPhase("ready");
      } catch {
        if (!controller.signal.aborted) {
          setPhase("error");
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [enabled, sessionId, attempt]);

  if (!enabled) return null;

  if (mode === "voice" && phase !== "error") {
    return null;
  }

  return (
    <section
      aria-label="Presentation analysis"
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5"
    >
      {mode === "avatar" && data?.visualFeedback ? (
        <VisualFeedbackCard visual={data.visualFeedback} />
      ) : (
        <h2 className="font-semibold text-gray-900">
          {mode === "avatar"
            ? "Visual presentation analysis"
            : "Speech analysis"}
        </h2>
      )}

      {(phase === "loading" || phase === "coaching") && (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-gray-500"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          {phase === "loading"
            ? "Loading presentation measurements..."
            : "Preparing personalized coaching..."}
        </p>
      )}

      {mode === "avatar" &&
        phase === "ready" &&
        !data?.visualFeedback && (
          <p className="text-sm text-gray-500">
            No usable visual measurements were recorded
            for this interview.
          </p>
        )}

      {phase === "error" && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-gray-600">
            Some presentation feedback could not be loaded.
          </p>

          <button
            type="button"
            onClick={() => setAttempt(n => n + 1)}
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
          >
            <RefreshCw className="h-4 w-4" />
            Retry presentation analysis
          </button>
        </div>
      )}
    </section>
  );
}
