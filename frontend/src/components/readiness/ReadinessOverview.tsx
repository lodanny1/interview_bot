"use client";

// Interview Readiness Summary (Issue #34). The /progress section: how ready
// you are for each real interview, soonest first. A target job shows up here
// once it has an interview date or linked practice.

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw, TriangleAlert } from "lucide-react";

import { InterviewDateLine, ReadinessBody } from "@/components/readiness/ReadinessDetails";
import {
  READINESS_MESSAGES,
  READINESS_OVERVIEW_API_URL,
  parseReadinessOverviewResponse,
  sortByInterviewDate,
  type JobReadiness,
} from "@/lib/readiness/readiness-state";

type OverviewState =
  | { phase: "loading" }
  | { phase: "loaded"; items: JobReadiness[] }
  | { phase: "error" };

export const OVERVIEW_COPY = {
  heading: "Interview Readiness",
  subheading: "How prepared you are for each upcoming interview, based on the practice you've linked to it.",
  loading: "Loading readiness…",
  retry: "Try again",
  addDate: "Add an interview date",
  practice: "Start a practice session",
} as const;

export function ReadinessOverview() {
  const [state, setState] = useState<OverviewState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(READINESS_OVERVIEW_API_URL, {
          cache: "no-store",
          signal: controller.signal,
        });
        const items = response.ok
          ? parseReadinessOverviewResponse(await response.json().catch(() => null))
          : null;

        if (controller.signal.aborted) return;
        setState(items ? { phase: "loaded", items: sortByInterviewDate(items) } : { phase: "error" });
      } catch {
        if (!controller.signal.aborted) setState({ phase: "error" });
      }
    }

    void load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <section aria-labelledby="readiness-overview-heading" className="mb-8">
      <div className="mb-4">
        <h2 id="readiness-overview-heading" className="text-lg font-semibold text-gray-900">
          {OVERVIEW_COPY.heading}
        </h2>
        <p className="text-sm text-gray-500">{OVERVIEW_COPY.subheading}</p>
      </div>

      {state.phase === "loading" && (
        <p role="status" className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {OVERVIEW_COPY.loading}
        </p>
      )}

      {state.phase === "error" && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-start gap-2 text-sm text-amber-900">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {READINESS_MESSAGES.loadError}
          </p>
          <button
            type="button"
            onClick={() => {
              setState({ phase: "loading" });
              setAttempt((current) => current + 1);
            }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {OVERVIEW_COPY.retry}
          </button>
        </div>
      )}

      {state.phase === "loaded" && state.items.length === 0 && (
        <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6">
          <p className="text-sm text-gray-600">{READINESS_MESSAGES.overviewEmpty}</p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-medium">
            <Link href="/target-job" className="text-gray-900 underline">
              {OVERVIEW_COPY.addDate}
            </Link>
            <Link href="/interview/setup" className="text-gray-900 underline">
              {OVERVIEW_COPY.practice}
            </Link>
          </div>
        </div>
      )}

      {state.phase === "loaded" && state.items.length > 0 && (
        <ul aria-label="Readiness by interview" className="grid gap-4 md:grid-cols-2">
          {state.items.map((item) => (
            <li
              key={item.targetJob.id}
              className="space-y-4 rounded-xl border border-gray-200 bg-white p-5"
            >
              <InterviewDateLine targetJob={item.targetJob} />
              {item.summary ? (
                <ReadinessBody summary={item.summary} />
              ) : (
                <p className="text-sm text-gray-600">{READINESS_MESSAGES.summaryError}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
