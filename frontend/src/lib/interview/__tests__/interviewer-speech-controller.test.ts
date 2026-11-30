// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { SpeakHandlers, SpeechEngine } from "@/lib/interview/interviewer-speech";
import {
  createSessionSpokenStore,
  deriveSpeechStatus,
  initialHeardIds,
  InterviewerSpeechController,
  latestInterviewerMessage,
  nextMessageToSpeak,
  type SpeakableMessage,
  type SpeechInputs,
  type SpokenMessageStore,
} from "@/lib/interview/interviewer-speech-controller";

const question = (id: string, content = `Question ${id}`): SpeakableMessage => ({
  id,
  role: "interviewer",
  content,
});

const answer = (id: string): SpeakableMessage => ({
  id,
  role: "candidate",
  content: `Answer ${id}`,
});

function inputs(messages: SpeakableMessage[], overrides: Partial<SpeechInputs> = {}): SpeechInputs {
  return { messages, paused: false, ended: false, audioBusy: false, ...overrides };
}

type SpeakCall = { text: string; handlers: SpeakHandlers; cancelled: boolean };

function fakeEngine({ supported = true } = {}) {
  const calls: SpeakCall[] = [];
  const engine: SpeechEngine = {
    isSupported: () => supported,
    speak: (text, handlers = {}) => {
      const call: SpeakCall = { text, handlers, cancelled: false };
      calls.push(call);
      return () => {
        call.cancelled = true;
      };
    },
  };

  return { engine, calls };
}

function memoryStore(initial: string[] = []): SpokenMessageStore {
  const ids = new Set(initial);
  return { has: (id) => ids.has(id), add: (id) => void ids.add(id) };
}

function setup({ supported = true, spoken = [] as string[] } = {}) {
  const { engine, calls } = fakeEngine({ supported });
  const store = memoryStore(spoken);
  const controller = new InterviewerSpeechController({ engine, spoken: store });

  return { controller, calls, store };
}

// Speech starts one microtask after update().
const flush = () => Promise.resolve();

describe("speech rules", () => {
  it("latestInterviewerMessage returns the newest interviewer message with text", () => {
    expect(latestInterviewerMessage([question("q1"), answer("a1"), question("q2")])?.id).toBe("q2");
    expect(latestInterviewerMessage([question("q1"), answer("a1")])?.id).toBe("q1");
    expect(latestInterviewerMessage([question("q1"), question("q2", "  ")])?.id).toBe("q1");
    expect(latestInterviewerMessage([])).toBeNull();
  });

  it("initialHeardIds only leaves the unanswered opening question unheard, once per tab", () => {
    expect([...initialHeardIds([question("q1")], memoryStore())]).toEqual([]);
    expect([...initialHeardIds([question("q1")], memoryStore(["q1"]))]).toEqual(["q1"]);
    expect([...initialHeardIds([question("q1"), answer("a1"), question("q2")], memoryStore())]).toEqual([
      "q1",
      "a1",
      "q2",
    ]);
  });

  it("nextMessageToSpeak returns the unheard interviewer message after the last answer", () => {
    const messages = [question("q1"), answer("a1"), question("q2")];

    expect(nextMessageToSpeak(messages, new Set(["q1", "a1"]))?.id).toBe("q2");
    expect(nextMessageToSpeak(messages, new Set(["q1", "a1", "q2"]))).toBeNull();
    expect(nextMessageToSpeak([question("q1"), answer("a1")], new Set())).toBeNull();
  });

  it("deriveSpeechStatus puts unsupported, then paused, then speaking first", () => {
    const base = { supported: true, paused: false, processing: false };
    const idle = { playback: "idle" as const, waiting: false };

    expect(deriveSpeechStatus({ ...base, supported: false, snapshot: idle })).toBe("unsupported");
    expect(deriveSpeechStatus({ ...base, paused: true, snapshot: { ...idle, playback: "speaking" } })).toBe("paused");
    expect(deriveSpeechStatus({ ...base, processing: true, snapshot: { ...idle, playback: "speaking" } })).toBe("speaking");
    expect(deriveSpeechStatus({ ...base, processing: true, snapshot: { ...idle, waiting: true } })).toBe("waiting");
    expect(deriveSpeechStatus({ ...base, processing: true, snapshot: idle })).toBe("processing");
    expect(deriveSpeechStatus({ ...base, snapshot: { ...idle, playback: "blocked" } })).toBe("blocked");
    expect(deriveSpeechStatus({ ...base, snapshot: { ...idle, playback: "error" } })).toBe("error");
    expect(deriveSpeechStatus({ ...base, snapshot: idle })).toBe("idle");
  });
});

