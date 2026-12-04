// Manage Interview Calendar (Issue #43).
//   PUT    /api/scheduled-interviews/:id  -> { scheduledInterview }
//   DELETE /api/scheduled-interviews/:id  -> 204
import { NextResponse } from "next/server";

import {
  calendarSessionToken,
  callScheduledInterviews,
  type BackendReply,
} from "@/lib/calendar/scheduled-interview-api";

type Context = { params: Promise<{ id: string }> };

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toResponse(reply: BackendReply) {
  if (reply.status === 204) return new NextResponse(null, { status: 204, headers: NO_STORE });
  return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
}

async function resolve(context: Context) {
  const idToken = await calendarSessionToken();
  if (!idToken) {
    return { error: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  }

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return {
      error: NextResponse.json({ error: "Scheduled interview not found" }, { status: 404 }),
    };
  }

  return { idToken, id };
}

export async function PUT(request: Request, context: Context) {
  const resolved = await resolve(context);
  if ("error" in resolved) return resolved.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  return toResponse(
    await callScheduledInterviews(resolved.idToken, "PUT", { id: resolved.id, body })
  );
}

export async function DELETE(_request: Request, context: Context) {
  const resolved = await resolve(context);
  if ("error" in resolved) return resolved.error;

  return toResponse(await callScheduledInterviews(resolved.idToken, "DELETE", { id: resolved.id }));
}
