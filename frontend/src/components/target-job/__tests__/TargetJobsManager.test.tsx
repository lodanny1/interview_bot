// @vitest-environment jsdom
// The interview date on target jobs (Issue #34).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TargetJobsManager } from "@/components/target-job/TargetJobsManager";
import { pacificDateKey } from "@/lib/target-job/interview-schedule";
import { formatInterviewDate } from "@/lib/readiness/readiness-state";
import { TARGET_JOB_VALIDATION_MESSAGES } from "@/lib/target-job/target-job-validation";

// A date within the allowed range, as the date input gives it ("YYYY-MM-DD").
function inDays(days: number) {
  const date = new Date(`${pacificDateKey(new Date())}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

afterEach(cleanup);

const DESCRIPTION =
  "We are hiring a junior software engineer to build and maintain web features. " +
  "You will work with React and Node.js, write tests, and review code with the team.";

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input;
    void init;
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const savedJob = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  job_title: "Software Engineer",
  company: "Acme",
  description: DESCRIPTION,
  interview_date: "2099-01-12",
  updated_at: "2026-12-01T00:00:00.000Z",
};

describe("TargetJobsManager interview date", () => {
  it("shows a saved job's interview date", async () => {
    stubFetch(reply(200, { targetJobs: [savedJob] }));

    render(<TargetJobsManager />);

    expect(await screen.findByText(/Interview .*Jan 12, 2099/)).toBeTruthy();
  });

  it("sends the date with a new target job", async () => {
    const date = inDays(30);
    const fetchMock = stubFetch(
      reply(200, { targetJobs: [] }),
      reply(201, { targetJob: { ...savedJob, interview_date: date } })
    );

    render(<TargetJobsManager />);

    await userEvent.click(await screen.findByRole("button", { name: "+ Add Target Job" }));
    await userEvent.type(screen.getByLabelText("Job title"), "Software Engineer");
    fireEvent.change(screen.getByLabelText("Job description"), { target: { value: DESCRIPTION } });
    fireEvent.change(screen.getByLabelText(/Interview date/), { target: { value: date } });
    await userEvent.click(screen.getByRole("button", { name: "Save Target Job" }));

    expect(await screen.findByText(`Interview ${formatInterviewDate(date)}`, { exact: false })).toBeTruthy();
    expect(screen.getByText("· In 30 days")).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/target-jobs");
    expect(JSON.parse(String(init?.body))).toMatchObject({ interviewDate: date });
  });

  it("keeps the date when editing, and lets it be cleared", async () => {
    const fetchMock = stubFetch(
      reply(200, { targetJobs: [savedJob] }),
      reply(200, { targetJob: { ...savedJob, interview_date: null } })
    );

    render(<TargetJobsManager />);

    await userEvent.click(await screen.findByRole("button", { name: /Edit/ }));
    const dateInput = screen.getByLabelText(/Interview date/) as HTMLInputElement;
    expect(dateInput.value).toBe("2099-01-12");

    fireEvent.change(dateInput, { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ interviewDate: "" });
    expect(screen.queryByText(/Interview .*Jan 12, 2099/)).toBeNull();
  });

  it("doesn't send a date that isn't in the allowed range", async () => {
    const fetchMock = stubFetch(reply(200, { targetJobs: [] }));

    render(<TargetJobsManager />);

    await userEvent.click(await screen.findByRole("button", { name: "+ Add Target Job" }));
    await userEvent.type(screen.getByLabelText("Job title"), "Software Engineer");
    fireEvent.change(screen.getByLabelText("Job description"), { target: { value: DESCRIPTION } });
    fireEvent.change(screen.getByLabelText(/Interview date/), { target: { value: "1999-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Save Target Job" }));

    expect(
      await screen.findByText(TARGET_JOB_VALIDATION_MESSAGES.interviewDateOutOfRange)
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
