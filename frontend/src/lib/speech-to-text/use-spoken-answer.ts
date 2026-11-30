"use client";

// Speech-to-text for spoken answers (Issue #25 follow-up). Connects the
// spoken answer controller to a component. The rules live in
// spoken-answer-controller.ts.
//
// The session id is read once. Key the component by session id if it can
// switch sessions.

import { useEffect, useState, useSyncExternalStore } from "react";
import { isSpeechToTextSupported, openMicrophone, startAudioCapture } from "./microphone";
import { createMockTranscription } from "./mock-transcription";
import {
  isActiveStatus,
  SpokenAnswerController,
  TicketError,
  type SpokenAnswerDeps,
  type SpokenAnswerSnapshot,
  type StreamTicket,
} from "./spoken-answer-controller";
import { connectTranscribeStream } from "./transcribe-connection";
import type { SpokenWord } from "./transcribe-results";

// Asks our API for a signed Transcribe URL for this interview.
export async function requestStreamTicket(sessionId: string): Promise<StreamTicket> {
  let response: Response;

  try {
    response = await fetch(
      `/api/interview/session/transcription?${new URLSearchParams({ sessionId })}`,
      { method: "POST", cache: "no-store" },
    );
  } catch {
    throw new TicketError("unavailable");
  }

  const body: unknown = await response.json().catch(() => null);

  if (response.status === 409) throw new TicketError("inactive");

  if (!response.ok || typeof body !== "object" || body === null) {
    throw new TicketError("unavailable");
  }

  const ticket = body as { mock?: unknown; url?: unknown };

  if (ticket.mock === true) return { mock: true };

  if (typeof ticket.url === "string" && ticket.url.startsWith("wss://")) {
    return { url: ticket.url };
  }

  throw new TicketError("unavailable");
}

export function browserSpokenAnswerDeps(sessionId: string): SpokenAnswerDeps {
  return {
    isSupported: isSpeechToTextSupported,
    getTicket: () => requestStreamTicket(sessionId),
    openMicrophone,
    startCapture: startAudioCapture,
    connect: (ticket, handlers) =>
      "mock" in ticket
        ? createMockTranscription(handlers)
        : connectTranscribeStream(ticket.url, handlers),
  };
}

export interface UseSpokenAnswerOptions {
  sessionId: string;
  // The interview is paused: stop listening and keep what was heard.
  paused?: boolean;
  // The interview has ended: stop listening.
  ended?: boolean;
  // The microphone opened; the recording upload records the same stream.
  onMicrophoneOpen?: (stream: MediaStream) => void;
  // The microphone is closing; keep is false for a failed or cancelled take.
  onMicrophoneClose?: (keep: boolean) => void;
  // A transcript is ready for review.
  onReview?: (transcript: string, words: SpokenWord[]) => void;
  // For tests.
  deps?: SpokenAnswerDeps;
}

export interface SpokenAnswer extends SpokenAnswerSnapshot {
  supported: boolean;
  // The microphone is in use (starting, listening or finishing).
  active: boolean;
  listening: boolean;
  start: () => void;
  // Done: finish the answer now.
  stop: () => void;
  reset: () => void;
}

function subscribeToNothing() {
  return () => {};
}

function notSupportedOnServer() {
  return false;
}

export function useSpokenAnswer({
  sessionId,
  paused = false,
  ended = false,
  onMicrophoneOpen,
  onMicrophoneClose,
  onReview,
  deps,
}: UseSpokenAnswerOptions): SpokenAnswer {
  const [controller] = useState(
    () => new SpokenAnswerController(deps ?? browserSpokenAnswerDeps(sessionId)),
  );
  const [isSupported] = useState(() => deps?.isSupported ?? isSpeechToTextSupported);

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  // false during server rendering, so the first client render matches.
  const supported = useSyncExternalStore(subscribeToNothing, isSupported, notSupportedOnServer);

  useEffect(() => {
    controller.setEvents({ onMicrophoneOpen, onMicrophoneClose, onReview });
  }, [controller, onMicrophoneOpen, onMicrophoneClose, onReview]);

  useEffect(() => {
    if (paused) controller.pause();
  }, [controller, paused]);

  useEffect(() => {
    if (ended) controller.cancel();
  }, [controller, ended]);

  useEffect(() => {
    window.addEventListener("pagehide", controller.cancel);

    return () => {
      window.removeEventListener("pagehide", controller.cancel);
      controller.cancel();
    };
  }, [controller]);

  return {
    ...snapshot,
    status: supported || snapshot.status !== "idle" ? snapshot.status : "unsupported",
    supported,
    active: isActiveStatus(snapshot.status),
    listening: snapshot.status === "listening",
    start: () => {
      void controller.start();
    },
    stop: () => controller.stop("done"),
    reset: controller.reset,
  };
}
