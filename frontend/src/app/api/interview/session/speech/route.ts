import { NextResponse } from "next/server";
import { resumeSessionToken } from "@/lib/resume/resume-session";

export async function POST(request: Request) {
  const idToken = await resumeSessionToken();

  if (!idToken) {
    return NextResponse.json(
      { error: "Not authenticated" },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => null);

  const sessionId = body?.sessionId;
  const text = body?.text;

  if (
    typeof sessionId !== "string" ||
    !sessionId.trim() ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 3000
  ) {
    return NextResponse.json(
      { error: "Invalid speech request" },
      { status: 400 }
    );
  }

  const backendUrl = process.env.BACKEND_URL;

  if (!backendUrl) {
    return NextResponse.json(
      { error: "Interview service unavailable" },
      { status: 503 }
    );
  }

  try {
    const response = await fetch(
      `${backendUrl}/interviews/${encodeURIComponent(sessionId)}/speech`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
        cache: "no-store",
        signal: request.signal,
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        { error: "Unable to generate speech" },
        { status: response.status }
      );
    }

    return new Response(await response.arrayBuffer(), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Speech service unavailable" },
      { status: 503 }
    );
  }
}
