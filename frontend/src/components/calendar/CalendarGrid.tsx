"use client";

// Month and week grids for the interview calendar (Issue #43).

import { cn } from "@/lib/utils";
import {
  WEEKDAY_LABELS,
  formatTime,
  groupByDay,
  type CalendarDay,
} from "@/lib/calendar/calendar-dates";
import {
  INTERVIEW_TYPE_LABELS,
  type InterviewType,
  type ScheduledInterview,
} from "@/lib/calendar/scheduled-interview";

export const TYPE_STYLES: Record<InterviewType, string> = {
  technical: "border-l-secondary bg-tinted text-primary",
  behavioral: "border-l-success bg-success-bg text-success-text",
  mixed: "border-l-warning bg-warning-bg text-warning-text",
  other: "border-l-line-strong bg-app text-secondary",
};

interface Props {
  view: "month" | "week";
  days: CalendarDay[];
  interviews: ScheduledInterview[];
  onSelectDay: (date: Date) => void;
  onSelectInterview: (interview: ScheduledInterview) => void;
  onShowWeek: (date: Date) => void;
}

function chipLabel(interview: ScheduledInterview) {
  const time = formatTime(new Date(interview.scheduledAt));
  return `${time} - ${INTERVIEW_TYPE_LABELS[interview.interviewType]}`;
}

function InterviewChip({
  interview,
  detailed,
  onSelect,
}: {
  interview: ScheduledInterview;
  detailed: boolean;
  onSelect: () => void;
}) {
  const time = formatTime(new Date(interview.scheduledAt));
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      aria-label={`${interview.jobTitle}, ${chipLabel(interview)}. Edit interview`}
      title={`${interview.jobTitle}${interview.company ? ` · ${interview.company}` : ""}`}
      className={cn(
        "w-full rounded-sm border-l-2 px-1.5 py-1 text-left font-mono text-[11px] leading-tight",
        "hover:brightness-95 focus-visible:outline-2 focus-visible:outline-focus-ring",
        TYPE_STYLES[interview.interviewType]
      )}
    >
      {detailed ? (
        <>
          <span className="block font-semibold">{time}</span>
          <span className="block truncate font-sans text-xs">{interview.jobTitle}</span>
          <span className="block truncate">
            {INTERVIEW_TYPE_LABELS[interview.interviewType]}
            {interview.company ? ` · ${interview.company}` : ""}
          </span>
        </>
      ) : (
        <>
          <span className="block truncate">{time}</span>
          <span className="hidden truncate sm:block">
            {INTERVIEW_TYPE_LABELS[interview.interviewType]}
          </span>
        </>
      )}
    </button>
  );
}

const MAX_CHIPS_IN_MONTH = 2;

export function CalendarGrid({
  view,
  days,
  interviews,
  onSelectDay,
  onSelectInterview,
  onShowWeek,
}: Props) {
  const byDay = groupByDay(interviews);
  const isWeek = view === "week";

  return (
    <div className="overflow-hidden rounded-xl border border-line-subtle bg-card">
      <div className="grid grid-cols-7 border-b border-line-subtle bg-app/60" role="row">
        {days.slice(0, 7).map((day, i) => (
          <div
            key={WEEKDAY_LABELS[i]}
            role="columnheader"
            aria-label={WEEKDAY_LABELS[i]}
            className="py-3 text-center font-mono text-[11px] font-semibold tracking-wider text-tertiary"
          >
            <span className="hidden md:inline">{WEEKDAY_LABELS[i]}</span>
            <span className="md:hidden" aria-hidden>
              {WEEKDAY_LABELS[i][0]}
            </span>
            {isWeek && (
              <span
                className={cn(
                  "mt-1 block font-sans text-lg",
                  day.isToday ? "font-bold text-link" : "text-primary"
                )}
              >
                {day.date.getDate()}
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7" role="grid" aria-label={isWeek ? "Week" : "Month"}>
        {days.map((day) => {
          const items = byDay.get(day.key) ?? [];
          const shown = isWeek ? items : items.slice(0, MAX_CHIPS_IN_MONTH);
          const hidden = items.length - shown.length;
          const dayLabel = day.date.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
          });

          return (
            <div
              key={day.key}
              role="gridcell"
              data-day={day.key}
              className={cn(
                "group relative border-b border-r border-line-subtle p-1.5 text-left transition-colors [&:nth-child(7n)]:border-r-0",
                isWeek ? "min-h-64" : "min-h-20 sm:min-h-28",
                day.inMonth ? "bg-card hover:bg-app/60" : "bg-app/70 text-tertiary"
              )}
            >
              <button
                type="button"
                onClick={() => onSelectDay(day.date)}
                aria-label={`Add interview on ${dayLabel}${
                  items.length ? `, ${items.length} scheduled` : ""
                }`}
                className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring"
              />
              {!isWeek && (
                <span
                  aria-current={day.isToday ? "date" : undefined}
                  className={cn(
                    "pointer-events-none relative text-sm",
                    day.isToday && "font-bold text-link",
                    !day.isToday && day.inMonth && "text-primary"
                  )}
                >
                  {day.date.getDate()}
                </span>
              )}
              <div className="relative mt-1 space-y-1">
                {shown.map((interview) => (
                  <InterviewChip
                    key={interview.id}
                    interview={interview}
                    detailed={isWeek}
                    onSelect={() => onSelectInterview(interview)}
                  />
                ))}
                {hidden > 0 && (
                  <button
                    type="button"
                    onClick={() => onShowWeek(day.date)}
                    aria-label={`Show ${hidden} more on ${dayLabel} in week view`}
                    className="relative block w-full px-1 text-left text-[11px] font-medium text-link hover:underline"
                  >
                    +{hidden} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
