"use client";

// "Next Session" card for the interview calendar (Issue #43).

import Link from "next/link";
import { ArrowRight, CalendarPlus, Clock, Pencil } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { countdownLabel, formatSessionTime } from "@/lib/calendar/calendar-dates";
import {
  DIFFICULTY_LABELS,
  INTERVIEW_TYPE_LABELS,
  type ScheduledInterview,
} from "@/lib/calendar/scheduled-interview";

export const PREP_MATERIAL_HREF = "/interview/setup";

interface Props {
  interview: ScheduledInterview | null;
  now: Date;
  onAdd: () => void;
  onEdit: (interview: ScheduledInterview) => void;
}

export function NextSessionCard({ interview, now, onAdd, onEdit }: Props) {
  if (!interview) {
    return (
      <section
        aria-labelledby="next-session-title"
        className="rounded-2xl border border-line-subtle bg-card p-6"
      >
        <h2 id="next-session-title" className="text-lg font-semibold text-primary">
          Next Session
        </h2>
        <p className="mt-3 text-sm text-secondary">
          No upcoming interviews yet. Add one to see a countdown and a prep checklist here.
        </p>
        <Button size="sm" className="mt-4" onClick={onAdd}>
          <CalendarPlus className="size-4" aria-hidden />
          Add an interview
        </Button>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="next-session-title"
      className="relative overflow-hidden rounded-2xl border border-line-subtle bg-card p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-tinted/60 blur-2xl"
      />
      <div className="relative flex items-center justify-between gap-3">
        <h2 id="next-session-title" className="text-lg font-semibold text-primary">
          Next Session
        </h2>
        <span className="rounded bg-tinted px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-secondary">
          {countdownLabel(interview, now)}
        </span>
      </div>

      <div className="relative mt-4 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-2xl font-medium leading-tight text-primary break-words">
            {interview.jobTitle}
          </p>
          {interview.company && (
            <p className="mt-1 text-sm text-secondary">{interview.company}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onEdit(interview)}
          aria-label={`Edit ${interview.jobTitle}`}
          className="rounded-lg p-1.5 text-tertiary hover:bg-hover hover:text-primary"
        >
          <Pencil className="size-4" />
        </button>
      </div>

      <p className="relative mt-2 flex items-center gap-1.5 text-sm text-secondary">
        <Clock className="size-4" aria-hidden />
        {formatSessionTime(interview)}
      </p>

      <div className="relative mt-4 flex flex-wrap gap-2">
        <span className="rounded-full border border-success/30 bg-success-bg px-3 py-1 font-mono text-[11px] text-success-text">
          {INTERVIEW_TYPE_LABELS[interview.interviewType]} Focus
        </span>
        {interview.difficulty && (
          <span className="rounded-full bg-app px-3 py-1 font-mono text-[11px] text-secondary">
            Difficulty: {DIFFICULTY_LABELS[interview.difficulty]}
          </span>
        )}
      </div>

      <Link
        href={PREP_MATERIAL_HREF}
        className="relative mt-6 flex items-center justify-between rounded-lg border border-line px-4 py-3 text-sm font-semibold text-primary hover:bg-app"
      >
        Review Preparation Material
        <ArrowRight className="size-4" aria-hidden />
      </Link>
    </section>
  );
}
