// Performance Progress Tracking (Issue #36).
//   GET /api/progress -> the signed-in user's progress across completed interviews
//
// The user is identified only by the session cookie; responses are private and
// never cached.
import { NextResponse } from "next/server";

import { loadPerformanceProgress } from "@/lib/progress/progress-api";
import { PROGRESS_MESSAGES } from "@/lib/progress/progress-state";
import { resumeSessionToken } from "@/lib/resume/resume-session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const idToken = await resumeSessionToken();

  if (!idToken) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401, headers });
  }

  const result = await loadPerformanceProgress(idToken);

  if (result.ok) {
    return NextResponse.json({ progress: result.progress }, { headers });
  }

  if (result.reason === "unauthenticated") {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401, headers });
  }

  return NextResponse.json({ error: PROGRESS_MESSAGES.loadError }, { status: 503, headers });
}
