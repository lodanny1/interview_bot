// Calendar synchronization in PostgreSQL uses Pacific time (SQL 014/015).
// Explicit formatting keeps server-rendered Dashboard dates independent of the server timezone.
export const INTERVIEW_TIME_ZONE = "America/Los_Angeles";

export function pacificDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: INTERVIEW_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function daysUntilPacific(value: string, now = new Date()): number {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : pacificDateKey(new Date(value));
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${pacificDateKey(now)}T00:00:00Z`)) / 86_400_000);
}

export function formatPacificTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: INTERVIEW_TIME_ZONE, hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}

export function formatPacificDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: INTERVIEW_TIME_ZONE, month: "short", day: "numeric", year: "numeric",
  });
}

export function isPacificToday(iso: string, now = new Date()): boolean {
  return pacificDateKey(new Date(iso)) === pacificDateKey(now);
}

// Upcoming first, then past (most recent first), then unscheduled.
// Preserve input order when dates tie. Do not mutate the API response.
export function sortTargetJobs<T extends { interview_date?: string | null }>(jobs: readonly T[], now = new Date()): T[] {
  const rank = (job: T): [number, number] => {
    if (!job.interview_date || !/^\d{4}-\d{2}-\d{2}$/.test(job.interview_date)) return [2, 0];
    const days = daysUntilPacific(job.interview_date, now);
    if (!Number.isFinite(days)) return [2, 0];
    return days >= 0 ? [0, days] : [1, -days];
  };
  return [...jobs].sort((a, b) => {
    const [groupA, dayA] = rank(a);
    const [groupB, dayB] = rank(b);
    return groupA - groupB || dayA - dayB;
  });
}
