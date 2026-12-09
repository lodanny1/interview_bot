"use client";

import { canUse, useSubscriptionAccess } from "@/components/settings/SubscriptionAccess";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";

import { useEffect, useState } from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import { ArrowLeft, Lock, MessageSquare, Mic, User } from "lucide-react";

import { FeedbackReportPanel } from "@/components/feedback/FeedbackReportPanel";
import { PresentationAnalysisPanel } from "@/components/feedback/PresentationAnalysisPanel";
import { QuestionFeedbackList } from "@/components/feedback/QuestionFeedbackList";
import type {
  QuestionFeedback,
  FeedbackStatus,
  FillerMetrics,
} from "@/lib/feedback/feedback-state";
import FillerMetric from "@/components/feedback/FillerMetric";
import { ReadinessSummaryCard } from "@/components/readiness/ReadinessSummaryCard";
import { cn } from "@/lib/utils";

import SpeechAnalysisCard from "@/components/feedback/SpeechAnalysisCard";
import {
  RECOGNIZED_COPY,
  RecognizedResponseDetails,
} from "@/components/interview/RecognizedResponseDetails";
import { summarizeRecognizedResponses } from "@/lib/speech/recognized-response";
import { computeSpeechMetrics } from "@/lib/speech/metrics";
import { getCandidateWords } from "@/lib/speech/session-words";

import type {
  ActiveInterviewSession,
  InterviewMessage,
  InterviewMode,
} from "@/types/interview";

const RESULT_TABS = [
  "Overview",
  "Answers",
  "Presentation",
  "Transcript",
] as const;
type ResultTab = (typeof RESULT_TABS)[number];

