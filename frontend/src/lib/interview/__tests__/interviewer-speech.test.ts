// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSpeechSupported, speak } from "@/lib/interview/interviewer-speech";

// jsdom has no speech synthesis; these fakes stand in for the browser's.
class FakeUtterance {
  text: string;
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function voice(name: string, lang: string, options: { local?: boolean; isDefault?: boolean } = {}) {
  return {
    name,
    lang,
    localService: options.local ?? true,
    default: options.isDefault ?? false,
    voiceURI: name,
  } as SpeechSynthesisVoice;
}

function installSpeech({ voices = [] as SpeechSynthesisVoice[], speaking = false } = {}) {
  const utterances: FakeUtterance[] = [];
  const synthesis = {
    speaking,
    pending: false,
    getVoices: vi.fn(() => voices),
    speak: vi.fn((utterance: FakeUtterance) => {
      utterances.push(utterance);
    }),
    cancel: vi.fn(),
  };

  vi.stubGlobal("speechSynthesis", synthesis);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);

  return { synthesis, utterances };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isSpeechSupported", () => {
  it("is false when the browser has no speech synthesis", () => {
    expect(isSpeechSupported()).toBe(false);
  });

  it("is true when speech synthesis is available", () => {
    installSpeech();
    expect(isSpeechSupported()).toBe(true);
  });
});

describe("speak", () => {
  it("reports unsupported instead of throwing when there is no speech synthesis", () => {
    const onError = vi.fn();

    const cancel = speak("Tell me about yourself.", { onError });

    expect(onError).toHaveBeenCalledWith("unsupported");
    expect(() => cancel()).not.toThrow();
  });

  it("speaks the trimmed text with an English voice on the device", () => {
    const { synthesis, utterances } = installSpeech({
      voices: [
        voice("Remote English", "en-US", { local: false, isDefault: true }),
        voice("Local French", "fr-FR"),
        voice("Local English", "en-GB"),
      ],
    });

    speak("  Tell me about yourself.  ");

    expect(synthesis.speak).toHaveBeenCalledTimes(1);
    expect(utterances[0].text).toBe("Tell me about yourself.");
    expect(utterances[0].voice?.name).toBe("Local English");
    expect(utterances[0].lang).toBe("en-GB");
  });

  it("falls back to the browser's default voice in English when no voices are loaded yet", () => {
    const { utterances } = installSpeech({ voices: [] });

    speak("Hello.");

    expect(utterances[0].voice).toBeNull();
    expect(utterances[0].lang).toBe("en-US");
  });

  it("calls onStart and then onEnd once", () => {
    const { utterances } = installSpeech();
    const onStart = vi.fn();
    const onEnd = vi.fn();

    speak("Hello.", { onStart, onEnd });
    utterances[0].onstart?.();
    utterances[0].onend?.();
    utterances[0].onend?.();

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("reports blocked when the browser needs a click first", () => {
    const { utterances } = installSpeech();
    const onError = vi.fn();

    speak("Hello.", { onError });
    utterances[0].onerror?.({ error: "not-allowed" });

    expect(onError).toHaveBeenCalledWith("blocked");
  });

  it("reports failed for other playback errors", () => {
    const { utterances } = installSpeech();
    const onError = vi.fn();

    speak("Hello.", { onError });
    utterances[0].onerror?.({ error: "synthesis-failed" });

    expect(onError).toHaveBeenCalledWith("failed");
  });

  it("treats an interruption it didn't cause as the end of speech", () => {
    const { utterances } = installSpeech();
    const onEnd = vi.fn();
    const onError = vi.fn();

    speak("Hello.", { onEnd, onError });
    utterances[0].onerror?.({ error: "interrupted" });

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("stops speech when cancelled and ignores the utterance's later events", () => {
    const { synthesis, utterances } = installSpeech();
    const onEnd = vi.fn();
    const onError = vi.fn();

    const cancel = speak("Hello.", { onEnd, onError });
    cancel();
    utterances[0].onerror?.({ error: "canceled" });
    utterances[0].onend?.();

    expect(synthesis.cancel).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("doesn't cancel other speech when cancelled after it finished", () => {
    const { synthesis, utterances } = installSpeech();

    const cancel = speak("Hello.");
    utterances[0].onend?.();
    cancel();

    expect(synthesis.cancel).not.toHaveBeenCalled();
  });

  it("stops speech that is already playing before it speaks", () => {
    const { synthesis } = installSpeech({ speaking: true });

    speak("Hello.");

    expect(synthesis.cancel).toHaveBeenCalledTimes(1);
    expect(synthesis.speak).toHaveBeenCalledTimes(1);
  });

  it("reports failed for empty text or when the browser throws", () => {
    const { synthesis } = installSpeech();
    const onError = vi.fn();

    speak("   ", { onError });
    expect(onError).toHaveBeenLastCalledWith("failed");

    synthesis.speak.mockImplementation(() => {
      throw new Error("boom");
    });
    speak("Hello.", { onError });

    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenLastCalledWith("failed");
  });
});
