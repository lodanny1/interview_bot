// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  SPOKEN_ANSWER_COPY as COPY,
  SpokenAnswerPanel,
} from "@/components/interview/SpokenAnswerPanel";
import type { SpokenAnswer } from "@/lib/speech-to-text/use-spoken-answer";

afterEach(cleanup);

function answer(overrides: Partial<SpokenAnswer> = {}): SpokenAnswer {
  return {
    status: "idle",
    take: 0,
    transcript: "",
    words: [],
    partial: false,
    countdown: null,
    problem: null,
    stopReason: null,
    supported: true,
    active: false,
    listening: false,
    start: vi.fn(),
    stop: vi.fn(),
    reset: vi.fn(),
    ...overrides,
  };
}

function renderPanel(
  spoken: SpokenAnswer,
  {
    input = "",
    showAnswerBox = false,
    canSend = false,
    sending = false,
  } = {},
) {
  const props = {
    setInput: vi.fn(),
    onSend: vi.fn(),
    onTypeInstead: vi.fn(),
  };

  render(
    <SpokenAnswerPanel
      answer={spoken}
      input={input}
      showAnswerBox={showAnswerBox}
      canSend={canSend}
      sending={sending}
      {...props}
    />,
  );

  return props;
}

const listening = (overrides: Partial<SpokenAnswer> = {}) =>
  answer({ status: "listening", active: true, listening: true, ...overrides });

describe("SpokenAnswerPanel", () => {
  it("prompts the user to speak while listening, with a Done button", async () => {
    const spoken = listening();
    renderPanel(spoken);

    expect(screen.getByText(COPY.listening)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: COPY.done }));
    expect(spoken.stop).toHaveBeenCalled();
  });

  it("shows the live transcript and the silence countdown", () => {
    renderPanel(listening({ transcript: "I led a team of four", countdown: 2 }));

    expect(screen.getByText("I led a team of four")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(COPY.countdown(2));
  });

  it("shows progress while starting and finishing, without a Done button", () => {
    renderPanel(answer({ status: "starting", active: true }));
    expect(screen.getByText(COPY.starting)).toBeTruthy();
    expect(screen.queryByRole("button", { name: COPY.done })).toBeNull();
    cleanup();

    renderPanel(answer({ status: "finishing", active: true }));
    expect(screen.getByText(COPY.finishing)).toBeTruthy();
  });

  it("lets the user check, edit and send the transcript", async () => {
    const props = renderPanel(answer({ status: "review", transcript: "My answer" }), {
      input: "My answer",
      showAnswerBox: true,
      canSend: true,
    });

    const box = screen.getByLabelText(COPY.reviewHeading) as HTMLTextAreaElement;
    expect(box.value).toBe("My answer");
    expect(screen.getByText(COPY.reviewHint)).toBeTruthy();

    await userEvent.type(box, "!");
    expect(props.setInput).toHaveBeenCalledWith("My answer!");

    await userEvent.click(screen.getByRole("button", { name: COPY.send }));
    expect(props.onSend).toHaveBeenCalled();
  });

  it("disables Send when the answer can't be sent", () => {
    renderPanel(answer({ status: "review" }), { showAnswerBox: true, canSend: false });

    expect((screen.getByRole("button", { name: COPY.send }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("explains why listening stopped", () => {
    renderPanel(answer({ status: "review", stopReason: "no-speech" }), { showAnswerBox: true });

    expect(screen.getByText(COPY.stopNotice["no-speech"]!)).toBeTruthy();
  });

  it("warns when the connection dropped before the answer was finished", () => {
    renderPanel(answer({ status: "review", problem: "connection", transcript: "Partial" }), {
      input: "Partial",
      showAnswerBox: true,
    });

    expect(screen.getByText(COPY.partialProblem)).toBeTruthy();
  });

  it("shows errors with Try again", async () => {
    const spoken = answer({ status: "error", problem: "mic-denied" });
    renderPanel(spoken);

    expect(screen.getByRole("alert").textContent).toContain(COPY.problems["mic-denied"]);

    await userEvent.click(screen.getByRole("button", { name: COPY.tryAgain }));
    expect(spoken.start).toHaveBeenCalled();
  });

  it("doesn't offer Try again when the interview isn't taking answers", () => {
    renderPanel(answer({ status: "error", problem: "inactive" }));

    expect(screen.queryByRole("button", { name: COPY.tryAgain })).toBeNull();
  });

  it("always offers typing instead", async () => {
    const props = renderPanel(answer({ status: "error", problem: "unavailable" }));

    await userEvent.click(screen.getByRole("button", { name: COPY.typeInstead }));
    expect(props.onTypeInstead).toHaveBeenCalled();
  });

  it("shows a typing box when the browser can't do speech-to-text", () => {
    renderPanel(answer({ status: "unsupported", supported: false }), { showAnswerBox: true });

    expect(screen.getByText(COPY.unsupported)).toBeTruthy();
    expect(screen.getByLabelText(COPY.typeHeading)).toBeTruthy();
    expect(screen.queryByRole("button", { name: COPY.typeInstead })).toBeNull();
  });
});