export default function InterviewHistoryDetailPage() {
  const { tier, upgrade } = useSubscriptionAccess();
  const standard = canUse(tier, "STANDARD");
  const pro = canUse(tier, "PRO");
  const params = useParams();
  const [tab, setTab] = useState<ResultTab>("Overview");
  const [overallScore, setOverallScore] = useState<number | null>(null);
  const [gaze, setGaze] = useState<number | null>(null);

  useEffect(() => {
    if (tab !== "Answers") return;
    const anchor = window.location.hash.slice(1);
    if (anchor.startsWith("question-feedback-")) {
      document.getElementById(anchor)?.scrollIntoView({ block: "start" });
    }
  }, [tab]);

  const sessionId = typeof params.id === "string" ? params.id : "";

  const [session, setSession] = useState<ActiveInterviewSession | null>(null);

  const [loading, setLoading] = useState(Boolean(sessionId));

  const [error, setError] = useState<string | null>(
    sessionId ? null : "Interview session id is missing.",
  );

  // Per Question Feedback (Issue #31); filled in by the feedback panel.
  const [questionFeedback, setQuestionFeedback] = useState<QuestionFeedback[]>(
    [],
  );

  const [fillerMetrics, setFillerMetrics] = useState<FillerMetrics | null>(
    null,
  );

  // Interview Readiness Summary (Issue #34) reloads when the report's
  // status changes; filled in by the feedback panel.
  const [feedbackStatus, setFeedbackStatus] = useState<
    FeedbackStatus | "error" | null
  >(null);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    let cancelled = false;

    async function loadSession() {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch(
          `/api/interview/session?id=${encodeURIComponent(sessionId)}`,
          {
            method: "GET",
            cache: "no-store",
          },
        );

        const body = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(body?.error || "Unable to load interview.");
        }

        const loadedSession = {
          ...body.session,
          messages: body.session.messages.map((message: InterviewMessage) => ({
            ...message,
            timestamp: new Date(message.timestamp),
          })),
        };

        if (!cancelled) {
          setSession(loadedSession);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load interview.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadSession();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p className="text-sm text-gray-500">Loading interview...</p>
      </div>
    );
  }

  if (error || !session) {
    return (
      <PageContainer>
        <Link
          href="/interviews"
          className="inline-flex items-center gap-2 self-start text-sm text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to interviews
        </Link>

        <div className="rounded-xl border border-red-200 bg-red-50 p-6">
          <h1 className="font-semibold text-red-900">
            Unable to load interview
          </h1>

          <p className="mt-2 text-sm text-red-700">{error}</p>
        </div>
      </PageContainer>
    );
  }

  // Plain function call (not a hook), so it is fine after the early returns above.
  // No word timing yet (#23) => the card shows an "unavailable" state, not fake numbers.
  const speechMetrics = computeSpeechMetrics(getCandidateWords(session));

  // Review Speech Transcript (Issue #24): spoken / edited counts for the transcript header.
  const recognizedSummary = summarizeRecognizedResponses(
    session.messages,
    session.mode,
  );
  const showRecognizedSummary =
    recognizedSummary.spoken > 0 || recognizedSummary.unavailable > 0;

  return (
    <PageContainer>
      <Link
        href="/interviews"
        className="inline-flex items-center gap-2 self-start text-sm text-gray-600 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to interviews
      </Link>

      <div className="flex items-start justify-between gap-6">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <ModeIcon mode={session.mode} />

            <StatusBadge status={session.status} />
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-primary">
            {session.title}
          </h1>

          <p className="mt-2 text-sm text-gray-500">
            {session.durationMinutes} minute interview
          </p>
        </div>
        {(session.status === "ACTIVE" || session.status === "PAUSED") && (
          <Link
            href={`/interview/session?id=${encodeURIComponent(session.id)}`}
            className="inline-flex h-10 items-center rounded-full bg-gray-900 px-5 text-sm font-semibold text-white hover:bg-gray-700"
          >
            {session.status === "PAUSED"
              ? "Resume Interview"
              : "Return to Interview"}
          </Link>
        )}
      </div>

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <ResultMetric
          label="Overall score"
          value={overallScore === null ? "—" : `${overallScore}/100`}
        />
        <ResultMetric
          label={
            session.mode === "avatar" ? "Camera-facing gaze" : "Interview mode"
          }
          value={
            session.mode === "avatar"
              ? gaze === null
                ? "—"
                : `${gaze.toFixed(1)}%`
              : session.mode === "voice"
                ? "Voice"
                : "Text"
          }
        />
        <ResultMetric
          label="Filler words"
          value={
            fillerMetrics?.status === "ready"
              ? `${fillerMetrics.data.fillerPercentage.toFixed(1)}%`
              : "—"
          }
        />
      </div>

      <nav
        aria-label="Interview results sections"
        className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1"
      >
        {RESULT_TABS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={tab === item}
            onClick={() => { if (!standard && (item === "Answers" || item === "Presentation")) upgrade({ tier: "STANDARD", feature: item === "Answers" ? "Per-question feedback" : "Presentation analysis" }); else setTab(item); }}
            className={cn(
              "min-w-fit flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600",
              !standard && (item === "Answers" || item === "Presentation") ? "bg-gray-50 text-gray-500 hover:bg-gray-100" : tab === item
                ? "bg-blue-50 text-blue-700"
                : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
            )}
          >
            {!standard && (item === "Answers" || item === "Presentation") && <Lock className="size-3.5 shrink-0" aria-hidden="true" />}
            {item}{!standard && (item === "Answers" || item === "Presentation") && <span className="text-xs font-normal">Standard</span>}
          </button>
        ))}
      </nav>

      {/* Keep report loaders mounted across tabs so changing views does not restart requests. */}
      <div hidden={tab !== "Overview"}>
        <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
          <div
            onClick={(event) => {
              const target = event.target;
              if (!(target instanceof Element)) return;
              const link = target.closest<HTMLAnchorElement>(
                'a[href^="#question-feedback-"]',
              );
              if (link) {
                if (standard) setTab("Answers");
                else { event.preventDefault(); upgrade({ tier: "STANDARD", feature: "Per-question feedback" }); }
              }
            }}
          >
            <FeedbackReportPanel
              sessionId={session.id}
              sessionStatus={session.status}
              onOverallScore={setOverallScore}
              onQuestionFeedback={setQuestionFeedback}
              onFeedbackStatus={setFeedbackStatus}
            />
          </div>
          <aside className="space-y-6">
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="font-semibold text-gray-900">Session Details</h2>

              <dl className="mt-4 space-y-4 text-sm">
                <DetailRow
                  label="Mode"
                  value={
                    session.mode === "avatar"
                      ? "Video"
                      : session.mode.charAt(0).toUpperCase() +
                        session.mode.slice(1)
                  }
                />

                <DetailRow
                  label="Status"
                  value={
                    session.status.charAt(0) +
                    session.status.slice(1).toLowerCase()
                  }
                />

                <DetailRow
                  label="Duration"
                  value={`${session.durationMinutes} min`}
                />

                <DetailRow
                  label="Started"
                  value={formatDateTime(session.startedAt)}
                />

                <DetailRow
                  label="Completion"
                  value={formatCompletionReason(session.completionReason)}
                />
              </dl>
            </div>
            <ReadinessSummaryCard
              sessionId={session.id}
              sessionStatus={session.status}
              feedbackStatus={feedbackStatus}
            />
          </aside>
        </div>
      </div>

      <div hidden={tab !== "Answers" || !standard}>
        {questionFeedback.length > 0 ? (
          <QuestionFeedbackList questions={questionFeedback} />
        ) : (
          <div className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-500">
            {feedbackStatus === "ready"
              ? "No per-question feedback is available for this interview."
              : "Question feedback will appear when the report is ready. Check Overview for report status."}
          </div>
        )}
      </div>

      <div hidden={tab !== "Presentation" || !standard}>
        {standard && <>
        <div
          className={cn(
            "grid items-start gap-6",
            session.mode === "avatar" && "lg:grid-cols-[1fr_2fr]",
          )}
        >
          <SpeechAnalysisCard
            metrics={speechMetrics}
            fillerWords={<FillerMetric result={fillerMetrics} />}
          />
          <PresentationAnalysisPanel
            sessionId={session.id}
            sessionStatus={session.status}
            mode={!pro && session.mode === "avatar" ? "voice" : session.mode}
            onFillerMetrics={setFillerMetrics}
            onGaze={setGaze}
          />
        </div>
        {!pro && session.mode === "avatar" && <button type="button" className="mt-4 flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-600 hover:bg-gray-100" onClick={() => upgrade({ tier: "PRO", feature: "Eye contact and body language analysis" })}><Lock className="size-4" aria-hidden="true" /> Unlock video analysis · Pro</button>}
        </>}
      </div>

      <div hidden={tab !== "Transcript"}>
        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-6 py-4">
            <h2 className="font-semibold text-gray-900">
              Interview Transcript
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              Full conversation from this practice session.
            </p>

            {showRecognizedSummary && (
              <p className="mt-2 text-xs font-medium text-gray-600">
                {RECOGNIZED_COPY.summary(recognizedSummary)}
              </p>
            )}
          </div>

          <div className="space-y-6 p-6">
            {session.messages.length === 0 ? (
              <p className="text-sm text-gray-500">
                No messages were saved for this interview.
              </p>
            ) : (
              session.messages.map((message) => (
                <TranscriptMessage
                  key={message.id}
                  message={message}
                  mode={session.mode}
                />
              ))
            )}
          </div>
        </section>
      </div>
    </PageContainer>
  );
}

function ResultMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5">
      <p className="text-sm font-medium text-gray-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-gray-900">
        {value}
      </p>
    </div>
  );
}

function TranscriptMessage({
  message,
  mode,
}: {
  message: InterviewMessage;
  mode: InterviewMode;
}) {
  return (
    <div
      className={cn(
        "flex max-w-[85%] items-start gap-3",
        message.role === "candidate" && "ml-auto flex-row-reverse",
      )}
    >
      <div className="h-8 w-8 shrink-0 rounded-full bg-gray-200" />

      <div>
        <div
          className={cn(
            "rounded-2xl px-4 py-3 text-sm leading-relaxed",
            message.role === "interviewer"
              ? "bg-gray-100 text-gray-900"
              : "bg-gray-700 text-white",
          )}
        >
          {message.content}
        </div>

        <p
          className={cn(
            "mt-1 text-xs text-gray-400",
            message.role === "candidate" && "text-right",
          )}
        >
          {message.role === "interviewer" ? "Interviewer" : "You"}
        </p>

        <RecognizedResponseDetails message={message} mode={mode} />
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-gray-500">{label}</dt>

      <dd className="text-right font-medium text-gray-900">{value}</dd>
    </div>
  );
}

function ModeIcon({ mode }: { mode: InterviewMode }) {
  const icons = {
    text: MessageSquare,
    voice: Mic,
    avatar: User,
  };

  const Icon = icons[mode];

  return (
    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-100">
      <Icon className="h-4 w-4 text-gray-600" />
    </div>
  );
}

function StatusBadge({ status }: { status: ActiveInterviewSession["status"] }) {
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-1 text-xs font-medium",
        status === "COMPLETED"
          ? "bg-green-100 text-green-700"
          : status === "ABANDONED"
            ? "bg-red-100 text-red-700"
            : status === "PAUSED"
              ? "bg-blue-100 text-blue-700"
              : "bg-yellow-100 text-yellow-700",
      )}
    >
      {status === "COMPLETED"
        ? "Completed"
        : status === "ABANDONED"
          ? "Abandoned"
          : status === "PAUSED"
            ? "Paused"
            : "Active"}
    </span>
  );
}

function formatDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatCompletionReason(
  reason: ActiveInterviewSession["completionReason"],
) {
  if (reason === "TIME_LIMIT") {
    return "Time limit reached";
  }

  if (reason === "USER_ENDED") {
    return "Ended by candidate";
  }

  if (reason === "ABANDONED") {
    return "Abandoned";
  }

  return "—";
}
