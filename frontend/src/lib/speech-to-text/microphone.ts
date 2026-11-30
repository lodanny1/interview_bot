// Reads raw microphone samples for speech-to-text with an AudioWorklet.
//
// The worklet sends about 100 ms of float samples at a time, at the audio
// context's own rate; pcm.ts converts them to 16 kHz for Transcribe. The
// worklet code is inlined as a Blob URL so no extra public file is needed.

export type SamplesHandler = (samples: Float32Array, sampleRate: number) => void;

export interface AudioCapture {
  stop: () => void;
}

const PROCESSOR_NAME = "interview-pcm-capture";

const WORKLET_SOURCE = `
class InterviewPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.max(128, Math.round(sampleRate / 10));
    this.buffer = new Float32Array(this.size);
    this.length = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];

    if (channel) {
      let offset = 0;

      while (offset < channel.length) {
        const count = Math.min(channel.length - offset, this.size - this.length);
        this.buffer.set(channel.subarray(offset, offset + count), this.length);
        this.length += count;
        offset += count;

        if (this.length === this.size) {
          this.port.postMessage(this.buffer);
          this.buffer = new Float32Array(this.size);
          this.length = 0;
        }
      }
    }

    return true;
  }
}

registerProcessor("${PROCESSOR_NAME}", InterviewPcmCapture);
`;

// Everything voice answers need: microphone access, raw audio and WebSockets.
export function isSpeechToTextSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.AudioContext === "function" &&
    typeof window.AudioWorkletNode === "function" &&
    typeof window.WebSocket === "function" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

export function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
}

export async function startAudioCapture(
  stream: MediaStream,
  onSamples: SamplesHandler,
): Promise<AudioCapture> {
  const context = new AudioContext();
  const moduleUrl = URL.createObjectURL(
    new Blob([WORKLET_SOURCE], { type: "application/javascript" }),
  );

  try {
    await context.audioWorklet.addModule(moduleUrl);

    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, PROCESSOR_NAME);

    node.port.onmessage = (event: MessageEvent) => {
      if (event.data instanceof Float32Array) {
        onSamples(event.data, context.sampleRate);
      }
    };

    source.connect(node);
    // Connected so the browser keeps processing it; its output is silent.
    node.connect(context.destination);

    if (context.state === "suspended") {
      await context.resume();
    }

    return {
      stop() {
        node.port.onmessage = null;
        source.disconnect();
        node.disconnect();
        void context.close().catch(() => {});
      },
    };
  } catch (error) {
    void context.close().catch(() => {});
    throw error;
  } finally {
    URL.revokeObjectURL(moduleUrl);
  }
}
