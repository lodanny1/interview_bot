import { describe, expect, it } from "vitest";

import {
  crc32,
  decodeEventStreamMessages,
  encodeAudioEvent,
  encodeEventStreamMessage,
  EventStreamError,
} from "../event-stream";

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const bytes = (value: string) => new TextEncoder().encode(value);

// A message with every header type, built by hand from the format spec.
function messageWithAllHeaderTypes(payload: Uint8Array): Uint8Array {
  const parts: number[] = [];
  const name = (value: string) => {
    const encoded = bytes(value);
    parts.push(encoded.length, ...encoded);
  };

  name("t");
  parts.push(0); // boolean true
  name("f");
  parts.push(1); // boolean false
  name("b");
  parts.push(2, 7); // byte
  name("s");
  parts.push(3, 0, 1); // short
  name("i");
  parts.push(4, 0, 0, 0, 1); // integer
  name("l");
  parts.push(5, 0, 0, 0, 0, 0, 0, 0, 1); // long
  name("raw");
  parts.push(6, 0, 2, 9, 9); // byte array
  name(":event-type");
  const value = bytes("TranscriptEvent");
  parts.push(7, 0, value.length, ...value); // string
  name("ts");
  parts.push(8, 0, 0, 0, 0, 0, 0, 0, 1); // timestamp
  name("id");
  parts.push(9, ...new Array(16).fill(1)); // UUID

  const headers = Uint8Array.from(parts);
  const total = 12 + headers.length + payload.length + 4;
  const message = new Uint8Array(total);
  const view = new DataView(message.buffer);

  view.setUint32(0, total);
  view.setUint32(4, headers.length);
  view.setUint32(8, crc32(message, 0, 8));
  message.set(headers, 12);
  message.set(payload, 12 + headers.length);
  view.setUint32(total - 4, crc32(message, 0, total - 4));

  return message;
}

describe("crc32", () => {
  it("matches the standard CRC-32 check value", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
  });
});

describe("event stream messages", () => {
  it("round-trips headers and payload", () => {
    const encoded = encodeEventStreamMessage(
      { ":message-type": "event", ":event-type": "TranscriptEvent" },
      bytes('{"ok":true}'),
    );

    const [message] = decodeEventStreamMessages(encoded);

    expect(message.headers).toEqual({
      ":message-type": "event",
      ":event-type": "TranscriptEvent",
    });
    expect(text(message.payload)).toBe('{"ok":true}');
  });

  it("writes the length prelude and checksums", () => {
    const encoded = encodeEventStreamMessage({ a: "b" }, bytes("xyz"));
    const view = new DataView(encoded.buffer);

    // 12 prelude + (1 + 1 + 1 + 2 + 1) header + 3 payload + 4 checksum
    expect(view.getUint32(0)).toBe(25);
    expect(view.getUint32(4)).toBe(6);
    expect(view.getUint32(8)).toBe(crc32(encoded, 0, 8));
    expect(view.getUint32(21)).toBe(crc32(encoded, 0, 21));
  });

  it("encodes audio as an AudioEvent, and an empty chunk as the end of audio", () => {
    const pcm = Uint8Array.from([1, 2, 3, 4]);
    const [audio] = decodeEventStreamMessages(encodeAudioEvent(pcm));
    const [end] = decodeEventStreamMessages(encodeAudioEvent(new Uint8Array(0)));

    expect(audio.headers).toEqual({
      ":content-type": "application/octet-stream",
      ":event-type": "AudioEvent",
      ":message-type": "event",
    });
    expect([...audio.payload]).toEqual([1, 2, 3, 4]);
    expect(end.payload.length).toBe(0);
  });

  it("reads past every header type and keeps the string ones", () => {
    const [message] = decodeEventStreamMessages(messageWithAllHeaderTypes(bytes("{}")));

    expect(message.headers).toEqual({ ":event-type": "TranscriptEvent" });
    expect(text(message.payload)).toBe("{}");
  });

  it("decodes several messages in one chunk", () => {
    const first = encodeEventStreamMessage({ n: "1" }, bytes("a"));
    const second = encodeEventStreamMessage({ n: "2" }, bytes("b"));
    const chunk = new Uint8Array(first.length + second.length);
    chunk.set(first, 0);
    chunk.set(second, first.length);

    const messages = decodeEventStreamMessages(chunk.buffer);

    expect(messages.map((message) => message.headers.n)).toEqual(["1", "2"]);
  });

  it("rejects corrupted, truncated and oversized messages", () => {
    const encoded = encodeEventStreamMessage({ a: "b" }, bytes("payload"));

    const corrupted = encoded.slice();
    corrupted[encoded.length - 6] ^= 0xff;
    expect(() => decodeEventStreamMessages(corrupted)).toThrow(/checksum/);

    const badPrelude = encoded.slice();
    badPrelude[5] ^= 0x01;
    expect(() => decodeEventStreamMessages(badPrelude)).toThrow(EventStreamError);

    expect(() => decodeEventStreamMessages(encoded.slice(0, 10))).toThrow(/truncated/);
    expect(() => decodeEventStreamMessages(encoded.slice(0, encoded.length - 1))).toThrow(
      /length/,
    );
  });
});
