// One Amazon Transcribe streaming connection for one spoken answer.
//
// The browser opens the WebSocket with a signed URL from our backend
// (POST /interviews/:id/transcription), sends 16 kHz PCM audio as event
// stream messages, and gets transcript results back. Audio goes straight to
// AWS; it never passes through our servers and is not stored.
//
// finish() sends the empty audio event that ends the stream. Transcribe then
// finalizes the last words and closes the socket, which calls onFinished.

import { decodeEventStreamMessages, encodeAudioEvent } from "./event-stream";
import {
  applyTranscriptEvent,
  emptyTranscript,
  type TranscriptState,
} from "./transcribe-results";

export type TranscriptionFailureKind = "connection" | "service" | "limit";

export interface TranscriptionFailure {
  kind: TranscriptionFailureKind;
  // AWS exception name or what went wrong, for logs only.
  detail: string;
}

export interface TranscriptionHandlers {
  onTranscript: (state: TranscriptState) => void;
  onError: (failure: TranscriptionFailure) => void;
  // The stream ended normally after finish(): every result is final.
  onFinished: () => void;
}

export interface TranscriptionConnection {
  sendAudio: (pcm: Uint8Array) => void;
  // No more audio; wait for the last results.
  finish: () => void;
  // Stop right away. No handler runs after this.
  close: () => void;
}

// The parts of a browser WebSocket used here, so tests can pass a fake.
export interface SocketLike {
  binaryType: BinaryType;
  send: (data: Uint8Array) => void;
  close: () => void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

const browserSocket: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

const END_OF_AUDIO = encodeAudioEvent(new Uint8Array(0));
const textDecoder = new TextDecoder();

export function connectTranscribeStream(
  url: string,
  handlers: TranscriptionHandlers,
  createSocket: SocketFactory = browserSocket,
): TranscriptionConnection {
  const socket = createSocket(url);
  socket.binaryType = "arraybuffer";

  let transcript = emptyTranscript();
  // Audio captured before the socket opens, so the first words aren't lost.
  let queued: Uint8Array[] = [];
  let open = false;
  let finishing = false;
  let done = false;

  function detach() {
    done = true;
    queued = [];
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
  }

  function closeSocket() {
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }

  function fail(failure: TranscriptionFailure) {
    if (done) return;
    detach();
    closeSocket();
    handlers.onError(failure);
  }

  socket.onopen = () => {
    if (done) return;
    open = true;

    for (const frame of queued) socket.send(frame);
    queued = [];

    if (finishing) socket.send(END_OF_AUDIO);
  };

  socket.onmessage = (event) => {
    if (done || typeof event.data === "string" || !event.data) return;

    let messages;

    try {
      messages = decodeEventStreamMessages(event.data as ArrayBuffer);
    } catch {
      fail({ kind: "connection", detail: "invalid-data" });
      return;
    }

    for (const message of messages) {
      const messageType = message.headers[":message-type"];

      if (messageType === "exception" || messageType === "error") {
        const name =
          message.headers[":exception-type"] ?? message.headers[":error-code"] ?? "Unknown";

        fail({ kind: name === "LimitExceededException" ? "limit" : "service", detail: name });
        return;
      }

      if (messageType !== "event" || message.headers[":event-type"] !== "TranscriptEvent") {
        continue;
      }

      let payload: unknown;

      try {
        payload = JSON.parse(textDecoder.decode(message.payload));
      } catch {
        continue;
      }

      const next = applyTranscriptEvent(transcript, payload);

      if (next !== transcript) {
        transcript = next;
        handlers.onTranscript(transcript);
      }
    }
  };

  // A close event always follows an error event; it is handled there.
  socket.onerror = () => {};

  socket.onclose = () => {
    if (done) return;

    if (finishing) {
      detach();
      handlers.onFinished();
      return;
    }

    fail({ kind: "connection", detail: open ? "closed" : "connect-failed" });
  };

  return {
    sendAudio(pcm) {
      if (done || finishing || pcm.length === 0) return;

      const frame = encodeAudioEvent(pcm);

      if (open) socket.send(frame);
      else queued.push(frame);
    },

    finish() {
      if (done || finishing) return;
      finishing = true;

      if (open) socket.send(END_OF_AUDIO);
    },

    close() {
      if (done) return;
      detach();
      closeSocket();
    },
  };
}
