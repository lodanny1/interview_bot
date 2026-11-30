// Speech-to-text for spoken answers (Issue #25 follow-up). Decides when the
// microphone listens and what happens to the transcript.
//
// Flow: tap -> "starting" (microphone + signed URL) -> "listening" (live
// transcript) -> Done, or silence after speaking -> "finishing" (Transcribe
// finalizes the last words) -> "review" (the user checks the text, edits it
// if needed, and sends it as the answer).
//
// Rules:
// - Tap to talk. Audio streams only between the tap and the end of the
//   answer, so the interviewer's voice and long silences are never sent.
// - Silence stop: 4 seconds without new words, once something was heard,
//   with a countdown for the last 3. Nothing heard for 15 seconds stops too.
// - An answer is capped at 5 minutes.
// - Pausing the interview stops listening and keeps what was heard.
// - Failures keep the interview usable: what was heard is kept for review
//   when there is any, and the user can always try again or type instead.
//
// Like interviewer-speech-controller.ts this lives outside React, read with
// useSyncExternalStore, so the rules are plain code that tests can drive.

import type { AudioCapture, SamplesHandler } from "./microphone";
import { createPcmEncoder, type PcmEncoder } from "./pcm";
import type {
  TranscriptionConnection,
  TranscriptionFailure,
  TranscriptionHandlers,
} from "./transcribe-connection";
import {
  emptyTranscript,
  hasPartialSegments,
  transcriptText,
  transcriptWords,
  type SpokenWord,
  type TranscriptState,
} from "./transcribe-results";

export const SILENCE_STOP_MS = 4000;
export const COUNTDOWN_AFTER_MS = 1000;
export const NO_SPEECH_STOP_MS = 15000;
export const MAX_ANSWER_MS = 5 * 60 * 1000;
// How long to wait for Transcribe's last results after the audio ends.
export const FINISH_TIMEOUT_MS = 4000;
const TICK_MS = 250;

export type SpokenAnswerStatus =
  | "unsupported" // the browser can't capture or stream audio: type instead
  | "idle"
  | "starting" // opening the microphone and the connection
  | "listening"
  | "finishing" // waiting for the last words
  | "review" // the transcript is ready to check and send
  | "error";

export type SpokenAnswerProblem =
  | "mic-denied"
  | "mic-missing"
  | "mic-busy"
  | "inactive" // the interview isn't taking answers (paused or ended)
  | "unavailable" // speech-to-text couldn't start
  | "connection" // the connection dropped
  | "busy"; // the speech-to-text service is at its limit

export type StopReason = "done" | "silence" | "no-speech" | "max-length" | "paused";

export interface SpokenAnswerSnapshot {
  status: SpokenAnswerStatus;
  // Counts recordings, so a new take can be told apart from the last one.
  take: number;
  transcript: string;
  words: SpokenWord[];
  // Some of the live text may still change.
  partial: boolean;
  // Seconds until the silence stop, while it is counting down.
  countdown: number | null;
  problem: SpokenAnswerProblem | null;
  stopReason: StopReason | null;
}

export type StreamTicket = { mock: true } | { url: string };

export class TicketError extends Error {
  reason: "inactive" | "unavailable";

  constructor(reason: "inactive" | "unavailable") {
    super(`Speech-to-text stream unavailable: ${reason}`);
    this.name = "TicketError";
    this.reason = reason;
  }
}

export interface SpokenAnswerDeps {
  isSupported: () => boolean;
  // A signed stream URL (or the mock) for this interview.
  getTicket: () => Promise<StreamTicket>;
  openMicrophone: () => Promise<MediaStream>;
  startCapture: (stream: MediaStream, onSamples: SamplesHandler) => Promise<AudioCapture>;
  connect: (ticket: StreamTicket, handlers: TranscriptionHandlers) => TranscriptionConnection;
  now?: () => number;
}

export interface SpokenAnswerEvents {
  // The microphone is open. The recording upload (#86) records the same stream.
  onMicrophoneOpen?: (stream: MediaStream) => void;
  // The microphone is closing. keep is false when the take failed or was
  // cancelled, so its recording shouldn't be uploaded.
  onMicrophoneClose?: (keep: boolean) => void;
  // A transcript is ready to review.
  onReview?: (transcript: string, words: SpokenWord[]) => void;
}

