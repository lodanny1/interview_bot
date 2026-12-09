import { Suspense } from "react";
import ProgressDashboard from "@/components/progress/ProgressDashboard";
import { resumeSessionToken } from "@/lib/resume/resume-session";
import {
  parseFeedbackReport,
  parseFillerMetrics,
} from "@/lib/feedback/feedback-state";
import {
  getCandidateWords,
  type MessageWithWords,
} from "@/lib/speech/session-words";
import { computeSpeechMetrics } from "@/lib/speech/metrics";
import type {
  TargetProgress,
  TargetProgressSession,
} from "@/lib/progress/target-progress";

type RawSession = Omit<
  TargetProgressSession,
  "score" | "fillers" | "pace" | "categories" | "strengths" | "improvements"
> & {
  report: unknown;
  fillerMetrics?: unknown;
  answers: MessageWithWords[];
};
type RawGroup = Omit<TargetProgress, "sessions"> & { sessions: RawSession[] };

async function loadProgress(): Promise<TargetProgress[]> {
  const token = await resumeSessionToken();
  const base = process.env.BACKEND_URL?.replace(/\/$/, "");
  if (!token || !base) throw new Error("Progress service unavailable");
  const response = await fetch(`${base}/me/progress`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Progress service unavailable");
  const body = (await response.json()) as { progress: RawGroup[] };
  if (!Array.isArray(body.progress))
    throw new Error("Invalid progress response");
  return body.progress.map((group) => ({
    target: group.target,
    summary: group.summary,
    sessions: group.sessions.map((session) => {
      const report = parseFeedbackReport(session.report);
      const pace = computeSpeechMetrics(
        getCandidateWords({ messages: session.answers }),
      ).pace;
      const filler = parseFillerMetrics(
        session.fillerMetrics ?? report?.fillerMetrics,
      );
      return {
        id: session.id,
        title: session.title,
        mode: session.mode,
        status: session.status,
        completedAt: session.completedAt,
        feedbackStatus: session.feedbackStatus,
        score: report?.overallScore ?? null,
        fillers:
          filler?.status === "ready" ? filler.data.fillerPercentage : null,
        pace: pace.status === "ready" ? pace.data.wpm : null,
        gaze: session.gaze ?? null,
        categories: report?.categories ?? [],
        strengths: report?.strengths.map((item) => item.point) ?? [],
        improvements:
          report?.improvements.map((item) =>
            [item.point, item.suggestion].filter(Boolean).join(" — "),
          ) ?? [],
      };
    }),
  }));
}

export default async function ProgressPage() {
  const groups = await loadProgress().catch(() => null);

  if (groups === null) {
    return (
      <main className="mx-auto max-w-5xl space-y-4 p-8">
        <h1 className="text-3xl font-bold">Progress</h1>
        <p role="alert">
          Unable to load your interview progress. Refresh to retry.
        </p>
      </main>
    );
  }

  return (
    <Suspense>
      <ProgressDashboard groups={groups} />
    </Suspense>
  );
}
