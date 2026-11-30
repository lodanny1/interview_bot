// Mock mode (USE_MOCK_DATA=true): a stand-in for Amazon Transcribe that
// "hears" a scripted answer as microphone audio arrives, so the voice answer
// flow works without AWS. Timing follows the audio actually received, and
// results go through the same parser as real Transcribe output.

import type { TranscriptionConnection, TranscriptionHandlers } from "./transcribe-connection";
import { TRANSCRIBE_SAMPLE_RATE } from "./pcm";
import { applyTranscriptEvent, emptyTranscript } from "./transcribe-results";

export const MOCK_SPOKEN_ANSWER =
  "In my last project I led a team of four to rebuild our class scheduling app. " +
  "We split the work into weekly milestones, and we shipped it on time.";

const BYTES_PER_SECOND = TRANSCRIBE_SAMPLE_RATE * 2;

export function createMockTranscription(
  handlers: TranscriptionHandlers,
  {
    script = MOCK_SPOKEN_ANSWER,
    leadInSeconds = 0.6,
    secondsPerWord = 0.35,
    finishDelayMs = 300,
  } = {},
): TranscriptionConnection {
  const tokens = script.split(/\s+/).filter(Boolean);
  let transcript = emptyTranscript();
  let audioSeconds = 0;
  let heard = 0;
  let finishing = false;
  let done = false;

  function publish(partial: boolean) {
    const spoken = tokens.slice(0, heard);

    transcript = applyTranscriptEvent(transcript, {
      Transcript: {
        Results: [
          {
            ResultId: "mock-result",
            IsPartial: partial,
            Alternatives: [
              {
                Transcript: spoken.join(" "),
                Items: spoken.map((token, index) => {
                  const start = leadInSeconds + index * secondsPerWord;

                  return {
                    Type: "pronunciation",
                    Content: token.replace(/[.,!?]+$/, ""),
                    StartTime: start,
                    EndTime: start + secondsPerWord * 0.8,
                  };
                }),
              },
            ],
          },
        ],
      },
    });

    handlers.onTranscript(transcript);
  }

  return {
    sendAudio(pcm) {
      if (done || finishing) return;

      audioSeconds += pcm.length / BYTES_PER_SECOND;

      const target = Math.min(
        tokens.length,
        Math.max(0, Math.floor((audioSeconds - leadInSeconds) / secondsPerWord) + 1),
      );

      if (target > heard) {
        heard = target;
        publish(true);
      }
    },

    finish() {
      if (done || finishing) return;
      finishing = true;

      setTimeout(() => {
        if (done) return;
        done = true;
        if (heard > 0) publish(false);
        handlers.onFinished();
      }, finishDelayMs);
    },

    close() {
      done = true;
    },
  };
}