const INITIAL_SNAPSHOT: SpokenAnswerSnapshot = {
  status: "idle",
  take: 0,
  transcript: "",
  words: [],
  partial: false,
  countdown: null,
  problem: null,
  stopReason: null,
};

const ACTIVE_STATUSES: ReadonlySet<SpokenAnswerStatus> = new Set([
  "starting",
  "listening",
  "finishing",
]);

export function isActiveStatus(status: SpokenAnswerStatus): boolean {
  return ACTIVE_STATUSES.has(status);
}

function errorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error) {
    return String((error as { name: unknown }).name);
  }

  return "";
}

export function microphoneProblem(error: unknown): SpokenAnswerProblem {
  switch (errorName(error)) {
    case "NotAllowedError":
    case "SecurityError":
      return "mic-denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "mic-missing";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "mic-busy";
    default:
      return "unavailable";
  }
}

function failureProblem(failure: TranscriptionFailure): SpokenAnswerProblem {
  if (failure.kind === "limit") return "busy";
  if (failure.kind === "service") return "unavailable";
  return "connection";
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

export class SpokenAnswerController {
  private snapshot: SpokenAnswerSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private readonly deps: SpokenAnswerDeps;
  private events: SpokenAnswerEvents;
  private readonly now: () => number;

  // Bumped whenever a take ends early, so its late callbacks are ignored.
  private attempt = 0;
  private stream: MediaStream | null = null;
  private capture: AudioCapture | null = null;
  private connection: TranscriptionConnection | null = null;
  private transcriptState: TranscriptState = emptyTranscript();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private finishTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private lastHeardAt = 0;

  constructor(deps: SpokenAnswerDeps, events: SpokenAnswerEvents = {}) {
    this.deps = deps;
    this.events = events;
    this.now = deps.now ?? (() => Date.now());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  setEvents(events: SpokenAnswerEvents) {
    this.events = events;
  }

  start = async (): Promise<void> => {
    if (isActiveStatus(this.snapshot.status)) return;

    if (!this.deps.isSupported()) {
      this.set({ ...INITIAL_SNAPSHOT, status: "unsupported", take: this.snapshot.take });
      return;
    }

    this.attempt += 1;
    const attempt = this.attempt;
    this.transcriptState = emptyTranscript();
    this.set({ ...INITIAL_SNAPSHOT, status: "starting", take: this.snapshot.take + 1 });

    const [ticket, microphone] = await Promise.allSettled([
      this.deps.getTicket(),
      this.deps.openMicrophone(),
    ]);

    if (attempt !== this.attempt) {
      if (microphone.status === "fulfilled") stopTracks(microphone.value);
      return;
    }

    if (microphone.status === "rejected") {
      this.fail(microphoneProblem(microphone.reason));
      return;
    }

    if (ticket.status === "rejected") {
      stopTracks(microphone.value);
      this.fail(
        ticket.reason instanceof TicketError && ticket.reason.reason === "inactive"
          ? "inactive"
          : "unavailable",
      );
      return;
    }

    this.stream = microphone.value;
    this.events.onMicrophoneOpen?.(microphone.value);

    let capture: AudioCapture;

    try {
      this.connection = this.deps.connect(ticket.value, {
        onTranscript: (state) => this.handleTranscript(attempt, state),
        onError: (failure) => this.handleFailure(attempt, failure),
        onFinished: () => this.handleFinished(attempt),
      });

      let encoder: PcmEncoder | null = null;

      capture = await this.deps.startCapture(microphone.value, (samples, sampleRate) => {
        if (attempt !== this.attempt || !this.connection) return;

        try {
          encoder ??= createPcmEncoder(sampleRate);
        } catch {
          this.fail("unavailable");
          return;
        }

        const pcm = encoder(samples);
        if (pcm.length > 0) this.connection.sendAudio(pcm);
      });
    } catch {
      if (attempt === this.attempt) this.fail("unavailable");
      return;
    }

    if (attempt !== this.attempt) {
      capture.stop();
      return;
    }

    this.capture = capture;
    this.startedAt = this.now();
    this.lastHeardAt = this.startedAt;
    this.set({ status: "listening" });
    this.tickTimer = setInterval(this.checkSilence, TICK_MS);
  };

  // Done: stop listening and finish the answer. While still starting, it
  // cancels instead.
  stop = (reason: StopReason = "done") => {
    const { status } = this.snapshot;

    if (status === "starting") {
      this.cancel();
      return;
    }

    if (status !== "listening") return;

    this.clearTick();
    this.capture?.stop();
    this.capture = null;
    this.releaseMicrophone(true);
    this.set({ status: "finishing", countdown: null, stopReason: reason });
    this.connection?.finish();

    const attempt = this.attempt;
    this.finishTimer = setTimeout(() => this.handleFinished(attempt), FINISH_TIMEOUT_MS);
  };

  // The interview was paused: keep what was heard, never keep listening.
  pause = () => {
    if (this.snapshot.status === "starting") this.cancel();
    else this.stop("paused");
  };

  // Stop everything and forget this take (leaving the page, interview ended).
  cancel = () => {
    const active = isActiveStatus(this.snapshot.status);

    this.teardown(false);
    this.attempt += 1;

    if (active) {
      this.set({ ...INITIAL_SNAPSHOT, take: this.snapshot.take });
    }
  };

  // Back to idle after the answer was sent, or to type instead.
  reset = () => {
    this.cancel();
    this.set({ ...INITIAL_SNAPSHOT, take: this.snapshot.take });
  };

  private readonly checkSilence = () => {
    if (this.snapshot.status !== "listening") return;

    const now = this.now();

    if (now - this.startedAt >= MAX_ANSWER_MS) {
      this.stop("max-length");
      return;
    }

    const heard = this.snapshot.transcript.length > 0;
    const quietFor = now - this.lastHeardAt;

    if (heard && quietFor >= SILENCE_STOP_MS) {
      this.stop("silence");
      return;
    }

    if (!heard && quietFor >= NO_SPEECH_STOP_MS) {
      this.stop("no-speech");
      return;
    }

    const countdown =
      heard && quietFor >= COUNTDOWN_AFTER_MS
        ? Math.max(1, Math.ceil((SILENCE_STOP_MS - quietFor) / 1000))
        : null;

    if (countdown !== this.snapshot.countdown) this.set({ countdown });
  };

  private handleTranscript(attempt: number, state: TranscriptState) {
    if (attempt !== this.attempt || !isActiveStatus(this.snapshot.status)) return;

    this.transcriptState = state;
    const transcript = transcriptText(state);
    const changed = transcript !== this.snapshot.transcript;

    if (changed) this.lastHeardAt = this.now();

    this.set({
      transcript,
      words: transcriptWords(state),
      partial: hasPartialSegments(state),
      countdown: changed ? null : this.snapshot.countdown,
    });
  }

  private handleFinished(attempt: number) {
    if (attempt !== this.attempt || this.snapshot.status !== "finishing") return;
    this.toReview(null);
  }

  private handleFailure(attempt: number, failure: TranscriptionFailure) {
    if (attempt !== this.attempt) return;

    const problem = failureProblem(failure);
    const { status } = this.snapshot;
    const heardSomething = transcriptText(this.transcriptState).length > 0;

    // Keep what was heard so far: the user can check it and send it.
    if (heardSomething && (status === "listening" || status === "finishing")) {
      this.toReview(problem);
      return;
    }

    this.fail(problem);
  }

  private toReview(problem: SpokenAnswerProblem | null) {
    this.teardown(true);
    this.attempt += 1;

    const transcript = transcriptText(this.transcriptState);
    const words = transcriptWords(this.transcriptState);

    this.set({
      status: "review",
      transcript,
      words,
      partial: false,
      countdown: null,
      problem,
    });
    this.events.onReview?.(transcript, words);
  }

  private fail(problem: SpokenAnswerProblem) {
    this.teardown(false);
    this.attempt += 1;
    this.set({ status: "error", problem, partial: false, countdown: null });
  }

  private teardown(keepRecording: boolean) {
    this.clearTick();

    if (this.finishTimer !== null) {
      clearTimeout(this.finishTimer);
      this.finishTimer = null;
    }

    this.capture?.stop();
    this.capture = null;
    this.releaseMicrophone(keepRecording);
    this.connection?.close();
    this.connection = null;
  }

  private releaseMicrophone(keepRecording: boolean) {
    const stream = this.stream;

    if (!stream) return;

    this.stream = null;
    this.events.onMicrophoneClose?.(keepRecording);
    stopTracks(stream);
  }

  private clearTick() {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private set(patch: Partial<SpokenAnswerSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}
