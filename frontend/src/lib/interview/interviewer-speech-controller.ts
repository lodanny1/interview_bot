// AI Interviewer Speech (Issue #25). Decides when the interviewer speaks.
//
// Rules:
// - Each new interviewer message is spoken once, including the closing
//   message.
// - Messages already on screen when the page loads are not spoken again
//   (reload, resume, coming back later). One exception: the opening question
//   of an interview with no answers yet, if this browser tab hasn't spoken
//   it before.
// - Speech never overlaps recording or the recording preview ("audioBusy").
//   Speech stops when either starts, and a new message waits until both are
//   done.
// - Pausing, ending the session and leaving the page stop speech. Nothing is
//   replayed automatically after a pause; Replay is there instead.
// - If speech is unsupported or fails, the interview keeps working; the
//   question text stays on screen.
//
// This lives outside React, as an external store read with
// useSyncExternalStore, so the rules are plain code and the tests need no
// browser. use-interviewer-speech.ts connects it to a component.

import type { InterviewMessage } from "@/types/interview";
import type { SpeechEngine, SpeechFailure } from "./interviewer-speech";

export type SpeakableMessage = Pick<InterviewMessage, "id" | "role" | "content">;

export type InterviewerSpeechStatus =
  | "unsupported" // the browser has no speech synthesis
  | "paused" // the interview is paused
  | "speaking"
  | "waiting" // a new message waits for recording or the preview to finish
  | "processing" // waiting for the interviewer's next message
  | "blocked" // the browser wants a click before it plays audio
  | "error" // playback failed
  | "idle";

export type PlaybackState = "idle" | "speaking" | "blocked" | "error";

export interface SpeechInputs {
  messages: readonly SpeakableMessage[];
  paused: boolean;
  ended: boolean;
  // True while recording, uploading or playing the recording preview.
  audioBusy: boolean;
}

export interface SpeechSnapshot {
  playback: PlaybackState;
  waiting: boolean;
}

// Which messages this browser tab has already spoken, so a reload doesn't
// repeat the opening question.
export interface SpokenMessageStore {
  has: (id: string) => boolean;
  add: (id: string) => void;
}

/* ----------------------------- Pure rules ----------------------------- */

// The newest interviewer message with text: the one shown as the caption and
// used by Replay.
export function latestInterviewerMessage(
  messages: readonly SpeakableMessage[],
): SpeakableMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message.role === "interviewer" && message.content.trim()) {
      return message;
    }
  }

  return null;
}

// Everything on screen at load counts as heard, except the opening question
// of an unanswered interview that this tab hasn't spoken yet.
export function initialHeardIds(
  messages: readonly SpeakableMessage[],
  spokenBefore: Pick<SpokenMessageStore, "has">,
): Set<string> {
  const heard = new Set(messages.map((message) => message.id));
  const questions = messages.filter((message) => message.role === "interviewer");
  const answered = messages.some((message) => message.role === "candidate");

  if (!answered && questions.length === 1 && !spokenBefore.has(questions[0].id)) {
    heard.delete(questions[0].id);
  }

  return heard;
}

// The interviewer message to speak next: the newest one after the
// candidate's last answer, if it hasn't been heard. Anything before the last
// answer has already been answered, so it is never spoken automatically.
export function nextMessageToSpeak(
  messages: readonly SpeakableMessage[],
  heard: ReadonlySet<string>,
): SpeakableMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message.role === "candidate") return null;

    if (message.role === "interviewer") {
      return !heard.has(message.id) && message.content.trim() ? message : null;
    }
  }

  return null;
}

export function deriveSpeechStatus({
  supported,
  paused,
  processing,
  snapshot,
}: {
  supported: boolean;
  paused: boolean;
  processing: boolean;
  snapshot: SpeechSnapshot;
}): InterviewerSpeechStatus {
  if (!supported) return "unsupported";
  if (paused) return "paused";
  if (snapshot.playback === "speaking") return "speaking";
  if (snapshot.waiting) return "waiting";
  if (processing) return "processing";
  if (snapshot.playback === "blocked") return "blocked";
  if (snapshot.playback === "error") return "error";

  return "idle";
}

function playbackForFailure(reason: SpeechFailure): PlaybackState {
  return reason === "blocked" ? "blocked" : "error";
}

/* ------------------------ Spoken-message memory ------------------------ */

const SPOKEN_KEY_PREFIX = "interview-bot:spoken-messages:";
const MAX_REMEMBERED_IDS = 50;

// Message ids only, kept in sessionStorage, so it lasts as long as the tab.
// No audio is stored. If storage is unavailable (private mode, server), it
// remembers for the current page only.
export function createSessionSpokenStore(sessionId: string): SpokenMessageStore {
  const key = `${SPOKEN_KEY_PREFIX}${sessionId}`;
  let ids: string[] | null = null;

  function load(): string[] {
    if (ids) return ids;

    ids = [];

    try {
      const raw = window.sessionStorage.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];

      if (Array.isArray(parsed)) {
        ids = parsed.filter((value): value is string => typeof value === "string");
      }
    } catch {
      // Storage unavailable or unreadable: start empty.
    }

    return ids;
  }

  return {
    has: (id) => load().includes(id),
    add: (id) => {
      const current = load();
      if (current.includes(id)) return;

      ids = [...current, id].slice(-MAX_REMEMBERED_IDS);

      try {
        window.sessionStorage.setItem(key, JSON.stringify(ids));
      } catch {
        // Kept in memory for this page only.
      }
    },
  };
}

