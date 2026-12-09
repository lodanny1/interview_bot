// Interview Readiness Summary (Issue #34). Shows readiness for one real
// interview: the date and countdown, the readiness score and level, the area
// to focus on, and which practice sessions it's based on. Used on a finished
// interview's page and on /progress.

import Link from "next/link";
import { CalendarDays, Target, TrendingUp } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  READINESS_LEVELS,
  READINESS_MESSAGES,
  countdownLabel,
  daysUntil,
  focusTip,
  formatInterviewDate,
  targetJobName,
  type ReadinessPractice,
  type ReadinessSummary,
  type ReadinessTargetJob,
} from "@/lib/readiness/readiness-state";

export function InterviewDateLine({
  targetJob,
  today,
}: {
  targetJob: ReadinessTargetJob;
  today?: Date;
}) {
  const days = daysUntil(targetJob.interviewDate, today);

  return (
    <div>
      <p className="text-sm font-semibold text-gray-900">{targetJobName(targetJob)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500">
        <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {targetJob.interviewDate && days !== null ? (
          <span>
            Interview {formatInterviewDate(targetJob.interviewDate)} ·{" "}
            <span className={cn("font-medium", days < 0 ? "text-gray-500" : "text-gray-800")}>
              {countdownLabel(days)}
            </span>
          </span>
        ) : (
          <span>
            {READINESS_MESSAGES.noDate}{" "}
            <Link href="/target-job" className="font-medium text-gray-700 underline hover:text-gray-900">
              Add one
            </Link>
          </span>
        )}
      </p>
    </div>
  );
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function PracticeCounts({ practice }: { practice: ReadinessPractice }) {
  const parts = [`${plural(practice.finished, "practice session")} finished`];

  if (practice.awaitingFeedback > 0) {
    parts.push(`${practice.awaitingFeedback} waiting for feedback`);
  }
  if (practice.notScorable > 0) {
    parts.push(`${practice.notScorable} couldn't be scored`);
  }
  if (practice.inProgress > 0) {
    parts.push(`${practice.inProgress} in progress`);
  }

  return <p className="text-xs text-gray-500">{parts.join(" · ")}</p>;
}

function formatShortDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function ReadinessScore({ summary }: { summary: ReadinessSummary }) {
  if (summary.status !== "ready" || summary.readinessScore === null || !summary.level) {
    return null;
  }

  const level = READINESS_LEVELS[summary.level];

  return (
    <div className="flex items-center gap-4">
      <div
        className={cn(
          "flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4",
          level.ring
        )}
        aria-label={`Readiness score ${summary.readinessScore} out of 100`}
      >
        <span className="text-xl font-bold text-gray-900">{summary.readinessScore}</span>
      </div>
      <div>
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1",
            level.badge
          )}
        >
          {level.label}
        </span>
        <p className="mt-1 text-xs text-gray-500">
          Readiness score out of 100, from your last{" "}
          {plural(summary.sessionsCounted, "scored practice session")}
        </p>
        {summary.latestScore !== null && summary.sessionsCounted > 1 && (
          <p className="mt-0.5 text-xs text-gray-500">Latest practice: {summary.latestScore}</p>
        )}
      </div>
    </div>
  );
}

export function ReadinessBody({
  summary,
  currentSessionId,
}: {
  summary: ReadinessSummary;
  // On an interview's own page, its entry in "Based on" isn't a link.
  currentSessionId?: string;
}) {
  if (summary.status !== "ready") {
    return (
      <div className="space-y-2">
        <p className="text-sm leading-relaxed text-gray-600">
          {summary.practice.finished === 0 && summary.practice.inProgress === 0
            ? READINESS_MESSAGES.noPractice
            : READINESS_MESSAGES.noScores}
        </p>
        {(summary.practice.finished > 0 || summary.practice.inProgress > 0) && (
          <PracticeCounts practice={summary.practice} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ReadinessScore summary={summary} />

      {summary.confidence === "early" && (
        <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs leading-relaxed text-gray-600">
          {READINESS_MESSAGES.early}
        </p>
      )}

      {summary.focus && (
        <div className="flex gap-2">
          <Target className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-gray-900">
              Focus next: {summary.focus.label}{" "}
              <span className="font-normal text-gray-500">({summary.focus.average})</span>
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-600">{focusTip(summary.focus)}</p>
          </div>
        </div>
      )}

      {summary.strongest && (
        <div className="flex gap-2">
          <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p className="text-sm text-gray-700">
            Strongest: <span className="font-medium text-gray-900">{summary.strongest.label}</span>{" "}
            <span className="text-gray-500">({summary.strongest.average})</span>
          </p>
        </div>
      )}

      {summary.basedOn.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Based on
          </h3>
          <ul className="space-y-1">
            {summary.basedOn.map((item) => {
              const date = formatShortDate(item.completedAt);
              const label = item.title || "Practice session";

              return (
                <li key={item.sessionId} className="flex items-center justify-between gap-3 text-sm">
                  {item.sessionId === currentSessionId ? (
                    <span className="truncate text-gray-700">
                      {label}
                      <span className="text-gray-400"> (this one)</span>
                    </span>
                  ) : (
                    <Link
                      href={`/interviews/${encodeURIComponent(item.sessionId)}`}
                      className="truncate text-gray-700 underline-offset-2 hover:text-gray-900 hover:underline"
                    >
                      {label}
                    </Link>
                  )}
                  <span className="shrink-0 text-xs text-gray-500">
                    {date ? `${date} · ` : ""}
                    <span className="font-medium text-gray-700">{item.overallScore}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <PracticeCounts practice={summary.practice} />
    </div>
  );
}
