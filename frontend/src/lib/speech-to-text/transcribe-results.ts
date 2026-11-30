// Builds the answer transcript from Amazon Transcribe streaming results.
//
// Transcribe sends a result per stretch of speech. Each result is updated
// while it is partial (same ResultId) and then finalized. The transcript is
// every result in order; partial text is shown live but can still change.
//
// Word timing follows #85's format: { text, start, end } in SECONDS from the
// start of this answer's audio. Only spoken words count; punctuation items
// are left out, so pace and pause metrics (#27, #28) see real words.
//
// No imports on purpose: this file also runs as-is in Node for the live check.

export interface SpokenWord {
  text: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  id: string;
  text: string;
  partial: boolean;
  words: SpokenWord[];
}

export interface TranscriptState {
  segments: TranscriptSegment[];
}

export function emptyTranscript(): TranscriptState {
  return { segments: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readWords(items: unknown): SpokenWord[] {
  if (!Array.isArray(items)) return [];

  const words: SpokenWord[] = [];

  for (const item of items) {
    if (!isRecord(item) || item.Type !== "pronunciation") continue;

    const { Content: text, StartTime: start, EndTime: end } = item;

    if (
      typeof text === "string" &&
      text.trim() &&
      typeof start === "number" &&
      typeof end === "number" &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 0 &&
      end >= start
    ) {
      words.push({ text: text.trim(), start, end });
    }
  }

  return words;
}

// Applies one TranscriptEvent payload ({ Transcript: { Results: [...] } }).
// Returns the same state object when nothing changed.
export function applyTranscriptEvent(state: TranscriptState, event: unknown): TranscriptState {
  const transcript = isRecord(event) ? event.Transcript : undefined;
  const results = isRecord(transcript) ? transcript.Results : undefined;

  if (!Array.isArray(results) || results.length === 0) return state;

  let segments = state.segments;

  for (const result of results) {
    if (!isRecord(result) || typeof result.ResultId !== "string") continue;

    const alternative = Array.isArray(result.Alternatives) ? result.Alternatives[0] : undefined;

    if (!isRecord(alternative)) continue;

    const segment: TranscriptSegment = {
      id: result.ResultId,
      text: typeof alternative.Transcript === "string" ? alternative.Transcript.trim() : "",
      partial: result.IsPartial !== false,
      words: readWords(alternative.Items),
    };

    const index = segments.findIndex((existing) => existing.id === segment.id);
    const current = index === -1 ? null : segments[index];

    // A late partial never replaces a finished result.
    if (current && !current.partial && segment.partial) continue;

    if (
      current &&
      current.text === segment.text &&
      current.partial === segment.partial &&
      current.words.length === segment.words.length
    ) {
      continue;
    }

    segments = index === -1
      ? [...segments, segment]
      : segments.map((existing, position) => (position === index ? segment : existing));
  }

  return segments === state.segments ? state : { segments };
}

export function transcriptText(state: TranscriptState): string {
  return state.segments
    .map((segment) => segment.text)
    .filter(Boolean)
    .join(" ");
}

export function transcriptWords(state: TranscriptState): SpokenWord[] {
  return state.segments.flatMap((segment) => segment.words);
}

export function hasPartialSegments(state: TranscriptState): boolean {
  return state.segments.some((segment) => segment.partial);
}
