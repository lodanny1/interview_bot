import { describe, expect, it, vi } from "vitest";

import {
  decodeEventStreamMessages,
  encodeEventStreamMessage,
} from "../event-stream";
import {
  connectTranscribeStream,
  type SocketLike,
  type TranscriptionHandlers,
} from "../transcribe-connection";
import { transcriptText } from "../transcribe-results";

class FakeSocket implements SocketLike {
  binaryType: BinaryType = "blob";
  sent: Uint8Array[] = [];
  closed = false;
  onopen: SocketLike["onopen"] = null;
  onmessage: SocketLike["onmessage"] = null;
  onerror: SocketLike["onerror"] = null;
  onclose: SocketLike["onclose"] = null;

  send(data: Uint8Array) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
  }

  open() {
    this.onopen?.({});
  }

  receive(frame: Uint8Array) {
    this.onmessage?.({ data: frame.buffer });
  }

  serverClose() {
    this.onclose?.({});
  }

  // Payload sizes of the audio events sent; 0 is the end-of-audio event.
  sentPayloadSizes() {
    return this.sent.map((frame) => decodeEventStreamMessages(frame)[0].payload.length);
  }
}

function transcriptEvent(id: string, transcript: string, partial = true) {
  return encodeEventStreamMessage(
    {
      ":message-type": "event",
      ":event-type": "TranscriptEvent",
      ":content-type": "application/json",
    },
    new TextEncoder().encode(
      JSON.stringify({
        Transcript: {
          Results: [
            { ResultId: id, IsPartial: partial, Alternatives: [{ Transcript: transcript, Items: [] }] },
          ],
        },
      }),
    ),
  );
}

function exception(name: string) {
  return encodeEventStreamMessage(
    { ":message-type": "exception", ":exception-type": name },
    new TextEncoder().encode(JSON.stringify({ Message: "nope" })),
  );
}

function setup() {
  const socket = new FakeSocket();
  const handlers = {
    onTranscript: vi.fn(),
    onError: vi.fn(),
    onFinished: vi.fn(),
  } satisfies TranscriptionHandlers;
  const createSocket = vi.fn(() => socket);
  const connection = connectTranscribeStream("wss://example.test/stream", handlers, createSocket);

  return { socket, handlers, connection, createSocket };
}

describe("connectTranscribeStream", () => {
  it("opens a binary socket to the signed URL", () => {
    const { socket, createSocket } = setup();

    expect(createSocket).toHaveBeenCalledWith("wss://example.test/stream");
    expect(socket.binaryType).toBe("arraybuffer");
  });

  it("queues audio until the socket opens, then sends it in order", () => {
    const { socket, connection } = setup();

    connection.sendAudio(new Uint8Array(4));
    connection.sendAudio(new Uint8Array(6));
    expect(socket.sent).toHaveLength(0);

    socket.open();
    connection.sendAudio(new Uint8Array(8));

    expect(socket.sentPayloadSizes()).toEqual([4, 6, 8]);
  });

  it("reports transcript updates", () => {
    const { socket, handlers } = setup();
    socket.open();

    socket.receive(transcriptEvent("r1", "Hello"));
    socket.receive(transcriptEvent("r1", "Hello there", false));

    expect(handlers.onTranscript).toHaveBeenCalledTimes(2);
    expect(transcriptText(handlers.onTranscript.mock.calls[1][0])).toBe("Hello there");
  });

  it("ends the audio on finish and reports when Transcribe closes the stream", () => {
    const { socket, connection, handlers } = setup();
    socket.open();
    connection.sendAudio(new Uint8Array(4));

    connection.finish();
    connection.sendAudio(new Uint8Array(4));
    socket.serverClose();

    expect(socket.sentPayloadSizes()).toEqual([4, 0]);
    expect(handlers.onFinished).toHaveBeenCalledTimes(1);
    expect(handlers.onError).not.toHaveBeenCalled();
  });

  it("sends queued audio and the end of audio when finished before opening", () => {
    const { socket, connection } = setup();

    connection.sendAudio(new Uint8Array(4));
    connection.finish();
    socket.open();

    expect(socket.sentPayloadSizes()).toEqual([4, 0]);
  });

  it("reports an unexpected close as a connection failure", () => {
    const { socket, handlers } = setup();

    socket.serverClose();

    expect(handlers.onError).toHaveBeenCalledWith({ kind: "connection", detail: "connect-failed" });
  });

  it("reports Transcribe exceptions and closes the socket", () => {
    const limited = setup();
    limited.socket.open();
    limited.socket.receive(exception("LimitExceededException"));

    expect(limited.handlers.onError).toHaveBeenCalledWith({
      kind: "limit",
      detail: "LimitExceededException",
    });
    expect(limited.socket.closed).toBe(true);

    const rejected = setup();
    rejected.socket.open();
    rejected.socket.receive(exception("BadRequestException"));

    expect(rejected.handlers.onError).toHaveBeenCalledWith({
      kind: "service",
      detail: "BadRequestException",
    });
  });

  it("treats unreadable data as a connection failure", () => {
    const { socket, handlers } = setup();
    socket.open();

    socket.receive(Uint8Array.from([1, 2, 3]));

    expect(handlers.onError).toHaveBeenCalledWith({ kind: "connection", detail: "invalid-data" });
  });

  it("runs no handlers after close", () => {
    const { socket, connection, handlers } = setup();
    socket.open();

    connection.close();
    socket.receive(transcriptEvent("r1", "late"));
    socket.serverClose();

    expect(socket.closed).toBe(true);
    expect(handlers.onTranscript).not.toHaveBeenCalled();
    expect(handlers.onError).not.toHaveBeenCalled();
    expect(handlers.onFinished).not.toHaveBeenCalled();
  });
});
