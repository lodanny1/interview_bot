// Mock mode only (USE_MOCK_DATA=true): interview readiness without the Express
// backend (Issue #34). Finished mock sessions start out linked to one sample
// target job, so the readiness card can be seen locally. Links are kept in
// memory on globalThis, like the other mocks.
import "server-only";

import { getMockSession } from "@/lib/interview/interview-mock";

import type {
  JobReadiness,
  ReadinessSummary,
  ReadinessTargetJob,
  SessionReadiness,
} from "./readiness-state";

const MOCK_TARGET_JOB_ID = "mock-target-job";

type Links = Map<string, string | null>;

function links(): Links {
  const g = globalThis as unknown as { __mockReadinessLinks?: Links };
  if (!g.__mockReadinessLinks) g.__mockReadinessLinks = new Map();
  return g.__mockReadinessLinks;
}

function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function mockTargetJob(): ReadinessTargetJob {
  const date = new Date();
  date.setDate(date.getDate() + 10);

  return {
    id: MOCK_TARGET_JOB_ID,
    jobTitle: "Software Engineer",
    company: "Example Co",
    interviewDate: localDate(date),
  };
}

function mockSummary(sessionId: string, title: string): ReadinessSummary {
  return {
    status: "ready",
    readinessScore: 68,
    level: "nearly_ready",
    latestScore: 74,
    confidence: "early",
    sessionsCounted: 2,
    windowSize: 5,
    practice: { finished: 2, inProgress: 0, scored: 2, awaitingFeedback: 0, notScorable: 0 },
    categories: [
      { key: "relevance", label: "Relevance", average: 78 },
      { key: "structure", label: "Structure", average: 66 },
      { key: "clarity", label: "Clarity", average: 70 },
      { key: "examples", label: "Specific examples", average: 55 },
    ],
    focus: { key: "examples", label: "Specific examples", average: 55 },
    strongest: { key: "relevance", label: "Relevance", average: 78 },
    basedOn: [
      { sessionId, title, completedAt: new Date().toISOString(), overallScore: 74 },
      {
        sessionId: "mock-earlier-practice",
        title: "Earlier practice",
        completedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        overallScore: 62,
      },
    ],
  };
}

export function getMockSessionReadiness(sessionId: string): SessionReadiness | null {
  const session = getMockSession(sessionId);
  if (!session) return null;

  const base: SessionReadiness = {
    sessionId,
    status: "not_completed",
    targetJob: null,
    summary: null,
    computedAt: null,
    sessionFeedback: null,
  };

  if (session.status === "ACTIVE" || session.status === "PAUSED") return base;

  const link = links().has(sessionId) ? links().get(sessionId) : MOCK_TARGET_JOB_ID;

  if (!link) {
    return { ...base, status: "not_attached", sessionFeedback: "ready" };
  }

  return {
    ...base,
    status: "ready",
    targetJob: mockTargetJob(),
    summary: mockSummary(sessionId, session.title),
    computedAt: new Date().toISOString(),
    sessionFeedback: "ready",
  };
}

export function attachMockSession(
  sessionId: string,
  targetJobId: string | null
): "ok" | "not-found" | "not-completed" {
  const session = getMockSession(sessionId);
  if (!session) return "not-found";
  if (session.status === "ACTIVE" || session.status === "PAUSED") return "not-completed";

  links().set(sessionId, targetJobId);
  return "ok";
}

export function getMockReadinessOverview(): JobReadiness[] {
  return [
    {
      targetJob: mockTargetJob(),
      summary: mockSummary("mock-latest-practice", "Latest practice"),
    },
  ];
}
