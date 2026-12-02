// Interview Readiness Summary (Issue #34).
//   GET /api/interview/readiness?id=<sessionId>         readiness for this practice's interview
//   PUT /api/interview/readiness { sessionId, targetJobId } link (or, with null, unlink)
//                                                        a finished practice to a target job
import { NextResponse } from "next/server";

import {
  attachSessionToTargetJob,
  loadSessionReadiness,
} from "@/lib/readiness/readiness-api";
import { resumeSessionToken } from "@/lib/resume/resume-session";

const NO_STORE = { "Cache-Control": "private, no-store" };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export async function GET(request: Request) {
  const idToken = await resumeSessionToken();
  if (!idToken) return error("Not authenticated", 401);

  const sessionId = new URL(request.url).searchParams.get("id")?.trim();
  if (!sessionId) return error("Interview session id is required", 400);

  const result = await loadSessionReadiness(idToken, sessionId);

  if (result.ok) {
    return NextResponse.json({ readiness: result.readiness }, { headers: NO_STORE });
  }

  switch (result.reason) {
    case "unauthenticated":
      return error("Not authenticated", 401);
    case "not-found":
      return error("Interview session not found", 404);
    default:
      return error("We couldn't load your interview readiness right now.", 503);
  }
}

export async function PUT(request: Request) {
  const idToken = await resumeSessionToken();
  if (!idToken) return error("Not authenticated", 401);

  const body = (await request.json().catch(() => null)) as {
    sessionId?: unknown;
    targetJobId?: unknown;
  } | null;

  const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
  if (!sessionId) return error("Interview session id is required", 400);

  // targetJobId must be sent: an id to link, or null to unlink.
  const raw = body?.targetJobId;
  if (raw !== null && (typeof raw !== "string" || !raw.trim())) {
    return error("Choose a target job", 400);
  }

  const result = await attachSessionToTargetJob(
    idToken,
    sessionId,
    raw === null ? null : raw.trim()
  );

  if (result.ok) {
    return NextResponse.json(
      { session: { id: sessionId, targetJobId: result.targetJobId } },
      { headers: NO_STORE }
    );
  }

  switch (result.reason) {
    case "unauthenticated":
      return error("Not authenticated", 401);
    case "not-found":
      return error("Interview session not found", 404);
    case "target-job-not-found":
      return error("That target job no longer exists", 404);
    case "not-completed":
      return error("Finish the interview before linking it to an interview date", 409);
    case "invalid":
      return error("Choose a target job", 400);
    default:
      return error("We couldn't update this practice right now.", 503);
  }
}
