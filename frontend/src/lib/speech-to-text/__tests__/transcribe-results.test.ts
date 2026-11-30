import { describe, expect, it } from "vitest";

import {
  applyTranscriptEvent,
  emptyTranscript,
  hasPartialSegments,
  transcriptText,
  transcriptWords,
} from "../transcribe-results";

function event(
  id: string,
  transcript: string,
  { partial = true, items = [] as unknown[] } = {},
) {
  return {
    Transcript: {
      Results: [
        {
          ResultId: id,
          IsPartial: partial,
          Alternatives: [{ Transcript: transcript, Items: items }],
        },
      ],
    },
  };
}

const word = (Content: string, StartTime: number, EndTime: number) => ({
  Type: "pronunciation",
  Content,
  StartTime,
  EndTime,
});

describe("Transcribe results", () => {
  it("updates a partial result in place, then finalizes it", () => {
    let state = applyTranscriptEvent(emptyTranscript(), event("r1", "I led"));
    state = applyTranscriptEvent(state, event("r1", "I led a team"));

    expect(transcriptText(state)).toBe("I led a team");
    expect(hasPartialSegments(state)).toBe(true);

    state = applyTranscriptEvent(state, event("r1", "I led a team.", { partial: false }));

    expect(state.segments).toHaveLength(1);
    expect(transcriptText(state)).toBe("I led a team.");
    expect(hasPartialSegments(state)).toBe(false);
  });

  it("joins results in the order they started", () => {
    let state = applyTranscriptEvent(emptyTranscript(), event("r1", "First part.", { partial: false }));
    state = applyTranscriptEvent(state, event("r2", "Second part"));

    expect(transcriptText(state)).toBe("First part. Second part");
  });

  it("keeps spoken words with their timing and leaves out punctuation", () => {
    const state = applyTranscriptEvent(
      emptyTranscript(),
      event("r1", "Hello, world.", {
        partial: false,
        items: [
          word("Hello", 0.12, 0.48),
          { Type: "punctuation", Content: ",", StartTime: 0.48, EndTime: 0.48 },
          word("world", 0.6, 0.95),
          { Type: "punctuation", Content: "." },
        ],
      }),
    );

    expect(transcriptWords(state)).toEqual([
      { text: "Hello", start: 0.12, end: 0.48 },
      { text: "world", start: 0.6, end: 0.95 },
    ]);
  });

  it("drops words with unusable timing", () => {
    const state = applyTranscriptEvent(
      emptyTranscript(),
      event("r1", "a b c d", {
        items: [
          word("a", -1, 0.2),
          word("b", 0.5, 0.4),
          { Type: "pronunciation", Content: "c", StartTime: "0.1", EndTime: 0.2 },
          word("d", 1, 1.2),
        ],
      }),
    );

    expect(transcriptWords(state)).toEqual([{ text: "d", start: 1, end: 1.2 }]);
  });

  it("never lets a late partial replace a final result", () => {
    let state = applyTranscriptEvent(emptyTranscript(), event("r1", "Final.", { partial: false }));
    state = applyTranscriptEvent(state, event("r1", "Fin"));

    expect(transcriptText(state)).toBe("Final.");
  });

  it("returns the same state when nothing changed or the event is unusable", () => {
    const state = applyTranscriptEvent(emptyTranscript(), event("r1", "Same"));

    expect(applyTranscriptEvent(state, event("r1", "Same"))).toBe(state);
    expect(applyTranscriptEvent(state, null)).toBe(state);
    expect(applyTranscriptEvent(state, { Transcript: { Results: [] } })).toBe(state);
    expect(applyTranscriptEvent(state, { Transcript: { Results: [{ Alternatives: [] }] } })).toBe(
      state,
    );
  });
});
