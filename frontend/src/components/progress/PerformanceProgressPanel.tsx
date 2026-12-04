"use client";

// Performance Progress Tracking (Issue #36). Shown on the Progress page.
// Loads the user's progress across completed interviews. Every score comes
// from a feedback report already saved with that interview, so leaving and
// coming back shows the same results (Scenario 4). Interviews without a score
// are listed with the reason and never counted (Scenario 3).

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Loader2,
  Minus,
  RefreshCw,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { scoreBadgeColor, scoreColor, scoreLabel } from "@/lib/feedback/feedback-score";
import {
  PROGRESS_API_URL,
  PROGRESS_MESSAGES,
  TREND_LABELS,
  parseProgressResponse,
  unscoredLabel,
  type CategoryProgress,
  type InterviewPoint,
  type PerformanceProgress,
  type Trend,
} from "@/lib/progress/progress-state";

export const PROGRESS_COPY = {
  heading: "Performance progress",
  loading: "Loading your progress…",
  retry: "Try again",
  chart: "Overall score over time",
  categories: "Skill breakdown",
  interviews: "Completed interviews",
  start: "Start an interview",
} as const;

type PanelState =
  | { phase: "loading" }
  | { phase: "loaded"; progress: PerformanceProgress }
  | { phase: "error" };

