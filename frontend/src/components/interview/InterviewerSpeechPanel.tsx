"use client";

// AI Interviewer Speech (Issue #25). Shows the interviewer's latest message as
// text, the speech status, and Replay/Skip controls. The text is always
// visible, so the interview still works when audio is unsupported or fails.
// Pass it the result of useInterviewerSpeech().

import {
  Bot,
  Hourglass,
  Pause,
  RotateCcw,
  SkipForward,
  TriangleAlert,
  Volume2,
  VolumeX,
} from "lucide-react";
import { interviewDialogue } from "@/lib/interview/coding-workspace";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { InterviewerSpeechStatus } from "@/lib/interview/interviewer-speech-controller";
import type { InterviewerSpeech } from "@/lib/interview/use-interviewer-speech";

export const INTERVIEWER_SPEECH_COPY = {
  heading: "Interviewer",
  noQuestion: "The interviewer's question will appear here.",
  replay: "Replay",
  skip: "Skip",
  status: {
    speaking: "Interviewer is speaking…",
    waiting: "The interviewer will speak when your recording stops.",
    processing: "Waiting for the interviewer…",
    paused: "Interview paused. The interviewer's audio is stopped.",
    idle: "Select Replay to hear the question again.",
    blocked:
      "Your browser blocked audio until you interact with the page. Select Replay to hear the question.",
    error:
      "The interviewer's voice couldn't play. Read the question above, or select Replay to try again.",
    unsupported:
      "This browser can't play the interviewer's voice. Read the question above.",
  },
} as const;

const PROBLEM_STATUSES: ReadonlySet<InterviewerSpeechStatus> = new Set([
  "blocked",
  "error",
  "unsupported",
]);

function StatusIcon({ status }: { status: InterviewerSpeechStatus }) {
  const className = "size-4 shrink-0";

  if (status === "speaking") {
    return <Volume2 className={cn(className, "text-cta motion-safe:animate-pulse")} aria-hidden="true" />;
  }

  if (status === "paused") return <Pause className={className} aria-hidden="true" />;

  if (status === "waiting" || status === "processing") {
    return <Hourglass className={className} aria-hidden="true" />;
  }

  return <Volume2 className={className} aria-hidden="true" />;
}

export function InterviewerSpeechPanel({
  speech,
  className,
}: {
  speech: InterviewerSpeech;
  className?: string;
}) {
  const { status, question } = speech;
  const problem = PROBLEM_STATUSES.has(status);
  const statusText =
    problem || (status === "idle" && !question) ? "" : INTERVIEWER_SPEECH_COPY.status[status];

  return (
    <section
      aria-labelledby="interviewer-speech-heading"
      className={cn(
        "w-full max-w-2xl rounded-2xl border border-line-subtle bg-card p-5 shadow-sm",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="interviewer-speech-heading"
          className="flex items-center gap-2 text-sm font-semibold text-primary"
        >
          <Bot className="size-4 text-cta" aria-hidden="true" />
          {INTERVIEWER_SPEECH_COPY.heading}
        </h2>

        <div className="flex items-center gap-2">
          <Button variant="soft" size="sm" onClick={speech.replay} disabled={!speech.canReplay}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {INTERVIEWER_SPEECH_COPY.replay}
          </Button>

          <Button variant="soft" size="sm" onClick={speech.skip} disabled={!speech.canSkip}>
            <SkipForward className="size-4" aria-hidden="true" />
            {INTERVIEWER_SPEECH_COPY.skip}
          </Button>
        </div>
      </div>

      <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed text-primary">
        {question ? interviewDialogue(question.content) : INTERVIEWER_SPEECH_COPY.noQuestion}
      </p>

      {/* Always rendered so screen readers announce status changes. */}
      <p role="status" aria-live="polite" className="mt-4 flex min-h-5 items-center gap-2 text-sm text-tertiary">
        {statusText && (
          <>
            <StatusIcon status={status} />
            {statusText}
          </>
        )}
      </p>

      {problem && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-error bg-error-bg px-3 py-2 text-sm text-error-text"
        >
          {status === "unsupported" ? (
            <VolumeX className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{INTERVIEWER_SPEECH_COPY.status[status]}</span>
        </div>
      )}
    </section>
  );
}
