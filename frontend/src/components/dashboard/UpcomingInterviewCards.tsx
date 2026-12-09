"use client";

import { useState, type ReactNode } from "react";
import { Building2, CalendarDays, ChevronLeft, ChevronRight, Gauge, Info, Play, Timer } from "lucide-react";
import Link from "next/link";
import { daysUntilPacific as daysUntil, formatPacificDate as formatDate, formatPacificTime as formatTime, isPacificToday as isToday, pacificDateKey } from "@/lib/target-job/interview-schedule";

// GET /me/scheduled-interviews
export interface ScheduledInterview {
  id: string;
  targetJobId?: string | null;
  jobTitle: string;
  company: string | null;
  interviewType: string;
  difficulty: string | null;
  scheduledAt: string | null;
  durationMinutes: number;
}

// GET /me/readiness
export interface ReadinessItem {
  targetJob: {
    id: string;
    jobTitle: string;
    company: string | null;
    interviewDate: string | null;
  };
  // Shape comes from readiness-calculator.js; only `status` is confirmed.
  summary: Record<string, unknown> & { status?: string };
}

// Readiness percentage from the calculator's summary. Field name is a best
// guess; confirm against readiness-calculator.js.
function extractReadinessScore(
  summary: ReadinessItem["summary"],
): number | null {
  const candidates = [
    summary.score,
    summary.readinessScore,
    summary.overallScore,
    summary.percent,
    summary.overall,
  ];

  for (const value of candidates) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return Math.round(value);
    }
  }

  return null;
}

type Upcoming = ScheduledInterview & { scheduledAt: string };

export function matchReadiness(upcoming: Upcoming, items: ReadinessItem[]): ReadinessItem | null {
  if (upcoming.targetJobId) {
    return items.find((item) => item.targetJob.id === upcoming.targetJobId) ?? null;
  }
  // Older backend revisions omit the linked ID during rolling deployment.
  const normalize = (value: string | null) => (value ?? "").trim().toLowerCase();
  const day = pacificDateKey(new Date(upcoming.scheduledAt));
  const matches = items.filter(({ targetJob }) =>
    targetJob.interviewDate === day &&
    normalize(targetJob.jobTitle) === normalize(upcoming.jobTitle) &&
    normalize(targetJob.company) === normalize(upcoming.company),
  );
  return matches.length === 1 ? matches[0] : null;
}

