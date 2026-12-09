// Server-side calls to the backend for Manage Interview Calendar (Issue #43).
//   GET    /me/scheduled-interviews
//   POST   /me/scheduled-interviews
//   PUT    /me/scheduled-interviews/:id
//   DELETE /me/scheduled-interviews/:id
// The backend's status and JSON body are passed through to the browser.
// With USE_MOCK_DATA=true (local frontend development), an in-memory store is
// used instead of the backend.
import "server-only";

import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session-cookie-name";
import type { ChecklistItem, ScheduledInterview } from "./scheduled-interview";
import { addDays, startOfDay } from "./calendar-dates";

export interface BackendReply {
  status: number;
  body: unknown;
}

export function isMockMode(): boolean {
  return process.env.USE_MOCK_DATA === "true";
}

export async function calendarSessionToken(): Promise<string | null> {
  if (isMockMode()) return "mock-token";
  return (await cookies()).get(SESSION_COOKIE_NAME)?.value ?? null;
}

const UNAVAILABLE: BackendReply = {
  status: 503,
  body: { error: "We couldn't reach the calendar right now. Please try again." },
};

export async function callScheduledInterviews(
  idToken: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  options: { id?: string; body?: unknown } = {}
): Promise<BackendReply> {
  if (isMockMode()) return mockCall(method, options);

  const base = process.env.BACKEND_URL?.replace(/\/$/, "");
  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return UNAVAILABLE;
  }

  const path = options.id
    ? `/me/scheduled-interviews/${encodeURIComponent(options.id)}`
    : "/me/scheduled-interviews";

  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${idToken}`,
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });

    if (response.status === 204) return { status: 204, body: null };
    if (response.status >= 500) {
      console.error(`${method} ${path} failed with status ${response.status}`);
      return UNAVAILABLE;
    }

    return { status: response.status, body: await response.json().catch(() => ({})) };
  } catch (error) {
    console.error(`${method} ${path} failed:`, error);
    return UNAVAILABLE;
  }
}

// ---------------------------------------------------------------------------
// Mock mode. Kept on globalThis so every route bundle shares one store.

const MOCK_KEY = Symbol.for("interview-bot.mock-scheduled-interviews");
const store = globalThis as unknown as Record<symbol, ScheduledInterview[] | undefined>;

function checklist(labels: string[], doneCount = 0): ChecklistItem[] {
  return labels.map((label, i) => ({ id: `mock-${label}`, label, done: i < doneCount }));
}

const STARTER = [
  "Review STAR method examples",
  "Test microphone and camera",
  "Update resume details in profile",
  "Research the company",
];

function seed(): ScheduledInterview[] {
  const at = (days: number, hour: number) => {
    const d = addDays(startOfDay(new Date()), days);
    d.setHours(hour);
    return d.toISOString();
  };
  return [
    {
      id: "00000000-0000-4000-8000-000000000001",
      jobTitle: "Senior Frontend Engineer",
      company: "Acme",
      interviewType: "behavioral",
      difficulty: "medium",
      scheduledAt: at(3, 14),
      durationMinutes: 45,
      notes: null,
      checklist: checklist(STARTER, 1),
      createdAt: null,
      updatedAt: null,
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      jobTitle: "Software Engineer II",
      company: "Globex",
      interviewType: "technical",
      difficulty: "hard",
      scheduledAt: at(8, 10),
      durationMinutes: 60,
      notes: null,
      checklist: checklist(STARTER),
      createdAt: null,
      updatedAt: null,
    },
  ];
}

function mockList(): ScheduledInterview[] {
  store[MOCK_KEY] ??= seed();
  return store[MOCK_KEY];
}

function mockFromBody(body: unknown, id: string): ScheduledInterview | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const jobTitle = typeof b.jobTitle === "string" ? b.jobTitle.trim() : "";
  const scheduledAt = typeof b.scheduledAt === "string" ? b.scheduledAt : "";
  if (!jobTitle || Number.isNaN(Date.parse(scheduledAt))) return null;

  return {
    id,
    jobTitle,
    company: typeof b.company === "string" && b.company.trim() ? b.company.trim() : null,
    interviewType: (b.interviewType as ScheduledInterview["interviewType"]) || "technical",
    difficulty: (b.difficulty as ScheduledInterview["difficulty"]) || null,
    scheduledAt: new Date(scheduledAt).toISOString(),
    durationMinutes: Number(b.durationMinutes) || 45,
    notes: typeof b.notes === "string" && b.notes.trim() ? b.notes.trim() : null,
    checklist: Array.isArray(b.checklist)
      ? (b.checklist as ChecklistItem[]).map((item) => ({
          id: item.id || crypto.randomUUID(),
          label: item.label,
          done: item.done === true,
        }))
      : checklist(STARTER).map((item) => ({ ...item, id: crypto.randomUUID() })),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function mockCall(
  method: "GET" | "POST" | "PUT" | "DELETE",
  { id, body }: { id?: string; body?: unknown }
): BackendReply {
  const list = mockList();
  const invalid = {
    status: 400,
    body: {
      error: "Please fix the highlighted fields.",
      code: "invalid",
      fieldErrors: { jobTitle: "Job title is required.", scheduledAt: "Choose a date and time." },
    },
  };
  const notFound = { status: 404, body: { error: "Scheduled interview not found" } };

  if (method === "GET") return { status: 200, body: { scheduledInterviews: list } };

  if (method === "POST") {
    const created = mockFromBody(body, crypto.randomUUID());
    if (!created) return invalid;
    list.push(created);
    return { status: 201, body: { scheduledInterview: created } };
  }

  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return notFound;

  if (method === "PUT") {
    const updated = mockFromBody(body, list[index].id);
    if (!updated) return invalid;
    list[index] = updated;
    return { status: 200, body: { scheduledInterview: updated } };
  }

  list.splice(index, 1);
  return { status: 204, body: null };
}
