// Date helpers for the interview calendar (Issue #43). Everything is in the
// browser's local time zone.

import type { ScheduledInterview } from "./scheduled-interview";

export interface CalendarDay {
  date: Date;
  key: string; // YYYY-MM-DD
  inMonth: boolean;
  isToday: boolean;
}

export const WEEKDAY_LABELS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function timeKey(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function startOfWeek(date: Date): Date {
  return addDays(startOfDay(date), -date.getDay());
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

// Full weeks (Sunday first) covering the month, with the neighbouring months'
// days filled in: 4 to 6 rows.
export function monthGrid(year: number, month: number, today: Date = new Date()): CalendarDay[] {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const start = startOfWeek(first);
  const end = addDays(last, 6 - last.getDay());
  const todayKey = dateKey(today);
  const days: CalendarDay[] = [];

  for (let d = start; d <= end; d = addDays(d, 1)) {
    days.push({
      date: d,
      key: dateKey(d),
      inMonth: d.getMonth() === month,
      isToday: dateKey(d) === todayKey,
    });
  }

  return days;
}

export function weekGrid(anchor: Date, today: Date = new Date()): CalendarDay[] {
  const start = startOfWeek(anchor);
  const todayKey = dateKey(today);
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i);
    return { date: d, key: dateKey(d), inMonth: true, isToday: dateKey(d) === todayKey };
  });
}

export function groupByDay(
  interviews: ScheduledInterview[]
): Map<string, ScheduledInterview[]> {
  const map = new Map<string, ScheduledInterview[]>();
  for (const interview of interviews) {
    const key = dateKey(new Date(interview.scheduledAt));
    const list = map.get(key);
    if (list) list.push(interview);
    else map.set(key, [interview]);
  }
  return map;
}

export function endsAt(interview: ScheduledInterview): Date {
  return new Date(Date.parse(interview.scheduledAt) + interview.durationMinutes * 60_000);
}

// The next interview that hasn't finished yet.
export function nextInterview(
  interviews: ScheduledInterview[],
  now: Date = new Date()
): ScheduledInterview | null {
  return (
    [...interviews]
      .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
      .find((interview) => endsAt(interview) > now) ?? null
  );
}

// "NOW", "TODAY", "TOMORROW" or "IN 3 DAYS", counted in calendar days.
export function countdownLabel(interview: ScheduledInterview, now: Date = new Date()): string {
  const start = new Date(interview.scheduledAt);
  if (start <= now) return "NOW";
  const days = Math.round(
    (startOfDay(start).getTime() - startOfDay(now).getTime()) / 86_400_000
  );
  if (days <= 0) return "TODAY";
  if (days === 1) return "TOMORROW";
  return `IN ${days} DAYS`;
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function formatMonthTitle(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function formatWeekTitle(anchor: Date): string {
  const start = startOfWeek(anchor);
  const end = addDays(start, 6);
  const month = (d: Date) => d.toLocaleDateString("en-US", { month: "short" });
  const startText = `${month(start)} ${start.getDate()}`;
  const endText =
    start.getMonth() === end.getMonth() ? `${end.getDate()}` : `${month(end)} ${end.getDate()}`;
  return `${startText} – ${endText}, ${end.getFullYear()}`;
}

// "Oct 12, 2:00 PM (45 mins)"
export function formatSessionTime(interview: ScheduledInterview): string {
  const start = new Date(interview.scheduledAt);
  const day = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${day}, ${formatTime(start)} (${interview.durationMinutes} mins)`;
}
