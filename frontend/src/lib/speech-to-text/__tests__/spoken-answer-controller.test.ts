import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioCapture, SamplesHandler } from "../microphone";
import {
  FINISH_TIMEOUT_MS,
  MAX_ANSWER_MS,
  NO_SPEECH_STOP_MS,
  SILENCE_STOP_MS,
  SpokenAnswerController,
  TicketError,
  type SpokenAnswerDeps,
} from "../spoken-answer-controller";
import type { TranscriptionHandlers } from "../transcribe-connection";
import { applyTranscriptEvent, emptyTranscript } from "../transcribe-results";

function transcript(text: string, partial = true) {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .map((content, index) => ({
      Type: "pronunciation",
      Content: content.replace(/[.,]$/, ""),
      StartTime: index * 0.4,
      EndTime: index * 0.4 + 0.3,
    }));

  return applyTranscriptEvent(emptyTranscript(), {
    Transcript: {
      Results: [
        { ResultId: "r1", IsPartial: partial, Alternatives: [{ Transcript: text, Items: words }] },
      ],
    },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<SpokenAnswerDeps> = {}) {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  const capture: AudioCapture = { stop: vi.fn() };
  const connection = { sendAudio: vi.fn(), finish: vi.fn(), close: vi.fn() };
  let samples: SamplesHandler | null = null;
  let handlers: TranscriptionHandlers | null = null;

  const deps: SpokenAnswerDeps = {
    isSupported: () => true,
    getTicket: vi.fn(async () => ({ url: "wss://example.test/stream" })),
    openMicrophone: vi.fn(async () => stream),
    startCapture: vi.fn(async (_stream: MediaStream, onSamples: SamplesHandler) => {
      samples = onSamples;
      return capture;
    }),
    connect: vi.fn((_ticket, next: TranscriptionHandlers) => {
      handlers = next;
      return connection;
    }),
    ...overrides,
  };

  const events = {
    onMicrophoneOpen: vi.fn(),
    onMicrophoneClose: vi.fn(),
    onReview: vi.fn(),
  };

  const controller = new SpokenAnswerController(deps, events);

  return {
    controller,
    deps,
    events,
    stream,
    track,
    capture,
    connection,
    snapshot: () => controller.getSnapshot(),
    hear: (text: string, partial = true) => handlers!.onTranscript(transcript(text, partial)),
    handlers: () => handlers!,
    sendSamples: (count: number, rate = 48000) => samples!(new Float32Array(count).fill(0.1), rate),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SpokenAnswerController", () => {
  it("listens once the microphone and the stream are ready", async () => {
    const t = setup();

    const starting = t.controller.start();
    expect(t.snapshot().status).toBe("starting");
    await starting;

    expect(t.snapshot()).toMatchObject({ status: "listening", take: 1, transcript: "" });
    expect(t.events.onMicrophoneOpen).toHaveBeenCalledWith(t.stream);
    expect(t.deps.connect).toHaveBeenCalledWith(
      { url: "wss://example.test/stream" },
      expect.any(Object),
    );
  });

  it("streams the microphone as 16 kHz 16-bit audio", async () => {
    const t = setup();
    await t.controller.start();

    t.sendSamples(4800, 48000); // 100 ms

    expect(t.connection.sendAudio).toHaveBeenCalledTimes(1);
    expect(t.connection.sendAudio.mock.calls[0][0]).toHaveLength(3200);
  });

  it("shows the live transcript", async () => {
    const t = setup();
    await t.controller.start();

    t.hear("I led a team");

    expect(t.snapshot()).toMatchObject({ transcript: "I led a team", partial: true });
    expect(t.snapshot().words.map((word) => word.text)).toEqual(["I", "led", "a", "team"]);
  });

  it("counts down, then stops after 4 seconds of silence once something was heard", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("I led a team.");

    vi.advanceTimersByTime(1000);
    expect(t.snapshot().countdown).toBe(3);
    vi.advanceTimersByTime(1000);
    expect(t.snapshot().countdown).toBe(2);
    vi.advanceTimersByTime(1000);
    expect(t.snapshot().countdown).toBe(1);
    vi.advanceTimersByTime(SILENCE_STOP_MS - 3000);

    expect(t.snapshot()).toMatchObject({ status: "finishing", stopReason: "silence", countdown: null });
    expect(t.capture.stop).toHaveBeenCalled();
    expect(t.events.onMicrophoneClose).toHaveBeenCalledWith(true);
    expect(t.track.stop).toHaveBeenCalled();
    expect(t.connection.finish).toHaveBeenCalled();
  });

  it("restarts the silence countdown when new words arrive", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("I led");

    vi.advanceTimersByTime(3000);
    expect(t.snapshot().countdown).toBe(1);

    t.hear("I led a team");
    expect(t.snapshot().countdown).toBeNull();

    vi.advanceTimersByTime(3000);
    expect(t.snapshot().status).toBe("listening");
  });

  it("goes to review with the final transcript when the stream finishes", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("I led a team");

    t.controller.stop();
    expect(t.snapshot()).toMatchObject({ status: "finishing", stopReason: "done" });

    t.hear("I led a team.", false);
    t.handlers().onFinished();

    expect(t.snapshot()).toMatchObject({
      status: "review",
      transcript: "I led a team.",
      partial: false,
      problem: null,
    });
    const [text, words] = t.events.onReview.mock.calls[0];
    expect(text).toBe("I led a team.");
    expect(words.map((word: { text: string }) => word.text)).toEqual(["I", "led", "a", "team"]);
    expect(words[3]).toEqual({ text: "team", start: expect.closeTo(1.2), end: expect.closeTo(1.5) });
  });

  it("uses what was heard if the last words don't arrive in time", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("Almost done");
    t.controller.stop();

    vi.advanceTimersByTime(FINISH_TIMEOUT_MS);

    expect(t.snapshot()).toMatchObject({ status: "review", transcript: "Almost done" });
    expect(t.connection.close).toHaveBeenCalled();
  });

  it("stops when nothing is heard for 15 seconds", async () => {
    const t = setup();
    await t.controller.start();

    vi.advanceTimersByTime(NO_SPEECH_STOP_MS - 250);
    expect(t.snapshot().status).toBe("listening");
    expect(t.snapshot().countdown).toBeNull();

    vi.advanceTimersByTime(250);
    t.handlers().onFinished();

    expect(t.snapshot()).toMatchObject({ status: "review", transcript: "", stopReason: "no-speech" });
  });

  it("caps an answer at 5 minutes", async () => {
    const t = setup();
    await t.controller.start();

    let text = "";
    for (let elapsed = 0; elapsed < MAX_ANSWER_MS; elapsed += 2000) {
      text += " word";
      t.hear(text.trim());
      vi.advanceTimersByTime(2000);
    }

    expect(t.snapshot()).toMatchObject({ status: "finishing", stopReason: "max-length" });
  });

  it("stops listening when the interview is paused and keeps what was heard", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("Half an answer");

    t.controller.pause();
    t.handlers().onFinished();

    expect(t.snapshot()).toMatchObject({
      status: "review",
      stopReason: "paused",
      transcript: "Half an answer",
    });
  });

  it.each([
    ["NotAllowedError", "mic-denied"],
    ["NotFoundError", "mic-missing"],
    ["NotReadableError", "mic-busy"],
    ["SomethingElse", "unavailable"],
  ])("reports a %s microphone error as %s", async (name, problem) => {
    const t = setup({
      openMicrophone: vi.fn(async () => {
        throw Object.assign(new Error(name), { name });
      }),
    });

    await t.controller.start();

    expect(t.snapshot()).toMatchObject({ status: "error", problem });
    expect(t.events.onMicrophoneOpen).not.toHaveBeenCalled();
    expect(t.deps.connect).not.toHaveBeenCalled();
  });

  it.each([
    [new TicketError("inactive"), "inactive"],
    [new TicketError("unavailable"), "unavailable"],
    [new Error("network"), "unavailable"],
  ])("releases the microphone when the stream can't start (%s)", async (error, problem) => {
    const t = setup({
      getTicket: vi.fn(async () => {
        throw error;
      }),
    });

    await t.controller.start();

    expect(t.snapshot()).toMatchObject({ status: "error", problem });
    expect(t.track.stop).toHaveBeenCalled();
    expect(t.events.onMicrophoneOpen).not.toHaveBeenCalled();
  });

  it("fails cleanly when audio capture can't start", async () => {
    const t = setup({
      startCapture: vi.fn(async () => {
        throw new Error("no worklet");
      }),
    });

    await t.controller.start();

    expect(t.snapshot()).toMatchObject({ status: "error", problem: "unavailable" });
    expect(t.events.onMicrophoneClose).toHaveBeenCalledWith(false);
    expect(t.connection.close).toHaveBeenCalled();
    expect(t.track.stop).toHaveBeenCalled();
  });

  it("keeps what was heard when the connection drops mid-answer", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("Most of my answer");

    t.handlers().onError({ kind: "connection", detail: "closed" });

    expect(t.snapshot()).toMatchObject({
      status: "review",
      transcript: "Most of my answer",
      problem: "connection",
    });
    expect(t.events.onMicrophoneClose).toHaveBeenCalledWith(true);
    expect(t.events.onReview).toHaveBeenCalled();
  });

  it("shows an error and discards the recording when nothing was heard before a failure", async () => {
    const t = setup();
    await t.controller.start();

    t.handlers().onError({ kind: "limit", detail: "LimitExceededException" });

    expect(t.snapshot()).toMatchObject({ status: "error", problem: "busy" });
    expect(t.events.onMicrophoneClose).toHaveBeenCalledWith(false);
    expect(t.capture.stop).toHaveBeenCalled();
  });

  it("cancels while starting and releases the microphone when it arrives", async () => {
    const microphone = deferred<MediaStream>();
    const t = setup({ openMicrophone: vi.fn(() => microphone.promise) });

    const starting = t.controller.start();
    t.controller.stop();
    expect(t.snapshot().status).toBe("idle");

    microphone.resolve(t.stream);
    await starting;

    expect(t.track.stop).toHaveBeenCalled();
    expect(t.deps.connect).not.toHaveBeenCalled();
    expect(t.snapshot().status).toBe("idle");
  });

  it("ignores results that arrive after the take ended", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("Final answer");
    t.controller.stop();
    t.handlers().onFinished();

    t.hear("Something else");

    expect(t.snapshot().transcript).toBe("Final answer");
  });

  it("starts each take fresh and resets after sending", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("First take");
    t.controller.stop();
    t.handlers().onFinished();

    await t.controller.start();
    expect(t.snapshot()).toMatchObject({ status: "listening", take: 2, transcript: "" });

    t.controller.stop();
    t.handlers().onFinished();
    t.controller.reset();

    expect(t.snapshot()).toMatchObject({ status: "idle", transcript: "", take: 2 });
  });

  it("cancel stops everything without keeping the recording", async () => {
    const t = setup();
    await t.controller.start();
    t.hear("Leaving the page");

    t.controller.cancel();

    expect(t.snapshot()).toMatchObject({ status: "idle", transcript: "" });
    expect(t.events.onMicrophoneClose).toHaveBeenCalledWith(false);
    expect(t.connection.close).toHaveBeenCalled();
    expect(t.events.onReview).not.toHaveBeenCalled();
  });

  it("reports unsupported browsers without opening the microphone", async () => {
    const t = setup({ isSupported: () => false });

    await t.controller.start();

    expect(t.snapshot().status).toBe("unsupported");
    expect(t.deps.openMicrophone).not.toHaveBeenCalled();
  });
});
