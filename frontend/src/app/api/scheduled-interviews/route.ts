// Manage Interview Calendar (Issue #43).
//   GET  /api/scheduled-interviews  -> { scheduledInterviews: [...] }
//   POST /api/scheduled-interviews  -> 201 { scheduledInterview }
import { NextResponse } from "next/server";

import {
  calendarSessionToken,
  callScheduledInterviews,
  type BackendReply,
} from "@/lib/calendar/scheduled-interview-api";

const NO_STORE = { "Cache-Control": "private, no-store" };

function toResponse(reply: BackendReply) {
  if (reply.status === 204) return new NextResponse(null, { status: 204, headers: NO_STORE });
  return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
}

function unauthenticated() {
  return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
}

export async function GET() {
  const idToken = await calendarSessionToken();
  if (!idToken) return unauthenticated();
  return toResponse(await callScheduledInterviews(idToken, "GET"));
}

export async function POST(request: Request) {
  const idToken = await calendarSessionToken();
  if (!idToken) return unauthenticated();

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  return toResponse(await callScheduledInterviews(idToken, "POST", { body }));
}
