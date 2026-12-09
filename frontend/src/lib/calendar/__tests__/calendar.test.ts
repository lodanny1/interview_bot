import { describe, expect, it } from "vitest";

import {
  countdownLabel,
  dateKey,
  formatWeekTitle,
  groupByDay,
  monthGrid,
  nextInterview,
  weekGrid,
} from "@/lib/calendar/calendar-dates";
import {
  parseScheduledInterview,
  parseScheduledInterviewList,
  toInput,
  toScheduledAt,
  validateInterviewForm,
  type InterviewFormValues,
  type ScheduledInterview,
} from "@/lib/calendar/scheduled-interview";

function interview(overrides: Partial<ScheduledInterview> = {}): ScheduledInterview {
  return {
    id: "a",
    jobTitle: "Engineer",
    company: null,
    interviewType: "technical",
    difficulty: null,
    scheduledAt: new Date(2026, 11, 10, 14, 0).toISOString(),
    durationMinutes: 45,
    notes: null,
    checklist: [],
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe("monthGrid", () => {
  it("covers whole weeks starting on Sunday and marks other months and today", () => {
    // October 2023 starts on a Sunday and ends on a Tuesday.
    const days = monthGrid(2023, 9, new Date(2023, 9, 11));
    expect(days).toHaveLength(35);
    expect(days[0].key).toBe("2023-10-01");
    expect(days.at(-1)?.key).toBe("2023-11-04");
    expect(days.filter((d) => d.inMonth)).toHaveLength(31);
    expect(days.find((d) => d.isToday)?.key).toBe("2023-10-11");
  });

  it("fills in the previous month's days at the start", () => {
    const days = monthGrid(2026, 11, new Date(2026, 11, 3)); // December 2026 starts Tuesday
    expect(days[0].key).toBe("2026-11-29");
    expect(days[0].inMonth).toBe(false);
    expect(days.length % 7).toBe(0);
  });
});

describe("weekGrid", () => {
  it("returns Sunday through Saturday of the anchor's week", () => {
    const days = weekGrid(new Date(2026, 11, 3), new Date(2026, 11, 3));
    expect(days.map((d) => d.key)).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(days[4].isToday).toBe(true);
    expect(formatWeekTitle(new Date(2026, 11, 3))).toBe("Nov 29 – Dec 5, 2026");
  });
});

describe("nextInterview and countdownLabel", () => {
  const now = new Date(2026, 11, 7, 9, 0);
  const past = interview({ id: "past", scheduledAt: new Date(2026, 11, 1, 9).toISOString() });
  const soon = interview({ id: "soon", scheduledAt: new Date(2026, 11, 10, 14).toISOString() });
  const later = interview({ id: "later", scheduledAt: new Date(2026, 11, 20, 9).toISOString() });

  it("picks the earliest interview that hasn't finished", () => {
    expect(nextInterview([later, past, soon], now)?.id).toBe("soon");
    expect(nextInterview([past], now)).toBeNull();
  });

  it("keeps an interview that's in progress as the next session", () => {
    const running = interview({ scheduledAt: new Date(2026, 11, 7, 8, 30).toISOString() });
    expect(nextInterview([running, soon], now)).toBe(running);
    expect(countdownLabel(running, now)).toBe("NOW");
  });

  it("counts calendar days", () => {
    expect(countdownLabel(soon, now)).toBe("IN 3 DAYS");
    expect(countdownLabel(interview({ scheduledAt: new Date(2026, 11, 8, 8).toISOString() }), now)).toBe("TOMORROW");
    expect(countdownLabel(interview({ scheduledAt: new Date(2026, 11, 7, 18).toISOString() }), now)).toBe("TODAY");
  });
});

describe("groupByDay", () => {
  it("groups by local date", () => {
    const a = interview({ id: "a", scheduledAt: new Date(2026, 11, 10, 9).toISOString() });
    const b = interview({ id: "b", scheduledAt: new Date(2026, 11, 10, 15).toISOString() });
    const c = interview({ id: "c", scheduledAt: new Date(2026, 11, 11, 9).toISOString() });
    const map = groupByDay([a, b, c]);
    expect(map.get("2026-12-10")?.map((i) => i.id)).toEqual(["a", "b"]);
    expect(map.get(dateKey(new Date(2026, 11, 11)))?.map((i) => i.id)).toEqual(["c"]);
  });
});

describe("validateInterviewForm", () => {
  const values: InterviewFormValues = {
    jobTitle: " Engineer ",
    company: "",
    interviewType: "behavioral",
    difficulty: "",
    date: "2026-12-10",
    time: "14:00",
    durationMinutes: 45,
    notes: "",
  };

  it("builds the API input from local date and time", () => {
    const { input, fieldErrors } = validateInterviewForm(values);
    expect(fieldErrors).toEqual({});
    expect(input?.jobTitle).toBe("Engineer");
    expect(input?.scheduledAt).toBe(new Date(2026, 11, 10, 14, 0).toISOString());
  });

  it("reports missing and too-long fields", () => {
    const { input, fieldErrors } = validateInterviewForm({
      ...values,
      jobTitle: "  ",
      company: "x".repeat(101),
      date: "",
      durationMinutes: 1,
      notes: "x".repeat(10001),
    });
    expect(input).toBeNull();
    expect(Object.keys(fieldErrors).sort()).toEqual([
      "company",
      "durationMinutes",
      "jobTitle",
      "notes",
      "scheduledAt",
    ]);
  });

  it("rejects malformed times", () => {
    expect(toScheduledAt("2026-12-10", "2pm")).toBeNull();
  });
});

describe("parsing", () => {
  it("keeps valid interviews, drops broken ones and sorts by time", () => {
    const list = parseScheduledInterviewList({
      scheduledInterviews: [
        { ...interview({ id: "late" }), scheduledAt: "2026-12-20T10:00:00.000Z" },
        { id: "broken" },
        { ...interview({ id: "early" }), scheduledAt: "2026-12-01T10:00:00.000Z", interviewType: "weird" },
      ],
    });
    expect(list?.map((i) => i.id)).toEqual(["early", "late"]);
    expect(list?.[0].interviewType).toBe("other");
    expect(parseScheduledInterviewList({})).toBeNull();
  });

  it("drops malformed checklist items", () => {
    const parsed = parseScheduledInterview({
      ...interview(),
      checklist: [{ id: "1", label: "Ok", done: true }, { label: "no id" }, null],
    });
    expect(parsed?.checklist).toEqual([{ id: "1", label: "Ok", done: true }]);
  });

  it("toInput keeps every field when changing one", () => {
    const item = interview({ company: "Acme", checklist: [{ id: "1", label: "x", done: false }] });
    const input = toInput(item, { checklist: [] });
    expect(input).toMatchObject({ jobTitle: "Engineer", company: "Acme", difficulty: "", checklist: [] });
  });
});
