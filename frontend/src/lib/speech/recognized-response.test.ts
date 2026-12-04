import { describe, expect, it } from "vitest";
import {
  formatSpokenLength,
  getRecognizedResponse,
  normalizeForComparison,
  readSpokenWords,
  summarizeRecognizedResponses,
} from "./recognized-response";

const words = [
  { text: "I", start: 0.2, end: 0.3 },
  { text: "led", start: 0.35, end: 0.6 },
  { text: "the", start: 0.65, end: 0.75 },
  { text: "project", start: 0.8, end: 1.4 },
];

describe("normalizeForComparison", () => {
  it("ignores case, punctuation and extra spaces", () => {
    expect(normalizeForComparison("  I led the PROJECT.  ")).toBe("i led the project");
    expect(normalizeForComparison("I’m ready, really!")).toBe("i'm ready really");
  });
});

describe("readSpokenWords", () => {
  it("returns valid words", () => {
    expect(readSpokenWords(words)).toEqual(words);
  });

  it("returns null for missing, empty or invalid data", () => {
    expect(readSpokenWords(undefined)).toBeNull();
    expect(readSpokenWords(null)).toBeNull();
    expect(readSpokenWords([])).toBeNull();
    expect(readSpokenWords("hello")).toBeNull();
    expect(readSpokenWords([...words, { text: "x", start: 2, end: 1 }])).toBeNull();
    expect(readSpokenWords([{ text: " ", start: 0, end: 1 }])).toBeNull();
    expect(readSpokenWords([{ text: "a", start: Number.NaN, end: 1 }])).toBeNull();
  });
});

describe("getRecognizedResponse", () => {
  it("ignores interviewer messages", () => {
    expect(
      getRecognizedResponse({ role: "interviewer", content: "Hi", words }, "voice"),
    ).toBeNull();
  });

  it("shows what was heard for a spoken answer sent as heard", () => {
    expect(
      getRecognizedResponse(
        { role: "candidate", content: "I led the project.", words },
        "voice",
      ),
    ).toEqual({
      kind: "spoken",
      heard: "I led the project",
      edited: false,
      wordCount: 4,
      seconds: 1.2,
    });
  });

  it("flags an answer the user edited before sending", () => {
    const result = getRecognizedResponse(
      { role: "candidate", content: "I led the whole project.", words },
      "voice",
    );

    expect(result).toMatchObject({ kind: "spoken", edited: true, heard: "I led the project" });
  });

  it("marks voice answers without usable speech data as unavailable", () => {
    expect(getRecognizedResponse({ role: "candidate", content: "Typed" }, "voice")).toEqual({
      kind: "unavailable",
    });
    expect(
      getRecognizedResponse(
        { role: "candidate", content: "Bad", words: [{ text: "bad" }] },
        "voice",
      ),
    ).toEqual({ kind: "unavailable" });
  });

  it("treats answers in text interviews as typed", () => {
    expect(getRecognizedResponse({ role: "candidate", content: "Typed" }, "text")).toEqual({
      kind: "typed",
    });
  });
});

describe("summarizeRecognizedResponses", () => {
  it("counts spoken, edited and unavailable answers", () => {
    expect(
      summarizeRecognizedResponses(
        [
          { role: "interviewer", content: "Question 1" },
          { role: "candidate", content: "I led the project", words },
          { role: "interviewer", content: "Question 2" },
          { role: "candidate", content: "I led a big project", words },
          { role: "candidate", content: "Typed instead" },
        ],
        "voice",
      ),
    ).toEqual({ spoken: 2, edited: 1, unavailable: 1 });
  });
});

describe("formatSpokenLength", () => {
  it("formats seconds and minutes", () => {
    expect(formatSpokenLength(1.2)).toBe("1 sec");
    expect(formatSpokenLength(45)).toBe("45 sec");
    expect(formatSpokenLength(120)).toBe("2 min");
    expect(formatSpokenLength(125.4)).toBe("2 min 5 sec");
  });
});
