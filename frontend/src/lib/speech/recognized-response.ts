// Review Speech Transcript (Issue #24). Works out what Interview Bot heard
// for a spoken answer, so the user can check it against what was sent.
//
// A spoken answer is saved with its word timing (#23/#85). Those words are
// exactly what speech-to-text recognized, before the user edited anything in
// the "Check your answer" box, so they are the record of what was heard.
// No backend change is needed.

import type { TranscriptWord } from "@/types/speech";

export type RecognizedResponse =
  // A typed answer in a text or avatar interview: nothing to review.
  | { kind: "typed" }
  // A spoken answer with usable speech data.
  | {
      kind: "spoken";
      heard: string;
      // The sent text differs from what was heard (ignoring case and punctuation).
      edited: boolean;
      wordCount: number;
      seconds: number;
    }
  // A voice interview answer with no usable speech data: it was typed instead,
  // or the speech data was missing or invalid.
  | { kind: "unavailable" };

export interface RecognizedMessage {
  role: string;
  content: string;
  words?: unknown;
}

function isValidWord(word: unknown): word is TranscriptWord {
  if (!word || typeof word !== "object") return false;

  const { text, start, end } = word as Record<string, unknown>;

  return (
    typeof text === "string" &&
    text.trim().length > 0 &&
    typeof start === "number" &&
    typeof end === "number" &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    end >= start
  );
}

// All-or-nothing, like the backend's sanitizeWords: one bad word means the
// data can't be trusted, so it is shown as unavailable instead of guessed.
export function readSpokenWords(words: unknown): TranscriptWord[] | null {
  if (!Array.isArray(words) || words.length === 0) return null;
  return words.every(isValidWord) ? words : null;
}

// Lowercase, no punctuation, single spaces. Transcribe's words carry no
// punctuation, so only real wording changes count as edits.
export function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function getRecognizedResponse(
  message: RecognizedMessage,
  mode: string,
): RecognizedResponse | null {
  if (message.role !== "candidate") return null;

  const words = readSpokenWords(message.words);

  if (!words) {
    return mode === "voice" ? { kind: "unavailable" } : { kind: "typed" };
  }

  const heard = words.map((word) => word.text.trim()).join(" ");
  const seconds = Math.max(0, words[words.length - 1].end - words[0].start);

  return {
    kind: "spoken",
    heard,
    edited: normalizeForComparison(heard) !== normalizeForComparison(message.content),
    wordCount: words.length,
    seconds,
  };
}

export interface RecognizedSummary {
  spoken: number;
  edited: number;
  unavailable: number;
}

export function summarizeRecognizedResponses(
  messages: RecognizedMessage[],
  mode: string,
): RecognizedSummary {
  const summary: RecognizedSummary = { spoken: 0, edited: 0, unavailable: 0 };

  for (const message of messages) {
    const result = getRecognizedResponse(message, mode);

    if (result?.kind === "spoken") {
      summary.spoken += 1;
      if (result.edited) summary.edited += 1;
    } else if (result?.kind === "unavailable") {
      summary.unavailable += 1;
    }
  }

  return summary;
}

// "45 sec" or "2 min 5 sec".
export function formatSpokenLength(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total} sec`;

  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} sec`;
}