describe("InterviewerSpeechController", () => {
  it("speaks the opening question of a new interview once and remembers it for the tab", async () => {
    const { controller, calls, store } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    controller.update(inputs([question("q1")]));
    await flush();

    expect(calls.map((call) => call.text)).toEqual(["Question q1"]);
    expect(controller.getSnapshot().playback).toBe("speaking");
    expect(store.has("q1")).toBe(true);
  });

  it("doesn't replay anything after a reload in the middle of an interview", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1"), answer("a1"), question("q2")]));
    await flush();

    expect(calls).toHaveLength(0);
    expect(controller.getSnapshot().playback).toBe("idle");
  });

  it("doesn't repeat the opening question after a reload in the same tab", async () => {
    const { controller, calls } = setup({ spoken: ["q1"] });

    controller.update(inputs([question("q1")]));
    await flush();

    expect(calls).toHaveLength(0);
  });

  it("speaks each new interviewer message once", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    calls[0].handlers.onEnd?.();
    expect(controller.getSnapshot().playback).toBe("idle");

    const next = [question("q1"), answer("a1"), question("q2")];
    controller.update(inputs(next));
    await flush();
    controller.update(inputs([...next]));
    await flush();

    expect(calls.map((call) => call.text)).toEqual(["Question q1", "Question q2"]);
  });

  it("stops the question in progress and speaks the closing message when the interview ends", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();

    controller.update(inputs([question("q1"), question("closing", "Thanks for your time.")], { ended: true }));
    await flush();

    expect(calls[0].cancelled).toBe(true);
    expect(calls[1].text).toBe("Thanks for your time.");
    expect(controller.getSnapshot().playback).toBe("speaking");
  });

  it("only stops speech when the interview ends without a closing message", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    controller.update(inputs([question("q1")], { ended: true }));
    await flush();

    expect(calls).toHaveLength(1);
    expect(calls[0].cancelled).toBe(true);
    expect(controller.getSnapshot().playback).toBe("idle");
  });

  it("stops on pause, doesn't replay on resume, and lets Replay play it again", async () => {
    const { controller, calls } = setup();
    const messages = [question("q1")];

    controller.update(inputs(messages));
    await flush();
    controller.update(inputs(messages, { paused: true }));
    expect(calls[0].cancelled).toBe(true);
    expect(controller.getSnapshot().playback).toBe("idle");

    controller.replay();
    expect(calls).toHaveLength(1);

    controller.update(inputs(messages));
    await flush();
    expect(calls).toHaveLength(1);

    controller.replay();
    expect(calls).toHaveLength(2);
    expect(calls[1].text).toBe("Question q1");
  });

  it("stops when recording or the preview starts, and holds new messages until it's done", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    controller.update(inputs([question("q1")], { audioBusy: true }));
    expect(calls[0].cancelled).toBe(true);

    controller.replay();
    expect(calls).toHaveLength(1);

    const next = [question("q1"), answer("a1"), question("q2")];
    controller.update(inputs(next, { audioBusy: true }));
    await flush();
    expect(calls).toHaveLength(1);
    expect(controller.getSnapshot().waiting).toBe(true);

    controller.update(inputs(next));
    await flush();
    expect(calls.map((call) => call.text)).toEqual(["Question q1", "Question q2"]);
    expect(controller.getSnapshot().waiting).toBe(false);
  });

  it("doesn't speak a message that arrives while paused, even after resuming", async () => {
    const { controller, calls } = setup({ spoken: ["q1"] });
    const next = [question("q1"), answer("a1"), question("q2")];

    controller.update(inputs([question("q1")], { paused: true }));
    controller.update(inputs(next, { paused: true }));
    controller.update(inputs(next));
    await flush();

    expect(calls).toHaveLength(0);
  });

  it("skip stops speech, and the stopped utterance's late events are ignored", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    controller.skip();
    calls[0].handlers.onError?.("failed");

    expect(calls[0].cancelled).toBe(true);
    expect(controller.getSnapshot().playback).toBe("idle");
  });

  it("shows blocked or failed playback, and Replay tries again", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    calls[0].handlers.onError?.("blocked");
    expect(controller.getSnapshot().playback).toBe("blocked");

    controller.replay();
    expect(controller.getSnapshot().playback).toBe("speaking");

    calls[1].handlers.onError?.("failed");
    expect(controller.getSnapshot().playback).toBe("error");
  });

  it("never calls speak when speech is unsupported", async () => {
    const { controller, calls } = setup({ supported: false });

    controller.update(inputs([question("q1")]));
    await flush();
    controller.replay();

    expect(calls).toHaveLength(0);
  });

  it("speaks once when stopped and updated again before the start (React StrictMode)", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    controller.stop();
    controller.update(inputs([question("q1")]));
    await flush();

    expect(calls).toHaveLength(1);
  });

  it("stop() cancels speech in progress", async () => {
    const { controller, calls } = setup();

    controller.update(inputs([question("q1")]));
    await flush();
    controller.stop();

    expect(calls[0].cancelled).toBe(true);
    expect(controller.getSnapshot().playback).toBe("idle");
  });

  it("notifies subscribers only when the state changes", async () => {
    const { controller, calls } = setup();
    let notified = 0;
    controller.subscribe(() => {
      notified += 1;
    });

    controller.update(inputs([question("q1")]));
    await flush();
    expect(notified).toBe(1);

    calls[0].handlers.onEnd?.();
    calls[0].handlers.onEnd?.();
    expect(notified).toBe(2);
  });
});

describe("createSessionSpokenStore", () => {
  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("remembers spoken message ids across a reload of the same tab", () => {
    createSessionSpokenStore("session-1").add("q1");

    expect(createSessionSpokenStore("session-1").has("q1")).toBe(true);
    expect(createSessionSpokenStore("session-2").has("q1")).toBe(false);
  });

  it("ignores unreadable stored data", () => {
    window.sessionStorage.setItem("interview-bot:spoken-messages:session-1", "not json");

    const store = createSessionSpokenStore("session-1");

    expect(store.has("q1")).toBe(false);
    store.add("q1");
    expect(store.has("q1")).toBe(true);
  });
});
