// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { InterviewCalendar } from "@/components/calendar/InterviewCalendar";
import { CALENDAR_MESSAGES } from "@/lib/calendar/calendar-client";

afterEach(cleanup);

// Thursday, Dec 3 2026, 8 PM local time.
const NOW = new Date(2026, 11, 3, 20, 0);

function interview(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-2222-3333-4444-555555555555",
    jobTitle: "Senior Frontend Engineer",
    company: "Acme",
    interviewType: "behavioral",
    difficulty: "medium",
    scheduledAt: new Date(2026, 11, 6, 14, 0).toISOString(),
    durationMinutes: 45,
    notes: null,
    checklist: [
      { id: "c1", label: "Review STAR method examples", done: true },
      { id: "c2", label: "Test microphone and camera", done: false },
    ],
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function reply(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(...handlers: Array<Response | Error | Handler>) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = handlers.shift();
    if (!next) throw new Error(`unexpected fetch ${url}`);
    if (next instanceof Error) throw next;
    return typeof next === "function" ? next(url, init) : next;
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

describe("InterviewCalendar", () => {
  it("shows a loading state, then saved interviews, the next session and its checklist", async () => {
    stubFetch(reply(200, { scheduledInterviews: [interview()] }));
    render(<InterviewCalendar now={NOW} />);

    expect(screen.getByRole("status", { name: "Loading your interviews" })).toBeTruthy();

    expect(await screen.findByRole("heading", { name: "December 2026" })).toBeTruthy();
    const chip = screen.getByRole("button", { name: /Senior Frontend Engineer, 2:00 PM - Behavioral/ });
    expect(chip.closest("[data-day]")?.getAttribute("data-day")).toBe("2026-12-06");

    expect(screen.getByText("IN 3 DAYS")).toBeTruthy();
    expect(screen.getByText("Dec 6, 2:00 PM (45 mins)")).toBeTruthy();
    expect(screen.getByText("Difficulty: Medium")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Review Preparation Material/ }).getAttribute("href")).toBe(
      "/interview/setup"
    );
    expect(screen.getByText("1 of 2 done")).toBeTruthy();
  });

  it("shows the empty state when nothing is scheduled", async () => {
    stubFetch(reply(200, { scheduledInterviews: [] }));
    render(<InterviewCalendar now={NOW} />);

    expect(await screen.findByText(/haven't scheduled any interviews yet/)).toBeTruthy();
    expect(screen.getByText(/No upcoming interviews yet/)).toBeTruthy();
  });

  it("shows an error with a retry when loading fails", async () => {
    stubFetch(new Error("offline"), reply(200, { scheduledInterviews: [interview()] }));
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    expect(await screen.findByText(CALENDAR_MESSAGES.loadFailed)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("IN 3 DAYS")).toBeTruthy();
  });

  it("adds an interview from a day cell and shows it on the calendar", async () => {
    const calls = stubFetch(reply(200, { scheduledInterviews: [] }), (_url, init) =>
      reply(201, {
        scheduledInterview: interview({
          id: "22222222-2222-3333-4444-555555555555",
          ...JSON.parse(String(init?.body)),
          checklist: [],
        }),
      })
    );
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await user.click(await screen.findByRole("button", { name: /Add interview on Thursday, December 10/ }));
    const dialog = screen.getByRole("dialog", { name: "Add upcoming interview" });

    await user.type(within(dialog).getByLabelText(/Job title/), "Data Engineer");
    await user.selectOptions(within(dialog).getByLabelText("Type"), "technical");
    await user.click(within(dialog).getByRole("button", { name: "Add interview" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls[1]).toMatchObject({ url: "/api/scheduled-interviews", method: "POST" });
    expect(calls[1].body).toMatchObject({
      jobTitle: "Data Engineer",
      interviewType: "technical",
      scheduledAt: new Date(2026, 11, 10, 10, 0).toISOString(),
    });
    expect(screen.getByRole("button", { name: /Data Engineer, 10:00 AM - Technical/ })).toBeTruthy();
  });

  it("shows validation errors without saving", async () => {
    const calls = stubFetch(reply(200, { scheduledInterviews: [] }));
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await user.click(await screen.findByRole("button", { name: /Upcoming Interview/ }));
    await user.click(screen.getByRole("button", { name: "Add interview" }));

    expect(screen.getByText("Job title is required.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Please fix the highlighted fields.");
    expect(calls).toHaveLength(1);
  });

  it("keeps the dialog open and shows server field errors", async () => {
    stubFetch(
      reply(200, { scheduledInterviews: [] }),
      reply(400, { code: "invalid", fieldErrors: { company: "Company is too long." } })
    );
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await user.click(await screen.findByRole("button", { name: /Upcoming Interview/ }));
    await user.type(screen.getByLabelText(/Job title/), "Engineer");
    await user.click(screen.getByRole("button", { name: "Add interview" }));

    expect(await screen.findByText("Company is too long.")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("edits and deletes an interview after confirming", async () => {
    const calls = stubFetch(
      reply(200, { scheduledInterviews: [interview()] }),
      (_url, init) => reply(200, { scheduledInterview: interview(JSON.parse(String(init?.body))) }),
      reply(204)
    );
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await user.click(await screen.findByRole("button", { name: /Senior Frontend Engineer, 2:00 PM/ }));
    const title = screen.getByLabelText(/Job title/);
    await user.clear(title);
    await user.type(title, "Staff Engineer");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls[1].method).toBe("PUT");
    expect(calls[1].body).toMatchObject({ jobTitle: "Staff Engineer", checklist: interview().checklist });
    expect(screen.getByRole("heading", { name: "Checklist: Staff Engineer" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Staff Engineer, 2:00 PM/ }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(calls).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(screen.getByText(/No upcoming interviews yet/)).toBeTruthy();
  });

  it("saves checklist progress and undoes it if saving fails", async () => {
    const calls = stubFetch(
      reply(200, { scheduledInterviews: [interview()] }),
      (_url, init) => reply(200, { scheduledInterview: interview(JSON.parse(String(init?.body))) }),
      reply(500, { error: "db down" })
    );
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    const mic = await screen.findByRole("checkbox", { name: "Test microphone and camera" });
    await user.click(mic);
    await waitFor(() => expect(screen.getByText("2 of 2 done")).toBeTruthy());
    expect(calls[1].body).toMatchObject({
      checklist: [
        { id: "c1", done: true },
        { id: "c2", done: true },
      ],
    });

    await user.click(screen.getByRole("checkbox", { name: "Review STAR method examples" }));
    expect(await screen.findByText(CALENDAR_MESSAGES.checklistFailed)).toBeTruthy();
    expect(screen.getByText("2 of 2 done")).toBeTruthy();
  });

  it("adds a checklist item", async () => {
    const calls = stubFetch(
      reply(200, { scheduledInterviews: [interview()] }),
      (_url, init) => reply(200, { scheduledInterview: interview(JSON.parse(String(init?.body))) })
    );
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await user.type(await screen.findByLabelText("New checklist item"), "Print resume{Enter}");
    await waitFor(() => expect(screen.getByText("1 of 3 done")).toBeTruthy());
    expect((calls[1].body as { checklist: Array<{ label: string }> }).checklist.at(-1)?.label).toBe(
      "Print resume"
    );
  });

  it("switches between month and week and keeps interviews while browsing", async () => {
    stubFetch(reply(200, { scheduledInterviews: [interview()] }));
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await screen.findByRole("heading", { name: "December 2026" });
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { name: "January 2027" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Previous month" }));

    await user.click(screen.getByRole("button", { name: "Week" }));
    expect(screen.getByRole("heading", { name: "Nov 29 – Dec 5, 2026" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByRole("heading", { name: "Dec 6 – 12, 2026" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Senior Frontend Engineer, 2:00 PM/ })).toBeTruthy();
  });

  it("refreshes when the interview was deleted somewhere else", async () => {
    stubFetch(
      reply(200, { scheduledInterviews: [interview()] }),
      reply(404, { error: "Scheduled interview not found" }),
      reply(200, { scheduledInterviews: [] })
    );
    const user = userEvent.setup();
    render(<InterviewCalendar now={NOW} />);

    await user.click(await screen.findByRole("button", { name: /Senior Frontend Engineer, 2:00 PM/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText(CALENDAR_MESSAGES.notFound)).toBeTruthy();
    expect(await screen.findByText(/haven't scheduled any interviews yet/)).toBeTruthy();
  });
});
