// Speech-to-text for spoken answers (Issue #25 follow-up).
// POST /api/interview/session/transcription?sessionId=<id>
// Returns a signed Amazon Transcribe streaming URL from the backend (or
// { mock: true } in mock mode). The browser then streams audio to AWS itself.

import { NextResponse } from "next/server";

import { getTranscriptionStream } from "@/lib/interview/interview-api";
import { resumeSessionToken } from "@/lib/resume/resume-session";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const idToken = await resumeSessionToken();

  if (!idToken) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const sessionId = new URL(request.url).searchParams.get("sessionId")?.trim();

  if (!sessionId) {
    return NextResponse.json(
      { error: "Interview session id is required" },
      { status: 400 },
    );
  }

  const result = await getTranscriptionStream(idToken, sessionId);

  if (result.ok) {
    return NextResponse.json(result.stream, { headers: NO_STORE });
  }

  if (result.reason === "unauthenticated") {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  if (result.reason === "not-found") {
    return NextResponse.json({ error: "Interview session not found" }, { status: 404 });
  }

  if (result.reason === "inactive") {
    return NextResponse.json({ error: "Interview session is not active" }, { status: 409 });
  }

  return NextResponse.json(
    { error: "Speech-to-text is unavailable right now" },
    { status: 503 },
  );
}
