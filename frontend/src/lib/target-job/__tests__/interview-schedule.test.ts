import { describe, expect, it } from "vitest";
import { daysUntilPacific, formatPacificDate, formatPacificTime, isPacificToday, sortTargetJobs } from "../interview-schedule";

describe("interview schedule", () => {
  it("uses Pacific dates even around UTC midnight", () => {
    const now = new Date("2026-12-09T02:00:00Z");
    expect(daysUntilPacific("2026-12-09", now)).toBe(1);
    expect(isPacificToday("2026-12-08T18:00:00Z", now)).toBe(true);
    expect(formatPacificDate("2026-12-09T02:00:00Z")).toBe("Dec 8, 2026");
  });
  it("formats daylight saving and standard time", () => {
    expect(formatPacificTime("2026-12-09T18:00:00Z")).toBe("10:00 AM PST");
    expect(formatPacificTime("2026-07-09T17:00:00Z")).toBe("10:00 AM PDT");
  });
  it("sorts upcoming, past, then unscheduled without changing the original list", () => {
    const jobs = [null, "2026-12-20", "2026-12-01", "2026-12-10", "2026-12-08"].map((interview_date, id) => ({ interview_date, id }));
    expect(sortTargetJobs(jobs, new Date("2026-12-09T18:00:00Z")).map((j) => j.id)).toEqual([3, 1, 4, 2, 0]);
    expect(jobs.map((j) => j.id)).toEqual([0, 1, 2, 3, 4]);
  });
});
