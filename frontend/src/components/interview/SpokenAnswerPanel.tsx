"use client";

// Speech-to-text for spoken answers (Issue #25 follow-up). Shows the live
// transcript while the user talks, then an answer box to check and edit the
// text before sending it. Typing is always available as a fallback.
// Pass it the result of useSpokenAnswer().
//
// Review Speech Transcript (Issue #24): while reviewing, the user can record
// the answer again or undo their edits and go back to what was heard.

import {
  Keyboard,
  Mic,
  RotateCcw,
  Send,
  Square,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { normalizeForComparison } from "@/lib/speech/recognized-response";
import type {
  SpokenAnswerProblem,
  StopReason,
} from "@/lib/speech-to-text/spoken-answer-controller";
import type { SpokenAnswer } from "@/lib/speech-to-text/use-spoken-answer";

export const SPOKEN_ANSWER_COPY = {
  liveHeading: "Your answer",
  starting: "Starting the microphone…",
  listening: "Listening… start speaking when you're ready.",
  finishing: "Finishing your answer…",
  countdown: (seconds: number) =>
    `Stopping in ${seconds}… keep talking to continue.`,
  done: "Done",
  reviewHeading: "Check your answer",
  reviewHint: "Fix anything that was misheard, then send it.",
  typeHeading: "Type your answer",
  placeholder: "Your answer…",
  send: "Send answer",
  sending: "Sending…",
  typeInstead: "Type your answer instead",
  tryAgain: "Try again",
  recordAgain: "Record again",
  restoreHeard: "Undo my edits",
  editedHint: "You've changed what was heard. Undo your edits to go back to it.",
  unsupported:
    "This browser can't turn speech into text. Type your answer below.",
  stopNotice: {
    "no-speech":
      "We didn't hear anything. Check your microphone, then record again or type your answer.",
    "max-length":
      "We stopped listening after 5 minutes. Check your answer below.",
    paused: "Interview paused. Here's what we heard so far.",
  } as Partial<Record<StopReason, string>>,
  partialProblem:
    "The connection dropped before you finished. Here's what we heard; check it before sending.",
  problems: {
    "mic-denied":
      "Microphone access was denied. Allow it in your browser settings, or type your answer.",
    "mic-missing": "No microphone was found. Connect one, or type your answer.",
    "mic-busy":
      "The microphone is busy or unavailable. Close other apps using it, or type your answer.",
    inactive: "This interview isn't taking answers right now.",
    unavailable:
      "Speech-to-text isn't available right now. Try again, or type your answer.",
    connection:
      "The speech-to-text connection dropped. Try again, or type your answer.",
    busy: "Speech-to-text is busy right now. Try again in a moment, or type your answer.",
  } satisfies Record<SpokenAnswerProblem, string>,
} as const;

export function SpokenAnswerPanel({
  answer,
  input,
  setInput,
  showAnswerBox,
  canSend,
  sending,
  onSend,
  onTypeInstead,
  onRecordAgain,
  recordAgainDisabled = false,
  className,
  hideIdleFallback = false,
}: {
  answer: SpokenAnswer;
  input: string;
  setInput: (value: string) => void;
  // Show the editable answer box (reviewing a transcript or typing).
  showAnswerBox: boolean;
  canSend: boolean;
  sending: boolean;
  onSend: () => void;
  onTypeInstead: () => void;
  // Shown while reviewing a spoken answer. Leave out to hide the button.
  onRecordAgain?: () => void;
  recordAgainDisabled?: boolean;
  className?: string;
  hideIdleFallback?: boolean;
}) {
  const { status } = answer;
  const fromSpeech = status === "review";
  const stopNotice =
    fromSpeech && answer.stopReason ? SPOKEN_ANSWER_COPY.stopNotice[answer.stopReason] : undefined;
  const reviewProblem =
    fromSpeech && answer.problem ? SPOKEN_ANSWER_COPY.partialProblem : undefined;
  // The user changed the recognized text (ignoring case and punctuation).
  const editedHeard =
    fromSpeech &&
    answer.transcript.trim().length > 0 &&
    normalizeForComparison(input) !== normalizeForComparison(answer.transcript);

  return (
    <section
      aria-label={SPOKEN_ANSWER_COPY.liveHeading}
      className={cn("w-full max-w-2xl space-y-3", className)}
    >
      {answer.active && (
        <div className="rounded-2xl border border-line-subtle bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Mic
                className={cn(
                  "size-4 text-cta",
                  answer.listening && "motion-safe:animate-pulse",
                )}
                aria-hidden="true"
              />
              {SPOKEN_ANSWER_COPY.liveHeading}
            </h2>

            {answer.listening && (
              <Button variant="soft" size="sm" onClick={answer.stop}>
                <Square className="size-4" aria-hidden="true" />
                {SPOKEN_ANSWER_COPY.done}
              </Button>
            )}
          </div>

          <p
            className={cn(
              "mt-3 min-h-12 whitespace-pre-wrap text-base leading-relaxed",
              answer.transcript ? "text-primary" : "text-tertiary",
            )}
          >
            {answer.transcript ||
              (status === "starting"
                ? SPOKEN_ANSWER_COPY.starting
                : status === "finishing"
                  ? SPOKEN_ANSWER_COPY.finishing
                  : SPOKEN_ANSWER_COPY.listening)}
          </p>

          <p role="status" aria-live="polite" className="mt-3 min-h-5 text-sm text-tertiary">
            {answer.countdown !== null
              ? SPOKEN_ANSWER_COPY.countdown(answer.countdown)
              : status === "finishing" && answer.transcript
                ? SPOKEN_ANSWER_COPY.finishing
                : ""}
          </p>
        </div>
      )}

      {status === "error" && answer.problem && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-error bg-error-bg px-4 py-3 text-sm text-error-text"
        >
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">{SPOKEN_ANSWER_COPY.problems[answer.problem]}</span>
          {answer.problem !== "inactive" && (
            <Button variant="soft" size="sm" onClick={answer.start}>
              <RotateCcw className="size-4" aria-hidden="true" />
              {SPOKEN_ANSWER_COPY.tryAgain}
            </Button>
          )}
        </div>
      )}

      {status === "unsupported" && (
        <p role="status" className="text-sm text-tertiary">
          {SPOKEN_ANSWER_COPY.unsupported}
        </p>
      )}

      {showAnswerBox && (
        <div className="rounded-2xl border border-line bg-card p-5 shadow-sm">
          <label
            htmlFor="spoken-answer-text"
            className="text-sm font-semibold text-primary"
          >
            {fromSpeech ? SPOKEN_ANSWER_COPY.reviewHeading : SPOKEN_ANSWER_COPY.typeHeading}
          </label>

          {fromSpeech && (
            <p className="mt-1 text-sm text-tertiary">{SPOKEN_ANSWER_COPY.reviewHint}</p>
          )}

          {(reviewProblem || stopNotice) && (
            <p role="status" className="mt-2 text-sm text-secondary">
              {reviewProblem ?? stopNotice}
            </p>
          )}

          <textarea
            id="spoken-answer-text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={SPOKEN_ANSWER_COPY.placeholder}
            rows={4}
            className="mt-3 w-full resize-y rounded-lg border border-line bg-transparent px-3 py-2 text-sm leading-relaxed text-primary placeholder:text-placeholder focus:border-input-focus focus:outline-none"
          />

          {editedHeard && (
            <p className="mt-2 text-xs text-tertiary">{SPOKEN_ANSWER_COPY.editedHint}</p>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {editedHeard && (
              <Button
                variant="soft"
                size="sm"
                onClick={() => setInput(answer.transcript)}
                disabled={sending}
              >
                <Undo2 className="size-4" aria-hidden="true" />
                {SPOKEN_ANSWER_COPY.restoreHeard}
              </Button>
            )}

            {fromSpeech && onRecordAgain && (
              <Button
                variant="soft"
                size="sm"
                onClick={onRecordAgain}
                disabled={sending || recordAgainDisabled}
              >
                <Mic className="size-4" aria-hidden="true" />
                {SPOKEN_ANSWER_COPY.recordAgain}
              </Button>
            )}

            <Button onClick={onSend} disabled={!canSend}>
              <Send className="size-4" aria-hidden="true" />
              {sending ? SPOKEN_ANSWER_COPY.sending : SPOKEN_ANSWER_COPY.send}
            </Button>
          </div>
        </div>
      )}

      {!showAnswerBox && !answer.active && status !== "unsupported" && (!hideIdleFallback || status === "error") && (
        <div className="flex justify-center">
          <Button variant="soft" size="sm" onClick={onTypeInstead}>
            <Keyboard className="size-4" aria-hidden="true" />
            {SPOKEN_ANSWER_COPY.typeInstead}
          </Button>
        </div>
      )}
    </section>
  );
}
