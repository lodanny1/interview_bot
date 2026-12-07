// AI Interviewer Speech (Issue #25). Reads interviewer text aloud with the
// browser's built-in speech synthesis (Web Speech API).
//
// Nothing here calls a server or stores audio: speech is generated in the
// browser from question text that is already saved with the interview.
//
// Browser-only, but safe to import anywhere. Without speech synthesis
// (server rendering, tests, older browsers), isSpeechSupported() is false and
// speak() reports "unsupported" instead of throwing.

export type SpeechFailure = "unsupported" | "blocked" | "failed";

export interface SpeakHandlers {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: SpeechFailure) => void;
}

// What the speech controller needs from a speech engine; tests pass a fake.
export interface SpeechEngine {
  isSupported: () => boolean;
  unlock?: () => void;
  // Returns a function that stops this utterance. After it is called, none
  // of this utterance's handlers run.
  speak: (text: string, handlers?: SpeakHandlers) => () => void;
}

function getSynthesis(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  if (!window.speechSynthesis) return null;
  if (typeof window.SpeechSynthesisUtterance !== "function") return null;

  return window.speechSynthesis;
}

export function isSpeechSupported(): boolean {
  return getSynthesis() !== null;
}

// Interviews are in English. Prefer an English voice on the device: Chrome's
// network voices can stop partway through long text, local ones don't.
// Returns null when the voice list isn't loaded yet; the browser's default
// voice is used then.
function chooseVoice(synthesis: SpeechSynthesis): SpeechSynthesisVoice | null {
  let voices: SpeechSynthesisVoice[];

  try {
    voices = synthesis.getVoices();
  } catch {
    return null;
  }

  const english = voices.filter((voice) =>
    voice.lang.toLowerCase().startsWith("en"),
  );

  return (
    english.find((voice) => voice.localService && voice.default) ??
    english.find((voice) => voice.localService && voice.lang === "en-US") ??
    english.find((voice) => voice.localService) ??
    english.find((voice) => voice.default) ??
    null
  );
}

export function speak(text: string, handlers: SpeakHandlers = {}): () => void {
  const synthesis = getSynthesis();
  const content = text.trim();

  if (!synthesis) {
    handlers.onError?.("unsupported");
    return () => {};
  }

  if (!content) {
    handlers.onError?.("failed");
    return () => {};
  }

  // stopped: our own cancel was called. settled: the utterance has finished.
  let stopped = false;
  let settled = false;

  const utterance = new window.SpeechSynthesisUtterance(content);
  const voice = chooseVoice(synthesis);

  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = "en-US";
  }

  utterance.onstart = () => {
    if (!stopped) handlers.onStart?.();
  };

  utterance.onend = () => {
    if (settled) return;
    settled = true;
    if (!stopped) handlers.onEnd?.();
  };

  utterance.onerror = (event) => {
    if (settled) return;
    settled = true;
    if (stopped) return;

    // Interrupted by something other than us (another tab, the OS): treat
    // it as finished so Replay is available, not as a failure.
    if (event.error === "interrupted" || event.error === "canceled") {
      handlers.onEnd?.();
      return;
    }

    // "not-allowed": the browser wants a user click before it plays audio.
    handlers.onError?.(event.error === "not-allowed" ? "blocked" : "failed");
  };

  try {
    // Never queue behind other speech. Only cancel when something is
    // playing: cancelling right before speaking can drop the new utterance
    // in some Chrome versions.
    if (synthesis.speaking || synthesis.pending) {
      synthesis.cancel();
    }

    synthesis.speak(utterance);
  } catch {
    settled = true;
    handlers.onError?.("failed");
    return () => {};
  }

  return () => {
    if (stopped) return;
    stopped = true;

    if (!settled) {
      settled = true;

      try {
        synthesis.cancel();
      } catch {
        // Nothing else to stop.
      }
    }
  };
}

export const browserSpeechEngine: SpeechEngine = {
  isSupported: isSpeechSupported,
  speak,
};
