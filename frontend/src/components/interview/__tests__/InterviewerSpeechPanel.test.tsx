// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  INTERVIEWER_SPEECH_COPY,
  InterviewerSpeechPanel,
} from "@/components/interview/InterviewerSpeechPanel";
import type { SpeakHandlers, SpeechEngine } from "@/lib/interview/interviewer-speech";
import type {
  SpeakableMessage,
  SpokenMessageStore,
} from "@/lib/interview/interviewer-speech-controller";
import {
  useInterviewerSpeech,
  type UseInterviewerSpeechOptions,
} from "@/lib/interview/use-interviewer-speech";

afterEach(cleanup);

const OPENING: SpeakableMessage = {
  id: "q1",
  role: "interviewer",
  content: "Welcome! Tell me about a project you're proud of.",
};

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

function memoryStore(): SpokenMessageStore {
  const ids = new Set<string>();
  return { has: (id) => ids.has(id), add: (id) => void ids.add(id) };
}

type HarnessProps = Omit<UseInterviewerSpeechOptions, "sessionId" | "messages"> & {
  messages?: SpeakableMessage[];
};

function Harness({ messages = [OPENING], ...options }: HarnessProps) {
  const speech = useInterviewerSpeech({ sessionId: "session-1", messages, ...options });
  return <InterviewerSpeechPanel speech={speech} />;
}

// Speech starts one microtask after the effect runs.
async function settle() {
  await act(async () => {});
}

function replayButton() {
  return screen.getByRole("button", { name: INTERVIEWER_SPEECH_COPY.replay });
}

function skipButton() {
  return screen.getByRole("button", { name: INTERVIEWER_SPEECH_COPY.skip });
}

describe("InterviewerSpeechPanel", () => {
  it("speaks the new question, shows it as text, and offers Skip while speaking", async () => {
    const { engine, calls } = fakeEngine();

    render(<Harness engine={engine} spokenStore={memoryStore()} />);
    await settle();

    expect(calls.map((call) => call.text)).toEqual([OPENING.content]);
    expect(screen.getByText(OPENING.content)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.speaking);
    expect((skipButton() as HTMLButtonElement).disabled).toBe(false);
    expect((replayButton() as HTMLButtonElement).disabled).toBe(true);

    act(() => calls[0].handlers.onEnd?.());

    expect(screen.getByRole("status").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.idle);
    expect((replayButton() as HTMLButtonElement).disabled).toBe(false);
    expect((skipButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("Skip stops speech and Replay plays the question again", async () => {
    const user = userEvent.setup();
    const { engine, calls } = fakeEngine();

    render(<Harness engine={engine} spokenStore={memoryStore()} />);
    await settle();

    await user.click(skipButton());
    expect(calls[0].cancelled).toBe(true);

    await user.click(replayButton());
    expect(calls).toHaveLength(2);
    expect(calls[1].text).toBe(OPENING.content);
  });

  it("stops on pause, shows the paused state, and doesn't replay after resuming", async () => {
    const { engine, calls } = fakeEngine();
    const store = memoryStore();

    const { rerender } = render(<Harness engine={engine} spokenStore={store} />);
    await settle();

    rerender(<Harness engine={engine} spokenStore={store} paused />);
    await settle();

    expect(calls[0].cancelled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.paused);
    expect((replayButton() as HTMLButtonElement).disabled).toBe(true);

    rerender(<Harness engine={engine} spokenStore={store} />);
    await settle();

    expect(calls).toHaveLength(1);
    expect((replayButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps the question visible and shows an alert when playback fails", async () => {
    const { engine, calls } = fakeEngine();

    render(<Harness engine={engine} spokenStore={memoryStore()} />);
    await settle();
    act(() => calls[0].handlers.onError?.("failed"));

    expect(screen.getByRole("alert").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.error);
    expect(screen.getByText(OPENING.content)).toBeTruthy();
    expect((replayButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("explains when the browser blocked audio until the user interacts", async () => {
    const { engine, calls } = fakeEngine();

    render(<Harness engine={engine} spokenStore={memoryStore()} />);
    await settle();
    act(() => calls[0].handlers.onError?.("blocked"));

    expect(screen.getByRole("alert").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.blocked);
  });

  it("works without speech support: text and an alert, no audio, no Replay", async () => {
    const { engine, calls } = fakeEngine({ supported: false });

    render(<Harness engine={engine} spokenStore={memoryStore()} />);
    await settle();

    expect(calls).toHaveLength(0);
    expect(screen.getByText(OPENING.content)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.unsupported);
    expect((replayButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("waits while recording and speaks the new question afterwards", async () => {
    const { engine, calls } = fakeEngine();
    const store = memoryStore();
    store.add(OPENING.id);
    const next: SpeakableMessage[] = [
      OPENING,
      { id: "a1", role: "candidate", content: "I built a scheduling app." },
      { id: "q2", role: "interviewer", content: "What was the hardest part?" },
    ];

    const { rerender } = render(<Harness engine={engine} spokenStore={store} audioBusy />);
    rerender(<Harness engine={engine} spokenStore={store} messages={next} audioBusy />);
    await settle();

    expect(calls).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.waiting);

    rerender(<Harness engine={engine} spokenStore={store} messages={next} />);
    await settle();

    expect(calls.map((call) => call.text)).toEqual(["What was the hardest part?"]);
  });

  it("shows the processing state while waiting for the interviewer", async () => {
    const { engine } = fakeEngine();
    const store = memoryStore();
    store.add(OPENING.id);

    render(<Harness engine={engine} spokenStore={store} processing />);
    await settle();

    expect(screen.getByRole("status").textContent).toContain(INTERVIEWER_SPEECH_COPY.status.processing);
  });

  it("speaks once under React StrictMode and stops speech on unmount", async () => {
    const { engine, calls } = fakeEngine();

    const { unmount } = render(
      <StrictMode>
        <Harness engine={engine} spokenStore={memoryStore()} />
      </StrictMode>,
    );
    await settle();

    expect(calls).toHaveLength(1);

    unmount();
    expect(calls[0].cancelled).toBe(true);
  });
});
