"use client";

// Manage Interview Calendar (Issue #43).
// Loads the user's scheduled interviews once, then lets them browse by month or
// week, add / edit / delete interviews, and tick off the prep checklist for the
// next one. Everything is saved on the backend, so leaving and coming back
// shows the same calendar.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/Button";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { cn } from "@/lib/utils";
import {
  addDays,
  addMonths,
  formatMonthTitle,
  formatWeekTitle,
  monthGrid,
  nextInterview,
  startOfDay,
  weekGrid,
} from "@/lib/calendar/calendar-dates";
import {
  CALENDAR_MESSAGES,
  deleteScheduledInterview,
  fetchScheduledInterviews,
  saveScheduledInterview,
} from "@/lib/calendar/calendar-client";
import {
  compareBySchedule,
  toInput,
  type ChecklistItem,
  type ScheduledInterview,
  type ScheduledInterviewInput,
} from "@/lib/calendar/scheduled-interview";
import { CalendarGrid } from "./CalendarGrid";
import {
  InterviewFormDialog,
  type FormSubmitResult,
} from "./InterviewFormDialog";
import { NextSessionCard } from "./NextSessionCard";
import { PrepChecklist } from "./PrepChecklist";

type LoadState = "loading" | "ready" | "error";
type View = "month" | "week";
type DialogState =
  | { mode: "create"; date: Date }
  | { mode: "edit"; interview: ScheduledInterview }
  | null;

interface Props {
  // For tests: a fixed "now" so the calendar and countdown are predictable.
  now?: Date;
}

function upsert(list: ScheduledInterview[], item: ScheduledInterview) {
  const others = list.filter((existing) => existing.id !== item.id);
  return [...others, item].sort(compareBySchedule);
}

