"use client";

// Review Speech Transcript (Issue #24). Shown under each of the candidate's
// answers on the interview page, so they can verify what Interview Bot heard.

import { useId, useState } from "react";
import { ChevronDown, Mic, PencilLine, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatSpokenLength,
  getRecognizedResponse,
  type RecognizedMessage,
  type RecognizedSummary,
} from "@/lib/speech/recognized-response";

export const RECOGNIZED_COPY = {
  spoken: "Spoken answer",
  edited: "Edited before sending",
  show: "Show what Interview Bot heard",
  hide: "Hide what Interview Bot heard",
  heardHeading: "What Interview Bot heard",
  sentAsHeard: "You sent this answer exactly as it was heard.",
  editedNote: "You changed the text before sending. Your sent answer is shown above.",
  unavailable:
    "No speech transcript for this answer. It was typed, or the speech data couldn't be saved.",
  details: (words: number, length: string) =>
    `${words} ${words === 1 ? "word" : "words"} · ${length}`,
  summary: ({ spoken, edited, unavailable }: RecognizedSummary) => {
    const parts = [`${spoken} spoken ${spoken === 1 ? "answer" : "answers"}`];
    if (edited > 0) parts.push(`${edited} edited before sending`);
    if (unavailable > 0) {
      parts.push(`${unavailable} without a speech transcript`);
    }
    return parts.join(" · ");
  },
} as const;

export function RecognizedResponseDetails({
  message,
  mode,
  className,
}: {
  message: RecognizedMessage;
  mode: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const result = getRecognizedResponse(message, mode);

  if (!result || result.kind === "typed") return null;

  if (result.kind === "unavailable") {
    return (
      <p
        className={cn(
          "mt-2 flex items-start justify-end gap-1.5 text-xs text-gray-500",
          className,
        )}
      >
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{RECOGNIZED_COPY.unavailable}</span>
      </p>
    );
  }

  return (
    <div className={cn("mt-2 flex flex-col items-end gap-2 text-xs", className)}>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-700">
          <Mic className="h-3 w-3" aria-hidden="true" />
          {RECOGNIZED_COPY.spoken}
        </span>

        {result.edited && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
            <PencilLine className="h-3 w-3" aria-hidden="true" />
            {RECOGNIZED_COPY.edited}
          </span>
        )}

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={panelId}
          className="inline-flex items-center gap-1 font-medium text-gray-600 underline-offset-2 hover:text-gray-900 hover:underline"
        >
          {open ? RECOGNIZED_COPY.hide : RECOGNIZED_COPY.show}
          <ChevronDown
            className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      </div>

      {open && (
        <div
          id={panelId}
          className="w-full rounded-xl border border-gray-200 bg-white p-3 text-left text-gray-700"
        >
          <p className="font-semibold text-gray-900">{RECOGNIZED_COPY.heardHeading}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{result.heard}</p>
          <p className="mt-2 text-gray-500">
            {RECOGNIZED_COPY.details(result.wordCount, formatSpokenLength(result.seconds))}
          </p>
          <p className="mt-1 text-gray-500">
            {result.edited ? RECOGNIZED_COPY.editedNote : RECOGNIZED_COPY.sentAsHeard}
          </p>
        </div>
      )}
    </div>
  );
}
