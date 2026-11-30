import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getTranscriptionStream } from "@/lib/interview/interview-api";

const SIGNED_URL =
  "wss://transcribestreaming.us-west-2.amazonaws.com:8443/stream-transcription-websocket?X-Amz-Signature=abc";

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.stubEnv("BACKEND_URL", "http://backend.test");
  vi.stubEnv("USE_MOCK_DATA", "false");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getTranscriptionStream", () => {
  it("asks the backend to sign a stream for the interview", async () => {
    const fetchMock = respond(200, { url: SIGNED_URL, expiresAt: "2026-11-30T12:05:00.000Z" });

    await expect(getTranscriptionStream("id-token", "session/1")).resolves.toEqual({
      ok: true,
      stream: { url: SIGNED_URL, expiresAt: "2026-11-30T12:05:00.000Z" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://backend.test/interviews/session%2F1/transcription",
      {
        method: "POST",
        headers: { Authorization: "Bearer id-token" },
        cache: "no-store",
      },
    );
  });

  it.each([
    [401, "unauthenticated"],
    [403, "unauthenticated"],
    [404, "not-found"],
    [409, "inactive"],
    [503, "unavailable"],
  ])("maps backend status %i to %s", async (status, reason) => {
    respond(status, { error: "x" });

    await expect(getTranscriptionStream("id-token", "s1")).resolves.toEqual({ ok: false, reason });
  });

  it("rejects a response without a WebSocket URL", async () => {
    respond(200, { url: "https://example.com" });

    await expect(getTranscriptionStream("id-token", "s1")).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("returns the mock stream in mock mode without calling the backend", async () => {
    vi.stubEnv("USE_MOCK_DATA", "true");
    const fetchMock = respond(200, {});

    await expect(getTranscriptionStream("mock-token", "s1")).resolves.toEqual({
      ok: true,
      stream: { mock: true },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
