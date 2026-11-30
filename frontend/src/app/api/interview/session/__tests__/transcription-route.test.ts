import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/interview/session/transcription/route";
import { getTranscriptionStream } from "@/lib/interview/interview-api";
import { resumeSessionToken } from "@/lib/resume/resume-session";

vi.mock("@/lib/resume/resume-session", () => ({
  resumeSessionToken: vi.fn(),
}));

vi.mock("@/lib/interview/interview-api", () => ({
  getTranscriptionStream: vi.fn(),
}));

const STREAM = {
  url: "wss://transcribestreaming.us-west-2.amazonaws.com:8443/stream-transcription-websocket?X-Amz-Signature=abc",
  expiresAt: "2026-11-30T12:05:00.000Z",
};

function post(query = "?sessionId=session-1") {
  return POST(
    new Request(`http://localhost/api/interview/session/transcription${query}`, {
      method: "POST",
    }),
  );
}

describe("POST /api/interview/session/transcription", () => {
  beforeEach(() => {
    vi.mocked(resumeSessionToken).mockResolvedValue("id-token");
    vi.mocked(getTranscriptionStream).mockReset();
  });

  it("returns the signed stream for the interview, uncached", async () => {
    vi.mocked(getTranscriptionStream).mockResolvedValue({ ok: true, stream: STREAM });

    const response = await post();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(STREAM);
    expect(getTranscriptionStream).toHaveBeenCalledWith("id-token", "session-1");
  });

  it("requires sign-in and a session id", async () => {
    vi.mocked(resumeSessionToken).mockResolvedValue(null);
    expect((await post()).status).toBe(401);

    vi.mocked(resumeSessionToken).mockResolvedValue("id-token");
    expect((await post("")).status).toBe(400);
    expect(getTranscriptionStream).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthenticated", 401],
    ["not-found", 404],
    ["inactive", 409],
    ["unavailable", 503],
  ] as const)("maps %s to %i", async (reason, status) => {
    vi.mocked(getTranscriptionStream).mockResolvedValue({ ok: false, reason });

    expect((await post()).status).toBe(status);
  });
});
