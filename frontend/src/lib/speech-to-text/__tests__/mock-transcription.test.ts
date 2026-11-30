import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMockTranscription } from "../mock-transcription";
import { transcriptText, transcriptWords, type TranscriptState } from "../transcribe-results";

// One second of 16 kHz 16-bit audio.
const ONE_SECOND = new Uint8Array(32000);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createMockTranscription", () => {
  it("hears more of the scripted answer as audio arrives, then finalizes it", () => {
    const states: TranscriptState[] = [];
    const onFinished = vi.fn();
    const connection = createMockTranscription(
      { onTranscript: (state) => states.push(state), onError: vi.fn(), onFinished },
      { script: "One two three four.", leadInSeconds: 0.5, secondsPerWord: 0.5 },
    );

    connection.sendAudio(new Uint8Array(8000)); // 0.25 s: nothing yet
    expect(states).toHaveLength(0);

    connection.sendAudio(ONE_SECOND);
    expect(transcriptText(states.at(-1)!)).toBe("One two");

    connection.sendAudio(ONE_SECOND);
    connection.sendAudio(ONE_SECOND);
    const heard = states.at(-1)!;
    expect(transcriptText(heard)).toBe("One two three four.");
    expect(heard.segments[0].partial).toBe(true);

    connection.finish();
    vi.advanceTimersByTime(300);

    const final = states.at(-1)!;
    expect(final.segments[0].partial).toBe(false);
    expect(transcriptWords(final).map((word) => word.text)).toEqual(["One", "two", "three", "four"]);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("gives word timings in order, like Transcribe", () => {
    let last: TranscriptState | null = null;
    const connection = createMockTranscription({
      onTranscript: (state) => {
        last = state;
      },
      onError: vi.fn(),
      onFinished: vi.fn(),
    });

    for (let second = 0; second < 20; second += 1) connection.sendAudio(ONE_SECOND);

    const words = transcriptWords(last!);
    expect(words.length).toBeGreaterThan(10);

    for (let index = 0; index < words.length; index += 1) {
      expect(words[index].end).toBeGreaterThan(words[index].start);
      if (index > 0) expect(words[index].start).toBeGreaterThan(words[index - 1].start);
    }
  });

  it("does nothing after close", () => {
    const onTranscript = vi.fn();
    const onFinished = vi.fn();
    const connection = createMockTranscription({ onTranscript, onError: vi.fn(), onFinished });

    connection.close();
    connection.sendAudio(ONE_SECOND);
    connection.finish();
    vi.advanceTimersByTime(1000);

    expect(onTranscript).not.toHaveBeenCalled();
    expect(onFinished).not.toHaveBeenCalled();
  });
});
