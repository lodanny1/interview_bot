// Interview Readiness Summary (Issue #34).
//   GET /api/interview/readiness/overview  readiness for each target job that has
//                                          an interview date or linked practice
import { NextResponse } from "next/server";

import { loadReadinessOverview } from "@/lib/readiness/readiness-api";
import { resumeSessionToken } from "@/lib/resume/resume-session";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET() {
  const idToken = await resumeSessionToken();

  if (!idToken) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401, headers: NO_STORE });
  }

  const result = await loadReadinessOverview(idToken);

  if (result.ok) {
    return NextResponse.json({ readiness: result.readiness }, { headers: NO_STORE });
  }

  if (result.reason === "unauthenticated") {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401, headers: NO_STORE });
  }

  return NextResponse.json(
    { error: "We couldn't load your interview readiness right now." },
    { status: 503, headers: NO_STORE }
  );
}
