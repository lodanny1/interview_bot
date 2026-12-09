// Server-side calls to the backend for Interview Readiness Summary (Issue #34).
//   GET /interviews/:id/readiness   readiness for the interview this practice is linked to
//   PUT /interviews/:id/target-job  link a finished practice to a target job (or unlink it)
//   GET /me/readiness               readiness for each target job with a date or practice
// With USE_MOCK_DATA=true (local development only), readiness-mock.ts is used.
import "server-only";

import { isInterviewMockMode } from "@/lib/interview/interview-api";

import {
  attachMockSession,
  getMockReadinessOverview,
  getMockSessionReadiness,
} from "./readiness-mock";
import {
  parseReadinessOverviewResponse,
  parseSessionReadinessResponse,
  type JobReadiness,
  type SessionReadiness,
} from "./readiness-state";

type Failure = "unauthenticated" | "unavailable";

export type SessionReadinessResult =
  | { ok: true; readiness: SessionReadiness }
  | { ok: false; reason: Failure | "not-found" };

export type ReadinessOverviewResult =
  | { ok: true; readiness: JobReadiness[] }
  | { ok: false; reason: Failure };

export type AttachResult =
  | { ok: true; targetJobId: string | null }
  | {
      ok: false;
      reason: Failure | "not-found" | "target-job-not-found" | "not-completed" | "invalid";
    };

function backendUrl(): string | null {
  return process.env.BACKEND_URL?.replace(/\/$/, "") || null;
}

async function call(
  idToken: string,
  path: string,
  init: { method: "GET" | "PUT"; body?: unknown } = { method: "GET" }
): Promise<Response | null> {
  const base = backendUrl();

  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return null;
  }

  try {
    return await fetch(`${base}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${idToken}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
  } catch (error) {
    console.error(`Readiness ${init.method} ${path.split("/")[1]} failed:`, error);
    return null;
  }
}

function isAuthFailure(response: Response) {
  return response.status === 401 || response.status === 403;
}

export async function loadSessionReadiness(
  idToken: string,
  sessionId: string
): Promise<SessionReadinessResult> {
  if (isInterviewMockMode()) {
    const readiness = getMockSessionReadiness(sessionId);
    return readiness ? { ok: true, readiness } : { ok: false, reason: "not-found" };
  }

  const response = await call(idToken, `/interviews/${encodeURIComponent(sessionId)}/readiness`);
  if (!response) return { ok: false, reason: "unavailable" };
  if (isAuthFailure(response)) return { ok: false, reason: "unauthenticated" };
  if (response.status === 404) return { ok: false, reason: "not-found" };

  if (!response.ok) {
    console.error(`Loading interview readiness failed with status ${response.status}`);
    return { ok: false, reason: "unavailable" };
  }

  const readiness = parseSessionReadinessResponse(await response.json().catch(() => null));

  if (!readiness) {
    console.error("Loading interview readiness returned an unexpected response body.");
    return { ok: false, reason: "unavailable" };
  }

  return { ok: true, readiness };
}

export async function attachSessionToTargetJob(
  idToken: string,
  sessionId: string,
  targetJobId: string | null
): Promise<AttachResult> {
  if (isInterviewMockMode()) {
    const result = attachMockSession(sessionId, targetJobId);
    return result === "ok" ? { ok: true, targetJobId } : { ok: false, reason: result };
  }

  const response = await call(
    idToken,
    `/interviews/${encodeURIComponent(sessionId)}/target-job`,
    { method: "PUT", body: { targetJobId } }
  );

  if (!response) return { ok: false, reason: "unavailable" };
  if (isAuthFailure(response)) return { ok: false, reason: "unauthenticated" };
  if (response.status === 400) return { ok: false, reason: "invalid" };
  if (response.status === 409) return { ok: false, reason: "not-completed" };

  if (response.status === 404) {
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    return {
      ok: false,
      reason: body?.code === "target_job_not_found" ? "target-job-not-found" : "not-found",
    };
  }

  if (!response.ok) {
    console.error(`Linking interview practice failed with status ${response.status}`);
    return { ok: false, reason: "unavailable" };
  }

  const body = (await response.json().catch(() => null)) as {
    session?: { targetJobId?: unknown };
  } | null;
  const saved = body?.session?.targetJobId;

  return { ok: true, targetJobId: typeof saved === "string" ? saved : null };
}

export async function loadReadinessOverview(idToken: string): Promise<ReadinessOverviewResult> {
  if (isInterviewMockMode()) {
    return { ok: true, readiness: getMockReadinessOverview() };
  }

  const response = await call(idToken, "/me/readiness");
  if (!response) return { ok: false, reason: "unavailable" };
  if (isAuthFailure(response)) return { ok: false, reason: "unauthenticated" };

  if (!response.ok) {
    console.error(`Loading readiness overview failed with status ${response.status}`);
    return { ok: false, reason: "unavailable" };
  }

  const readiness = parseReadinessOverviewResponse(await response.json().catch(() => null));

  if (!readiness) {
    console.error("Loading readiness overview returned an unexpected response body.");
    return { ok: false, reason: "unavailable" };
  }

  return { ok: true, readiness };
}
