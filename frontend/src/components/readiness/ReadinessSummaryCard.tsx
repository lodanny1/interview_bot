"use client";

// Interview Readiness Summary (Issue #34). Shown on a finished interview's
// page: how ready you are for the real interview this practice is linked to,
// as of this practice. Practice can be linked here if it wasn't at setup.
//
// The card loads on its own, so a readiness error never affects the
// transcript or the feedback report. It loads again when feedbackStatus
// changes, because readiness waits for this interview's feedback report.

import { useEffect, useState } from "react";
import { Loader2, RefreshCw, TriangleAlert } from "lucide-react";

import { AttachInterviewPicker } from "@/components/readiness/AttachInterviewPicker";
import { InterviewDateLine, ReadinessBody } from "@/components/readiness/ReadinessDetails";
import {
  READINESS_API_URL,
  READINESS_MESSAGES,
  parseSessionReadinessResponse,
  type SessionReadiness,
} from "@/lib/readiness/readiness-state";

type SessionStatus = "ACTIVE" | "PAUSED" | "COMPLETED" | "ABANDONED";

interface ReadinessSummaryCardProps {
  sessionId: string;
  sessionStatus: SessionStatus;
  // The feedback report's state on this page; a change reloads readiness.
  feedbackStatus?: string | null;
}

type CardState =
  | { phase: "loading" }
  | { phase: "loaded"; readiness: SessionReadiness }
  | { phase: "error" };

export const READINESS_COPY = {
  heading: "Interview readiness",
  loading: "Loading readiness…",
  retry: "Try again",
  change: "Change interview",
} as const;

export function ReadinessSummaryCard({
  sessionId,
  sessionStatus,
  feedbackStatus = null,
}: ReadinessSummaryCardProps) {
  const [state, setState] = useState<CardState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);

  const isActive = sessionStatus === "ACTIVE" || sessionStatus === "PAUSED";

  useEffect(() => {
    if (isActive) return;

    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(
          `${READINESS_API_URL}?id=${encodeURIComponent(sessionId)}`,
          { cache: "no-store", signal: controller.signal }
        );
        const readiness =
          response.ok ? parseSessionReadinessResponse(await response.json().catch(() => null)) : null;

        if (controller.signal.aborted) return;
        setState(readiness ? { phase: "loaded", readiness } : { phase: "error" });
      } catch {
        if (!controller.signal.aborted) setState({ phase: "error" });
      }
    }

    void load();
    return () => controller.abort();
  }, [isActive, sessionId, feedbackStatus, attempt]);

  function reload() {
    setEditing(false);
    setState({ phase: "loading" });
    setAttempt((current) => current + 1);
  }

  return (
    <section
      aria-labelledby="readiness-heading"
      className="rounded-xl border border-gray-200 bg-white p-5"
    >
      <h2 id="readiness-heading" className="font-semibold text-gray-900">
        {READINESS_COPY.heading}
      </h2>

      {isActive ? (
        <p className="mt-2 text-sm leading-relaxed text-gray-500">{READINESS_MESSAGES.notCompleted}</p>
      ) : (
        <CardBody
          state={state}
          sessionId={sessionId}
          editing={editing}
          onEdit={setEditing}
          onReload={reload}
        />
      )}
    </section>
  );
}

function CardBody({
  state,
  sessionId,
  editing,
  onEdit,
  onReload,
}: {
  state: CardState;
  sessionId: string;
  editing: boolean;
  onEdit: (editing: boolean) => void;
  onReload: () => void;
}) {
  if (state.phase === "loading") {
    return (
      <p role="status" className="mt-3 flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {READINESS_COPY.loading}
      </p>
    );
  }

  if (state.phase === "error") {
    return (
      <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <p className="flex items-start gap-2 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {READINESS_MESSAGES.loadError}
        </p>
        <button
          type="button"
          onClick={onReload}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {READINESS_COPY.retry}
        </button>
      </div>
    );
  }

  const { readiness } = state;

  if (readiness.status === "not_completed") {
    return <p className="mt-2 text-sm leading-relaxed text-gray-500">{READINESS_MESSAGES.notCompleted}</p>;
  }

  if (readiness.status === "not_attached" || !readiness.targetJob) {
    return (
      <div className="mt-2">
        <p className="text-sm leading-relaxed text-gray-600">{READINESS_MESSAGES.notAttached}</p>
        <AttachInterviewPicker sessionId={sessionId} currentTargetJobId={null} onSaved={onReload} />
      </div>
    );
  }

  const { targetJob } = readiness;

  const sessionNote =
    readiness.sessionFeedback === "unavailable"
      ? READINESS_MESSAGES.sessionUnavailable
      : readiness.sessionFeedback === "failed"
        ? READINESS_MESSAGES.sessionFailed
        : null;

  return (
    <div className="mt-3 space-y-4">
      <InterviewDateLine targetJob={targetJob} />

      {readiness.status === "pending_feedback" ? (
        <p role="status" className="text-sm leading-relaxed text-gray-500">
          {READINESS_MESSAGES.pendingFeedback}
        </p>
      ) : readiness.summary ? (
        <ReadinessBody summary={readiness.summary} currentSessionId={sessionId} />
      ) : (
        <p className="text-sm leading-relaxed text-gray-600">{READINESS_MESSAGES.noScores}</p>
      )}

      {sessionNote && readiness.status !== "pending_feedback" && (
        <p className="text-xs leading-relaxed text-gray-500">{sessionNote}</p>
      )}

      <div className="border-t border-gray-100 pt-3">
        {editing ? (
          <AttachInterviewPicker
            sessionId={sessionId}
            currentTargetJobId={targetJob.id}
            onSaved={onReload}
            onCancel={() => onEdit(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => onEdit(true)}
            className="text-xs font-medium text-gray-600 underline-offset-2 hover:text-gray-900 hover:underline"
          >
            {READINESS_COPY.change}
          </button>
        )}
      </div>
    </div>
  );
}