function useNow(fixed?: Date) {
  const [now, setNow] = useState(() => fixed ?? new Date());
  useEffect(() => {
    if (fixed) return;
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [fixed]);
  return fixed ?? now;
}

export function InterviewCalendar({ now: fixedNow }: Props) {
  const now = useNow(fixedNow);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [interviews, setInterviews] = useState<ScheduledInterview[]>([]);
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState(() =>
    startOfDay(fixedNow ?? new Date()),
  );
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checklistSaving, setChecklistSaving] = useState(false);

  // Checklist saves are queued so quick clicks don't race each other.
  const checklistQueue = useRef<{
    inFlight: boolean;
    pending: {
      interview: ScheduledInterview;
      checklist: ChecklistItem[];
    } | null;
    confirmed: Map<string, ScheduledInterview>;
  }>({ inFlight: false, pending: null, confirmed: new Map() });

  const load = useCallback(async () => {
    setLoadState("loading");
    const result = await fetchScheduledInterviews();
    if (!result) {
      setLoadState("error");
      return;
    }
    setInterviews(result);
    setLoadState("ready");
  }, []);

  useEffect(() => {
    // Load once on mount; load() only sets state after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const days = useMemo(
    () =>
      view === "month"
        ? monthGrid(cursor.getFullYear(), cursor.getMonth(), now)
        : weekGrid(cursor, now),
    [view, cursor, now],
  );

  const upcoming = useMemo(
    () => nextInterview(interviews, now),
    [interviews, now],
  );

  function move(step: -1 | 1) {
    setCursor((current) =>
      view === "month" ? addMonths(current, step) : addDays(current, step * 7),
    );
  }

  function goToToday() {
    setCursor(startOfDay(now));
  }

  function changeView(next: View) {
    if (next === view) return;
    // Keep the same place: week view opens on today if it's in the shown month.
    if (
      next === "week" &&
      cursor.getMonth() === now.getMonth() &&
      cursor.getFullYear() === now.getFullYear()
    ) {
      setCursor(startOfDay(now));
    }
    setView(next);
  }

  function showWeek(date: Date) {
    setCursor(startOfDay(date));
    setView("week");
  }

  async function handleSubmit(
    input: ScheduledInterviewInput,
  ): Promise<FormSubmitResult> {
    const editing = dialog?.mode === "edit" ? dialog.interview : null;
    const result = await saveScheduledInterview(input, editing?.id);

    if (!result.ok) {
      if (result.notFound) {
        setDialog(null);
        setNotice(CALENDAR_MESSAGES.notFound);
        void load();
      }
      return result;
    }

    setInterviews((list) => upsert(list, result.interview));
    setDialog(null);
    setNotice(null);
    // Show the month the interview landed in.
    const when = new Date(result.interview.scheduledAt);
    if (view === "month")
      setCursor(new Date(when.getFullYear(), when.getMonth(), 1));
    else setCursor(startOfDay(when));
    return { ok: true };
  }

  async function handleDelete(): Promise<FormSubmitResult> {
    if (dialog?.mode !== "edit") return { ok: true };
    const { id } = dialog.interview;
    const result = await deleteScheduledInterview(id);

    if (!result.ok && !result.notFound) return result;

    setInterviews((list) => list.filter((item) => item.id !== id));
    setDialog(null);
    setNotice(result.ok ? null : CALENDAR_MESSAGES.notFound);
    return { ok: true };
  }

  async function flushChecklist() {
    const queue = checklistQueue.current;
    if (queue.inFlight || !queue.pending) return;

    const { interview, checklist } = queue.pending;
    queue.pending = null;
    queue.inFlight = true;
    setChecklistSaving(true);

    const result = await saveScheduledInterview(
      toInput(interview, { checklist }),
      interview.id,
      CALENDAR_MESSAGES.checklistFailed,
    );

    queue.inFlight = false;

    if (result.ok) {
      queue.confirmed.set(interview.id, result.interview);
      if (!queue.pending) {
        setInterviews((list) => upsert(list, result.interview));
        setChecklistSaving(false);
      }
    } else {
      // Undo back to what the server last confirmed and drop queued changes.
      queue.pending = null;
      const confirmed = queue.confirmed.get(interview.id) ?? interview;
      setInterviews((list) => upsert(list, confirmed));
      setChecklistSaving(false);
      setNotice(result.notFound ? CALENDAR_MESSAGES.notFound : result.message);
      if (result.notFound) void load();
      return;
    }

    void flushChecklist();
  }

  function handleChecklistChange(checklist: ChecklistItem[]) {
    if (!upcoming) return;
    const queue = checklistQueue.current;
    if (!queue.confirmed.has(upcoming.id))
      queue.confirmed.set(upcoming.id, upcoming);

    setInterviews((list) => upsert(list, { ...upcoming, checklist }));
    queue.pending = { interview: upcoming, checklist };
    void flushChecklist();
  }

  const title =
    view === "month" ? formatMonthTitle(cursor) : formatWeekTitle(cursor);

  return (
    <PageContainer>
      <PageHeader
        title="Calendar"
        subtitle="Schedule your upcoming interviews and review prep material to prepare."
      />

      {notice && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg bg-error-bg px-4 py-3 text-sm text-error-text"
        >
          <span className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="rounded p-0.5 hover:bg-white/50"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-app p-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => move(-1)}
                aria-label={
                  view === "month" ? "Previous month" : "Previous week"
                }
                className="rounded-lg p-1.5 text-primary hover:bg-hover"
              >
                <ChevronLeft className="size-5" />
              </button>
              <h2
                aria-live="polite"
                className="min-w-0 text-xl font-medium text-primary sm:text-2xl"
              >
                {title}
              </h2>
              <button
                type="button"
                onClick={() => move(1)}
                aria-label={view === "month" ? "Next month" : "Next week"}
                className="rounded-lg p-1.5 text-primary hover:bg-hover"
              >
                <ChevronRight className="size-5" />
              </button>
              <button
                type="button"
                onClick={goToToday}
                className="ml-1 rounded-lg px-2 py-1 text-sm font-medium text-link hover:bg-hover"
              >
                Today
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Calendar view"
                className="flex rounded-lg border border-line bg-card p-1"
              >
                {(["month", "week"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={view === option}
                    onClick={() => changeView(option)}
                    className={cn(
                      "rounded-md px-4 py-1.5 text-sm font-medium",
                      view === option
                        ? "bg-tinted text-primary"
                        : "text-secondary hover:bg-app",
                    )}
                  >
                    {option === "month" ? "Month" : "Week"}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                onClick={() =>
                  setDialog({
                    mode: "create",
                    date: view === "week" ? cursor : now,
                  })
                }
              >
                <Plus className="size-4" aria-hidden />
                Upcoming Interview
              </Button>
            </div>
          </div>

          {loadState === "loading" && <CalendarSkeleton />}

          {loadState === "error" && (
            <div
              role="alert"
              className="flex flex-col items-center gap-3 rounded-xl border border-line-subtle bg-card px-6 py-16 text-center"
            >
              <TriangleAlert className="size-8 text-error" aria-hidden />
              <p className="max-w-sm text-sm text-secondary">
                {CALENDAR_MESSAGES.loadFailed}
              </p>
              <Button variant="soft" size="sm" onClick={() => void load()}>
                <RefreshCw className="size-4" aria-hidden />
                Try again
              </Button>
            </div>
          )}

          {loadState === "ready" && (
            <>
              {interviews.length === 0 && (
                <p className="rounded-lg bg-info-bg px-4 py-3 text-sm text-info-text">
                  You haven&apos;t scheduled any interviews yet. Click a day or{" "}
                  <span className="font-semibold">Upcoming Interview</span> to
                  add one.
                </p>
              )}
              <CalendarGrid
                view={view}
                days={days}
                interviews={interviews}
                onSelectDay={(date) => setDialog({ mode: "create", date })}
                onSelectInterview={(interview) =>
                  setDialog({ mode: "edit", interview })
                }
                onShowWeek={showWeek}
              />
            </>
          )}
        </div>

        <aside
          className="w-full space-y-6 lg:w-80 lg:shrink-0"
          aria-label="Upcoming session"
        >
          {loadState === "ready" && (
            <>
              <NextSessionCard
                interview={upcoming}
                now={now}
                onAdd={() => setDialog({ mode: "create", date: now })}
                onEdit={(interview) => setDialog({ mode: "edit", interview })}
              />
              {upcoming && (
                <PrepChecklist
                  interview={upcoming}
                  saving={checklistSaving}
                  onChange={handleChecklistChange}
                />
              )}
            </>
          )}
          {loadState === "loading" && (
            <div
              className="h-72 animate-pulse rounded-2xl bg-app"
              aria-hidden
            />
          )}
        </aside>
      </div>

      {dialog && (
        <InterviewFormDialog
          key={dialog.mode === "edit" ? dialog.interview.id : "new"}
          interview={dialog.mode === "edit" ? dialog.interview : null}
          initialDate={dialog.mode === "create" ? dialog.date : now}
          onSubmit={handleSubmit}
          onDelete={dialog.mode === "edit" ? handleDelete : undefined}
          onClose={() => setDialog(null)}
        />
      )}
    </PageContainer>
  );
}

function CalendarSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading your interviews"
      className="overflow-hidden rounded-xl border border-line-subtle bg-card"
    >
      <div className="h-11 border-b border-line-subtle bg-app/60" />
      <div className="grid grid-cols-7">
        {Array.from({ length: 35 }, (_, i) => (
          <div
            key={i}
            className="h-20 border-b border-r border-line-subtle p-2 sm:h-28"
          >
            <div className="h-3 w-5 animate-pulse rounded bg-app" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading your interviews…</span>
    </div>
  );
}
