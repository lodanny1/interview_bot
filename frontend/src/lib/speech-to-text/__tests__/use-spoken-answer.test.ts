import { afterEach, describe, expect, it, vi } from "vitest";

import { TicketError } from "../spoken-answer-controller";
import { requestStreamTicket } from "../use-spoken-answer";

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestStreamTicket", () => {
  it("asks the API for this interview's stream", async () => {
    respond(200, { url: "wss://transcribestreaming.us-west-2.amazonaws.com:8443/x" });

    await expect(requestStreamTicket("session 1")).resolves.toEqual({
      url: "wss://transcribestreaming.us-west-2.amazonaws.com:8443/x",
    });
    expect(fetch).toHaveBeenCalledWith(
      "/api/interview/session/transcription?sessionId=session+1",
      { method: "POST", cache: "no-store" },
    );
  });

  it("returns the mock in mock mode", async () => {
    respond(200, { mock: true });

    await expect(requestStreamTicket("s1")).resolves.toEqual({ mock: true });
  });

  it("reports an interview that isn't taking answers", async () => {
    respond(409, { error: "Interview session is not active" });

    await expect(requestStreamTicket("s1")).rejects.toMatchObject({ reason: "inactive" });
  });

  it.each([
    [503, { error: "Speech-to-text is unavailable right now" }],
    [200, { url: "https://not-a-websocket.example" }],
    [200, null],
  ])("reports %s %j as unavailable", async (status, body) => {
    respond(status, body);

    const result = requestStreamTicket("s1");
    await expect(result).rejects.toBeInstanceOf(TicketError);
    await expect(result).rejects.toMatchObject({ reason: "unavailable" });
  });

  it("reports a network failure as unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );

    await expect(requestStreamTicket("s1")).rejects.toMatchObject({ reason: "unavailable" });
  });
});