/* ------------------------------ Controller ------------------------------ */

const IDLE_INPUTS: SpeechInputs = {
  messages: [],
  paused: false,
  ended: false,
  audioBusy: false,
};

export class InterviewerSpeechController {
  private readonly engine: SpeechEngine;
  private readonly spoken: SpokenMessageStore;
  private readonly listeners = new Set<() => void>();

  private inputs: SpeechInputs = IDLE_INPUTS;
  // null until the first update, which sets what already counts as heard.
  private heard: Set<string> | null = null;
  private snapshot: SpeechSnapshot = { playback: "idle", waiting: false };

  private cancelActive: (() => void) | null = null;
  // Bumped whenever speech starts or stops; callbacks from older utterances
  // compare against it and are ignored.
  private generation = 0;
  // Bumped to drop a start that has been scheduled but hasn't run yet.
  private startToken = 0;

  constructor({ engine, spoken }: { engine: SpeechEngine; spoken: SpokenMessageStore }) {
    this.engine = engine;
    this.spoken = spoken;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SpeechSnapshot => this.snapshot;

  // Call with the latest inputs whenever they change.
  update(next: SpeechInputs): void {
    const previous = this.inputs;
    this.inputs = next;

    if (this.heard === null) {
      this.heard = initialHeardIds(next.messages, this.spoken);
    }

    const pausedNow = next.paused && !previous.paused;
    const endedNow = next.ended && !previous.ended;
    const audioStarted = next.audioBusy && !previous.audioBusy;

    if (pausedNow || endedNow || audioStarted) {
      this.stop();
    }

    this.speakNextIfReady();
  }

  replay = (): void => {
    const { messages, paused, audioBusy } = this.inputs;
    const question = latestInterviewerMessage(messages);

    if (!question || paused || audioBusy || !this.engine.isSupported()) return;

    // A replay replaces any automatic start that hasn't happened yet.
    this.startToken += 1;
    this.markHeard(messages);
    this.start(question);
  };

  skip = (): void => {
    this.stop();
  };

  // Stops speech and any start that hasn't happened yet. Also used on
  // pagehide and unmount.
  stop = (): void => {
    this.startToken += 1;
    this.generation += 1;

    const cancel = this.cancelActive;
    this.cancelActive = null;
    cancel?.();

    this.setSnapshot({ playback: "idle" });
  };

  private speakNextIfReady(): void {
    const heard = this.heard;
    if (!heard) return;

    const { messages, paused, audioBusy } = this.inputs;
    const message = nextMessageToSpeak(messages, heard);

    if (!message) {
      this.setSnapshot({ waiting: false });
      return;
    }

    if (paused || !this.engine.isSupported()) {
      // Not spoken now and never replayed automatically later.
      this.markHeard(messages);
      this.setSnapshot({ waiting: false });
      return;
    }

    if (audioBusy) {
      this.setSnapshot({ waiting: true });
      return;
    }

    this.setSnapshot({ waiting: false });
    this.scheduleStart(message);
  }

  // Starts one microtask later. React StrictMode mounts, cleans up and mounts
  // again in development; the cleanup calls stop(), which drops this start,
  // and the second mount schedules it again. The message is spoken once.
  private scheduleStart(message: SpeakableMessage): void {
    const token = ++this.startToken;

    queueMicrotask(() => {
      if (token !== this.startToken) return;

      this.markHeard(this.inputs.messages);
      this.spoken.add(message.id);
      this.start(message);
    });
  }

  private start(message: SpeakableMessage): void {
    const previousCancel = this.cancelActive;
    this.cancelActive = null;
    previousCancel?.();

    const generation = ++this.generation;
    this.setSnapshot({ playback: "speaking" });

    const cancel = this.engine.speak(message.content, {
      onEnd: () => {
        if (generation !== this.generation) return;
        this.cancelActive = null;
        this.setSnapshot({ playback: "idle" });
      },
      onError: (reason) => {
        if (generation !== this.generation) return;
        this.cancelActive = null;
        this.setSnapshot({ playback: playbackForFailure(reason) });
      },
    });

    // speak() can fail synchronously; only keep the handle while speaking.
    if (generation === this.generation && this.snapshot.playback === "speaking") {
      this.cancelActive = cancel;
    }
  }

  private markHeard(messages: readonly SpeakableMessage[]): void {
    for (const message of messages) {
      this.heard?.add(message.id);
    }
  }

  private setSnapshot(change: Partial<SpeechSnapshot>): void {
    const next = { ...this.snapshot, ...change };

    if (next.playback === this.snapshot.playback && next.waiting === this.snapshot.waiting) {
      return;
    }

    this.snapshot = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
