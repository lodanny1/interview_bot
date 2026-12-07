import { NextResponse } from "next/server";
import { resumeSessionToken } from "@/lib/resume/resume-session";

async function proxy(request: Request) {
  const token = await resumeSessionToken();

  if (!token) {
    return NextResponse.json(
      { error: "Not authenticated" },
      { status: 401 }
    );
  }

  const sessionId = new URL(request.url)
    .searchParams.get("id")?.trim();

  if (!sessionId) {
    return NextResponse.json(
      { error: "Interview ID required" },
      { status: 400 }
    );
  }

  const backend = process.env.BACKEND_URL;

  if (!backend) {
    return NextResponse.json(
      { error: "Interview service unavailable" },
      { status: 503 }
    );
  }

  try {
    const response = await fetch(
      `${backend}/interviews/${encodeURIComponent(sessionId)}/presentation`,
      {
        method: request.method,
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
        signal: request.signal,
      }
    );

    return NextResponse.json(
      await response.json(),
      {
        status: response.status,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Presentation service unavailable" },
      { status: 503 }
    );
  }
}

export const GET = proxy;
export const POST = proxy;
