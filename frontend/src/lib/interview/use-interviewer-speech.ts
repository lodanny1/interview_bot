"use client";

// AI Interviewer Speech (Issue #25). Connects the speech controller to a
// component. The rules live in interviewer-speech-controller.ts.
//
// Use it once the session has loaded: messages present at mount count as
// already heard (see initialHeardIds). Key the component by session id if it
// can switch sessions.

import { useEffect, useState, useSyncExternalStore } from "react";
import type { SpeechEngine } from "./interviewer-speech";
import { createPollySpeechEngine } from "./polly-speech";
import {
  createSessionSpokenStore,
  deriveSpeechStatus,
  InterviewerSpeechController,
  latestInterviewerMessage,
  type InterviewerSpeechStatus,
  type SpeakableMessage,
  type SpokenMessageStore,
} from "./interviewer-speech-controller";

export interface UseInterviewerSpeechOptions {
  sessionId: string;
  messages: readonly SpeakableMessage[];
  // The interview is paused: stop speaking and stay quiet.
  paused?: boolean;
  // The interview has ended: stop speaking; only the closing message plays.
  ended?: boolean;
  // Recording, uploading or playing the recording preview: never speak over it.
  audioBusy?: boolean;
  // Waiting for the interviewer's next message.
  processing?: boolean;
  // For tests.
  engine?: SpeechEngine;
  spokenStore?: SpokenMessageStore;
}

export interface InterviewerSpeech {
  status: InterviewerSpeechStatus;
  // The latest interviewer message, always shown as text.
  question: SpeakableMessage | null;
  speaking: boolean;
  canReplay: boolean;
  canSkip: boolean;
  replay: () => void;
  unlock?: () => void;
  skip: () => void;
}

function subscribeToNothing() {
  return () => {};
}

function notSupportedOnServer() {
  return false;
}

export function useInterviewerSpeech({
  sessionId,
  messages,
  paused = false,
  ended = false,
  audioBusy = false,
  processing = false,
  engine: providedEngine,
  spokenStore,
}: UseInterviewerSpeechOptions): InterviewerSpeech {
  const [engine] = useState(
    () => providedEngine ?? createPollySpeechEngine(sessionId)
  );

  const [controller] = useState(
    () =>
      new InterviewerSpeechController({
        engine,
        spoken: spokenStore ?? createSessionSpokenStore(sessionId),
      }),
  );

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  // false during server rendering, so the first client render matches.
  const supported = useSyncExternalStore(
    subscribeToNothing,
    engine.isSupported,
    notSupportedOnServer,
  );

  useEffect(() => {
    controller.update({ messages, paused, ended, audioBusy });
  }, [controller, messages, paused, ended, audioBusy]);

  useEffect(() => {
    window.addEventListener("pagehide", controller.stop);

    return () => {
      window.removeEventListener("pagehide", controller.stop);
      controller.stop();
    };
  }, [controller]);

  const question = latestInterviewerMessage(messages);
  const status = deriveSpeechStatus({ supported, paused, processing, snapshot });
  const speaking = status === "speaking";

  return {
    status,
    question,
    speaking,
    canReplay: supported && !paused && !audioBusy && question !== null && !speaking,
    canSkip: speaking,
    replay: controller.replay,
    unlock: engine.unlock,
    skip: controller.skip,
  };
}