export default function UpcomingInterviewCards({
  upcomingList, readinessItems, fallbackReadiness,
}: {
  upcomingList: Upcoming[];
  readinessItems: ReadinessItem[];
  fallbackReadiness: ReadinessItem | null;
}) {
  const [index, setIndex] = useState(0);
  const count = upcomingList.length;
  const currentIndex = Math.max(0, Math.min(index, count - 1));
  const upcoming = upcomingList[currentIndex] ?? null;
  const matched = upcoming ? matchReadiness(upcoming, readinessItems) : null;
  const targetJobId = upcoming?.targetJobId ?? matched?.targetJob.id ?? null;
  // Never display another job's readiness beside the selected interview.
  const readiness = upcoming ? matched : fallbackReadiness;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6">
      <ReadinessCard readiness={readiness} />
      <UpcomingCard upcoming={upcoming} targetJobId={targetJobId} navigation={count > 1 ? (
        <div className="flex items-center gap-2 text-white" aria-label="Upcoming interview navigation">
          <button type="button" aria-label="Previous interview" disabled={currentIndex === 0}
            onClick={() => setIndex(currentIndex - 1)}
            className="rounded p-1 hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs tabular-nums" aria-live="polite">{currentIndex + 1}/{count}</span>
          <button type="button" aria-label="Next interview" disabled={currentIndex === count - 1}
            onClick={() => setIndex(currentIndex + 1)}
            className="rounded p-1 hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      ) : null} />
    </div>
  );
}

function ReadinessCard({ readiness }: { readiness: ReadinessItem | null }) {
  const score = readiness ? extractReadinessScore(readiness.summary) : null;
  const isReady = readiness?.summary.status === "ready" && score !== null;
  const pct = Math.min(100, Math.max(0, score ?? 0));

  const interviewDate = readiness?.targetJob.interviewDate ?? null;
  const days = interviewDate ? daysUntil(interviewDate) : null;

  let countdown = "No interview date set";
  if (days !== null) {
    if (days < 0) countdown = "Interview date has passed";
    else if (days === 0) countdown = "Interview is today";
    else if (days === 1) countdown = "Interview is tomorrow";
    else countdown = `Interview in ${days} days`;
  }

  return (
    <div className="p-6 bg-card rounded-2xl border border-line-subtle shadow-sm flex flex-col">
      <div className="flex items-start justify-between mb-4">
        <div className="min-w-0">
          <h3 className="text-xl font-medium text-primary">Readiness</h3>

          <p className="text-sm text-tertiary truncate">
            {readiness
              ? [readiness.targetJob.jobTitle, readiness.targetJob.company]
                  .filter(Boolean)
                  .join(" · ")
              : "Interview readiness"}
          </p>
        </div>

        <div className="w-9 h-9 shrink-0 rounded-full bg-tinted flex items-center justify-center">
          <Gauge className="w-5 h-5 text-cta" />
        </div>
      </div>

      {readiness ? (
        <>
          <div className="flex-1 flex items-center justify-center py-2">
            <div className="relative w-28 h-28">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 36 36">
                <circle
                  cx="18"
                  cy="18"
                  r="15.9155"
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="3"
                />

                <circle
                  cx="18"
                  cy="18"
                  r="15.9155"
                  fill="none"
                  stroke="var(--bg-cta)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={`${isReady ? pct : 0}, 100`}
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-medium text-primary leading-none">
                  {isReady ? `${pct}%` : "—"}
                </span>

                <span className="font-mono text-[11px] text-tertiary mt-1">
                  {isReady ? "ready" : "no score yet"}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 px-3 py-2 rounded-full bg-success-bg text-center">
            <span className="font-mono text-xs text-success-text">
              {countdown}
            </span>
          </div>
        </>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 py-6 text-center">
          <p className="text-tertiary">
            Add an interview date to a target job and practice to see how ready
            you are.
          </p>

          <Link
            href="/progress"
            className="text-sm font-semibold text-link hover:text-link-hover"
          >
            Go to Progress
          </Link>
        </div>
      )}
    </div>
  );
}

function UpcomingCard({
  upcoming,
  targetJobId,
  navigation,
}: {
  upcoming: (ScheduledInterview & { scheduledAt: string }) | null;
  targetJobId: string | null;
  navigation: ReactNode;
}) {
  if (!upcoming) {
    return (
      <div className="p-6 rounded-2xl bg-nav-section text-white shadow-sm flex flex-col justify-between min-h-[250px]">
        <span className="inline-flex w-fit items-center gap-2 px-3 py-1 rounded-full bg-white/15 font-mono text-xs uppercase tracking-wider">
          <CalendarDays className="w-3.5 h-3.5" />
          Upcoming
        </span>

        <div>
          <h3 className="text-3xl font-bold tracking-tight mb-3">
            Nothing scheduled
          </h3>

          <p className="text-white/85 mb-6">
            Add an interview to your calendar to start a prep session.
          </p>

          <Link
            href="/calendar"
            className="inline-flex items-center gap-2 px-5 py-3 bg-white text-nav-section text-sm font-semibold rounded-lg hover:bg-white/90 transition-colors"
          >
            <CalendarDays className="w-4 h-4" />
            Open Calendar
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 rounded-2xl bg-nav-section text-white shadow-sm flex flex-col justify-between min-h-[250px]">
      <div className="flex items-start justify-between">
        <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 font-mono text-xs uppercase tracking-wider">
          <CalendarDays className="w-3.5 h-3.5" />
          {isToday(upcoming.scheduledAt)
            ? "Upcoming Today"
            : `Upcoming · ${formatDate(upcoming.scheduledAt)}`}
        </span>

        <div className="flex flex-col items-end gap-1">
          <span className="text-2xl font-medium">
            {formatTime(upcoming.scheduledAt)}
          </span>
          {navigation}
        </div>
      </div>

      <div>
        <h3 className="text-4xl font-bold tracking-tight mb-3">
          {upcoming.jobTitle}
        </h3>

        <div className="flex items-center gap-6 text-white/85 mb-6">
          {upcoming.company && (
            <span className="flex items-center gap-2">
              <Building2 className="w-5 h-5" />
              {upcoming.company}
            </span>
          )}

          <span className="flex items-center gap-2">
            <Timer className="w-5 h-5" />
            {upcoming.durationMinutes} Min • {upcoming.interviewType}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/calendar"
            className="inline-flex items-center gap-2 px-5 py-3 bg-white text-nav-section text-sm font-semibold rounded-lg hover:bg-white/90 transition-colors"
          >
            <Play className="w-4 h-4" />
            Start Prep Session
          </Link>

          <Link
            href={targetJobId ? `/progress?target=${encodeURIComponent(targetJobId)}` : "/progress"}
            className="inline-flex items-center gap-2 px-5 py-3 border border-white/40 text-white text-sm font-semibold rounded-lg hover:bg-white/10 transition-colors"
          >
            <Info className="w-4 h-4" />
            View Details
          </Link>
        </div>
      </div>
    </div>
  );
}
