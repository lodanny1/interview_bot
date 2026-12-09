// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import UpcomingInterviewCards, { matchReadiness, type ReadinessItem, type ScheduledInterview } from "./UpcomingInterviewCards";

afterEach(cleanup);

const jobs: (ScheduledInterview & { scheduledAt: string })[] = [
  { id: "event-a", targetJobId: "job-a", jobTitle: "Software Engineer", company: "Acme", scheduledAt: "2099-01-10T18:00:00Z", durationMinutes: 45, interviewType: "technical", difficulty: null },
  { id: "event-b", targetJobId: "job-b", jobTitle: "Cloud Engineer", company: "Other", scheduledAt: "2099-01-12T18:00:00Z", durationMinutes: 30, interviewType: "behavioral", difficulty: null },
];
const items: ReadinessItem[] = jobs.map((job, index) => ({
  targetJob: { id: job.targetJobId!, jobTitle: job.jobTitle, company: job.company, interviewDate: job.scheduledAt.slice(0,10) },
  summary: { status: "ready", readinessScore: index ? 83 : 65 },
}));

describe("UpcomingInterviewCards", () => {
  it("updates both cards, dynamic counter and exact progress link", () => {
    render(<UpcomingInterviewCards upcomingList={jobs} readinessItems={items} fallbackReadiness={null} />);
    expect(screen.getByText("1/2")).toBeTruthy();
    expect(screen.getByText("65%")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View Details" }).getAttribute("href")).toBe("/progress?target=job-a");
    fireEvent.click(screen.getByRole("button", { name: "Next interview" }));
    expect(screen.getByText("2/2")).toBeTruthy();
    expect(screen.getByText("83%")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View Details" }).getAttribute("href")).toBe("/progress?target=job-b");
    expect((screen.getByRole("button", { name: "Next interview" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Previous interview" }));
    expect(screen.getByText("1/2")).toBeTruthy();
  });
  it("hides navigation for one or zero scheduled interviews", () => {
    const { rerender } = render(<UpcomingInterviewCards upcomingList={[jobs[0]]} readinessItems={items} fallbackReadiness={null} />);
    expect(screen.queryByRole("button", { name: "Next interview" })).toBeNull();
    rerender(<UpcomingInterviewCards upcomingList={[]} readinessItems={items} fallbackReadiness={null} />);
    expect(screen.getByText("Nothing scheduled")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next interview" })).toBeNull();
  });
  it("matches exact linked IDs and only unambiguous legacy responses", () => {
    expect(matchReadiness(jobs[1], items)?.targetJob.id).toBe("job-b");
    expect(matchReadiness({ ...jobs[0], targetJobId: undefined }, items)?.targetJob.id).toBe("job-a");
    expect(matchReadiness({ ...jobs[0], targetJobId: undefined }, [...items, { ...items[0], targetJob: { ...items[0].targetJob, id: "duplicate" } }])).toBeNull();
    expect(matchReadiness({ ...jobs[0], targetJobId: "unknown" }, items)).toBeNull();
  });
});
