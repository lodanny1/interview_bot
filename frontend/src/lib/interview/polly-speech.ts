import { interviewDialogue } from "./coding-workspace";
import {
  browserSpeechEngine,
  type SpeechEngine,
  type SpeakHandlers,
} from "./interviewer-speech";

export function createPollySpeechEngine(
  sessionId: string
): SpeechEngine {
  // Small in-memory cache so Replay does not require another
  // Polly request for recently synthesized questions.
  const cache = new Map<string, Blob>();
  const MAX_CACHE_ENTRIES = 8;
  let sharedAudio: HTMLAudioElement | null = null;
  function getAudio() {
    return sharedAudio ??= new Audio();
  }
  function unlock() {
    if (!isSupported() || sharedAudio) return;
    const audio = getAudio();
    audio.src = "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
    void audio.play().catch(() => {});
  }

  function isSupported() {
    return (
      typeof window !== "undefined" &&
      typeof window.Audio === "function"
    );
  }

  function speak(
    text: string,
    handlers: SpeakHandlers = {}
  ): () => void {
    if (!isSupported()) {
      return browserSpeechEngine.speak(interviewDialogue(text), handlers);
    }

    const content = text.trim();

    if (!content) {
      handlers.onError?.("failed");
      return () => {};
    }

    const controller = new AbortController();

    let stopped = false;
    let settled = false;
    let fallingBack = false;
    let audio: HTMLAudioElement | null = null;
    let objectUrl: string | null = null;
    let cancelFallback: (() => void) | null = null;

    const timeout = window.setTimeout(
      () => controller.abort(),
      18000
    );

    function cleanup() {
      window.clearTimeout(timeout);

      if (audio) {
        audio.onended = null;
        audio.onerror = null;
        audio.onplaying = null;
        audio.pause();
        audio.removeAttribute("src");
        audio = null;
      }

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    }

    function finish() {
      if (stopped || settled) return;

      settled = true;
      cleanup();
      handlers.onEnd?.();
    }

    function fallback() {
      if (stopped || settled || fallingBack) return;

      fallingBack = true;
      cleanup();

      if (browserSpeechEngine.isSupported()) {
        cancelFallback = browserSpeechEngine.speak(
          interviewDialogue(content),
          {
            onStart: () => {
              if (!stopped) handlers.onStart?.();
            },
            onEnd: finish,
            onError: reason => {
              if (stopped || settled) return;
              settled = true;
              handlers.onError?.(reason);
            },
          }
        );
      } else {
        settled = true;
        handlers.onError?.("failed");
      }
    }

    async function play() {
      try {
        let blob = cache.get(content);

        if (!blob) {
          const response = await fetch(
            "/api/interview/session/speech",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                sessionId,
                text: content,
              }),
              cache: "no-store",
              signal: controller.signal,
            }
          );

          if (!response.ok) {
            throw new Error("Polly unavailable");
          }

          blob = await response.blob();

          if (stopped || settled) return;

          cache.set(content, blob);

          if (cache.size > MAX_CACHE_ENTRIES) {
            const first = cache.keys().next().value;

            if (first !== undefined) {
              cache.delete(first);
            }
          }
        }

        window.clearTimeout(timeout);

        if (stopped || settled) return;

        objectUrl = URL.createObjectURL(blob);
        audio = getAudio();
        audio.src = objectUrl;

        audio.onplaying = () => {
          if (!stopped && !settled) {
            handlers.onStart?.();
          }
        };

        audio.onended = finish;
        audio.onerror = fallback;

        await audio.play();
      } catch (error) {
        if (stopped || settled) return;

        if (
          error instanceof DOMException &&
          error.name === "NotAllowedError"
        ) {
          settled = true;
          cleanup();
          handlers.onError?.("blocked");
          return;
        }

        fallback();
      }
    }

    void play();

    return () => {
      if (stopped) return;

      stopped = true;
      controller.abort();
      cancelFallback?.();
      cleanup();
    };
  }

  return {
    isSupported,
    speak,
    unlock,
  };
}
