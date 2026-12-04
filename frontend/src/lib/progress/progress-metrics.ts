import type { ProgressReport } from "../../types/progress";

export function sortByDate(reports: ProgressReport[]): ProgressReport[] {
  return [...reports].sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
}

export function fillersPerMinute(r: ProgressReport): number | null {
  if (!r.fillerWords || !r.speakingMinutes || r.speakingMinutes <= 0) return null;
  const total = r.fillerWords.reduce((sum, f) => sum + f.count, 0);
  return total / r.speakingMinutes;
}

/** Most recent earlier report of the same interview type that has the value. */
export function previousValue(
  reports: ProgressReport[],
  current: ProgressReport,
  get: (r: ProgressReport) => number | null,
): number | null {
  const earlier = sortByDate(reports).filter(
    (r) => r.type === current.type && Date.parse(r.completedAt) < Date.parse(current.completedAt),
  );
  for (let i = earlier.length - 1; i >= 0; i--) {
    const value = get(earlier[i]);
    if (value !== null) return value;
  }
  return null;
}

export function delta(now: number | null, before: number | null): number | null {
  return now === null || before === null ? null : now - before;
}