function formatDate(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function signed(value: number, suffix = "") {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded}${suffix}`;
}

function TrendBadge({ trend }: { trend: Trend | null }) {
  if (!trend) return null;

  const Icon = trend === "improving" ? ArrowUpRight : trend === "declining" ? ArrowDownRight : Minus;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1",
        trend === "improving" && "bg-emerald-50 text-emerald-700 ring-emerald-200",
        trend === "steady" && "bg-gray-50 text-gray-700 ring-gray-200",
        trend === "declining" && "bg-amber-50 text-amber-800 ring-amber-200"
      )}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {TREND_LABELS[trend]}
    </span>
  );
}

function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-gray-900">{value}</p>
      {detail ? <p className="mt-0.5 text-xs text-gray-500">{detail}</p> : null}
    </div>
  );
}

// Plain SVG line of overall scores, oldest to newest. Only scored interviews
// are plotted.
function ScoreChart({ points }: { points: InterviewPoint[] }) {
  const scored = points.filter((p) => p.scored && p.overallScore !== null);
  if (scored.length < 2) return null;

  const width = 600;
  const height = 180;
  const padX = 28;
  const padY = 16;

  const x = (i: number) => padX + (i * (width - padX * 2)) / (scored.length - 1);
  const y = (score: number) => padY + ((100 - score) * (height - padY * 2)) / 100;

  const path = scored
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.overallScore!).toFixed(1)}`)
    .join(" ");

  return (
    <figure className="rounded-xl border border-gray-200 bg-white p-4">
      <figcaption className="mb-2 text-sm font-semibold text-gray-900">{PROGRESS_COPY.chart}</figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full"
        role="img"
        aria-label={`${PROGRESS_COPY.chart}: ${scored.map((p) => p.overallScore).join(", ")}`}
      >
        {[0, 50, 100].map((tick) => (
          <g key={tick}>
            <line x1={padX} x2={width - padX} y1={y(tick)} y2={y(tick)} stroke="#e5e7eb" strokeDasharray="4 4" />
            <text x={4} y={y(tick) + 4} fontSize="10" fill="#9ca3af">
              {tick}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="#0ea5e9" strokeWidth="2.5" strokeLinejoin="round" />
        {scored.map((p, i) => (
          <g key={p.sessionId}>
            <circle cx={x(i)} cy={y(p.overallScore!)} r="4.5" fill="#0ea5e9" stroke="white" strokeWidth="2">
              <title>{`${p.title} · ${formatDate(p.completedAt)} · ${p.overallScore}`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-xs text-gray-400">
        <span>{formatDate(scored[0].completedAt)}</span>
        <span>{formatDate(scored[scored.length - 1].completedAt)}</span>
      </div>
    </figure>
  );
}

function CategoryRow({ category }: { category: CategoryProgress }) {
  const score = category.latestScore;

  return (
    <li className="flex items-center gap-3">
      <span className="w-32 shrink-0 text-sm text-gray-600">{category.label}</span>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-gray-200">
        {score !== null ? (
          <div className={cn("h-full rounded-full", scoreColor(score))} style={{ width: `${score}%` }} />
        ) : null}
      </div>
      <span className="w-10 text-right text-sm font-medium text-gray-700">
        {score !== null ? score : "—"}
      </span>
      <span
        className={cn(
          "w-12 text-right text-xs",
          category.change === null && "text-gray-400",
          category.change !== null && category.change > 0 && "text-emerald-600",
          category.change !== null && category.change < 0 && "text-amber-700",
          category.change === 0 && "text-gray-500"
        )}
      >
        {category.change !== null ? signed(category.change) : ""}
      </span>
    </li>
  );
}

function InterviewRow({ point }: { point: InterviewPoint }) {
  return (
    <li>
      <Link
        href={`/interviews/${encodeURIComponent(point.sessionId)}`}
        className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 hover:bg-gray-100"
      >
        <div className="min-w-0">
          <p className="truncate font-medium text-gray-900">{point.title}</p>
          <p className="text-xs text-gray-500">
            {formatDate(point.completedAt)}
            {point.focusArea ? ` · ${point.focusArea}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {point.scored && point.overallScore !== null ? (
            <span
              className={cn("rounded-full px-2 py-0.5 text-sm font-semibold ring-1", scoreBadgeColor(point.overallScore))}
              aria-label={`Score ${point.overallScore} out of 100`}
            >
              {point.overallScore}
            </span>
          ) : (
            <span className="text-xs text-gray-500">{unscoredLabel(point)}</span>
          )}
          <ArrowRight className="h-4 w-4 text-gray-400" aria-hidden />
        </div>
      </Link>
    </li>
  );
}

function EmptyState({ message, showStart }: { message: string; showStart?: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center">
      <TrendingUp className="mx-auto mb-2 h-6 w-6 text-gray-400" aria-hidden />
      <p className="text-sm text-gray-600">{message}</p>
      {showStart ? (
        <Link
          href="/interview/setup"
          className="mt-3 inline-block rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700"
        >
          {PROGRESS_COPY.start}
        </Link>
      ) : null}
    </div>
  );
}

function ProgressBody({ progress }: { progress: PerformanceProgress }) {
  const { overall, totals } = progress;
  // Newest first in the list; the chart reads oldest to newest.
  const newestFirst = [...progress.interviews].reverse();

  if (progress.status === "no_interviews") {
    return <EmptyState message={PROGRESS_MESSAGES.noInterviews} showStart />;
  }

  return (
    <div className="space-y-6">
      {progress.status === "no_scored_interviews" ? (
        <EmptyState message={PROGRESS_MESSAGES.noScored} />
      ) : null}

      {overall ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {overall.latestScore !== null ? (
              <span className="text-sm text-gray-600">
                Latest: <strong>{scoreLabel(overall.latestScore)}</strong>
              </span>
            ) : null}
            <TrendBadge trend={overall.trend} />
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile
              label="Latest score"
              value={String(overall.latestScore)}
              detail={overall.change !== null ? `${signed(overall.change)} since first` : "Your starting point"}
            />
            <StatTile label="Average" value={String(overall.averageScore)} />
            <StatTile label="Best" value={String(overall.bestScore)} />
            <StatTile
              label="Scored interviews"
              value={String(totals.scoredInterviews)}
              detail={`of ${totals.completedInterviews} completed`}
            />
          </div>

          {progress.status === "baseline" ? (
            <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-800">{PROGRESS_MESSAGES.baseline}</p>
          ) : (
            <ScoreChart points={progress.interviews} />
          )}

          <section>
            <h3 className="mb-3 text-sm font-semibold text-gray-900">{PROGRESS_COPY.categories}</h3>
            <ul className="space-y-3">
              {progress.categories
                .filter((category) => category.scoredInterviews > 0)
                .map((category) => (
                  <CategoryRow key={category.key} category={category} />
                ))}
            </ul>
            {progress.fillers ? (
              <p className="mt-3 text-xs text-gray-500">
                Filler words: {progress.fillers.latestPercentage}% of words in your latest measured interview
                {progress.fillers.change !== null ? ` (${signed(progress.fillers.change, " pts")} since first)` : ""}.
              </p>
            ) : null}
          </section>
        </>
      ) : null}

      <section>
        <h3 className="mb-3 text-sm font-semibold text-gray-900">{PROGRESS_COPY.interviews}</h3>
        {totals.unscoredInterviews > 0 && overall ? (
          <p className="mb-2 text-xs text-gray-500">{PROGRESS_MESSAGES.unscoredNote(totals.unscoredInterviews)}</p>
        ) : null}
        <ul className="space-y-2">
          {newestFirst.map((point) => (
            <InterviewRow key={point.sessionId} point={point} />
          ))}
        </ul>
      </section>
    </div>
  );
}

export function PerformanceProgressPanel() {
  const [state, setState] = useState<PanelState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(PROGRESS_API_URL, { cache: "no-store", signal: controller.signal });
        const progress = response.ok
          ? parseProgressResponse(await response.json().catch(() => null))
          : null;

        if (controller.signal.aborted) return;
        setState(progress ? { phase: "loaded", progress } : { phase: "error" });
      } catch {
        if (!controller.signal.aborted) setState({ phase: "error" });
      }
    }

    load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <section aria-labelledby="performance-progress-heading" className="space-y-4">
      <h2 id="performance-progress-heading" className="text-lg font-semibold text-gray-900">
        {PROGRESS_COPY.heading}
      </h2>

      {state.phase === "loading" ? (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {PROGRESS_COPY.loading}
        </p>
      ) : null}

      {state.phase === "error" ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
          <p className="flex items-center gap-2 text-sm text-rose-700">
            <TriangleAlert className="h-4 w-4" aria-hidden />
            {PROGRESS_MESSAGES.loadError}
          </p>
          <button
            type="button"
            onClick={() => {
              setState({ phase: "loading" });
              setAttempt((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {PROGRESS_COPY.retry}
          </button>
        </div>
      ) : null}

      {state.phase === "loaded" ? <ProgressBody progress={state.progress} /> : null}
    </section>
  );
}
