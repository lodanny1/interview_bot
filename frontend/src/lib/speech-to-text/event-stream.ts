// AWS event stream framing (application/vnd.amazon.eventstream): the binary
// format Amazon Transcribe streaming uses on its WebSocket, in both
// directions.
//
// Message layout (integers are big-endian):
//   total length (4) | headers length (4) | prelude CRC32 (4)
//   headers | payload | message CRC32 (4)
// Header: name length (1) | name | value type (1) | value
//
// Only string headers (type 7) are written. All header types are read, and
// only string values are kept.
//
// No imports on purpose: this file also runs as-is in Node for the live check.

export interface EventStreamMessage {
  headers: Record<string, string>;
  payload: Uint8Array;
}

export class EventStreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventStreamError";
  }
}

const PRELUDE_LENGTH = 12;
const CHECKSUM_LENGTH = 4;
const MIN_MESSAGE_LENGTH = PRELUDE_LENGTH + CHECKSUM_LENGTH;
const STRING_TYPE = 7;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let crcTable: Uint32Array | null = null;

// CRC-32 (IEEE 802.3), the checksum the event stream format uses.
export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);

    for (let n = 0; n < 256; n += 1) {
      let c = n;

      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }

      crcTable[n] = c >>> 0;
    }
  }

  let crc = 0xffffffff;

  for (let index = start; index < end; index += 1) {
    crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

export function encodeEventStreamMessage(
  headers: Record<string, string>,
  payload: Uint8Array,
): Uint8Array {
  const encodedHeaders = Object.entries(headers).map(([name, value]) => {
    const nameBytes = textEncoder.encode(name);
    const valueBytes = textEncoder.encode(value);

    if (nameBytes.length > 255) {
      throw new EventStreamError(`Header name is too long: ${name}`);
    }

    if (valueBytes.length > 0xffff) {
      throw new EventStreamError(`Header value is too long: ${name}`);
    }

    const header = new Uint8Array(1 + nameBytes.length + 1 + 2 + valueBytes.length);
    const view = new DataView(header.buffer);
    let offset = 0;

    header[offset] = nameBytes.length;
    offset += 1;
    header.set(nameBytes, offset);
    offset += nameBytes.length;
    header[offset] = STRING_TYPE;
    offset += 1;
    view.setUint16(offset, valueBytes.length);
    offset += 2;
    header.set(valueBytes, offset);

    return header;
  });

  const headersLength = encodedHeaders.reduce((sum, header) => sum + header.length, 0);
  const totalLength = PRELUDE_LENGTH + headersLength + payload.length + CHECKSUM_LENGTH;
  const message = new Uint8Array(totalLength);
  const view = new DataView(message.buffer);

  view.setUint32(0, totalLength);
  view.setUint32(4, headersLength);
  view.setUint32(8, crc32(message, 0, 8));

  let offset = PRELUDE_LENGTH;

  for (const header of encodedHeaders) {
    message.set(header, offset);
    offset += header.length;
  }

  message.set(payload, offset);
  offset += payload.length;
  view.setUint32(offset, crc32(message, 0, offset));

  return message;
}

function readHeaders(bytes: Uint8Array, start: number, end: number): Record<string, string> {
  const headers: Record<string, string> = {};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = start;

  while (offset < end) {
    const nameLength = bytes[offset];
    offset += 1;
    const name = textDecoder.decode(bytes.subarray(offset, offset + nameLength));
    offset += nameLength;
    const type = bytes[offset];
    offset += 1;

    switch (type) {
      case 0: // boolean true
      case 1: // boolean false
        break;
      case 2: // byte
        offset += 1;
        break;
      case 3: // short
        offset += 2;
        break;
      case 4: // integer
        offset += 4;
        break;
      case 5: // long
      case 8: // timestamp
        offset += 8;
        break;
      case 6: // byte array
      case STRING_TYPE: {
        const length = view.getUint16(offset);
        offset += 2;

        if (type === STRING_TYPE) {
          headers[name] = textDecoder.decode(bytes.subarray(offset, offset + length));
        }

        offset += length;
        break;
      }
      case 9: // UUID
        offset += 16;
        break;
      default:
        throw new EventStreamError(`Unknown header type ${type}`);
    }

    if (offset > end) {
      throw new EventStreamError("Header runs past the header section");
    }
  }

  return headers;
}

// Decodes every message in a chunk. Transcribe sends one message per
// WebSocket frame, but several back to back are handled too.
export function decodeEventStreamMessages(data: ArrayBuffer | Uint8Array): EventStreamMessage[] {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const messages: EventStreamMessage[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    if (bytes.length - offset < MIN_MESSAGE_LENGTH) {
      throw new EventStreamError("Message is truncated");
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.length - offset);
    const totalLength = view.getUint32(0);
    const headersLength = view.getUint32(4);

    if (
      totalLength < MIN_MESSAGE_LENGTH ||
      totalLength > bytes.length - offset ||
      headersLength > totalLength - MIN_MESSAGE_LENGTH
    ) {
      throw new EventStreamError("Message length is invalid");
    }

    if (view.getUint32(8) !== crc32(bytes, offset, offset + 8)) {
      throw new EventStreamError("Prelude checksum does not match");
    }

    const end = offset + totalLength;

    if (view.getUint32(totalLength - CHECKSUM_LENGTH) !== crc32(bytes, offset, end - CHECKSUM_LENGTH)) {
      throw new EventStreamError("Message checksum does not match");
    }

    const headersStart = offset + PRELUDE_LENGTH;
    const payloadStart = headersStart + headersLength;

    messages.push({
      headers: readHeaders(bytes, headersStart, payloadStart),
      payload: bytes.slice(payloadStart, end - CHECKSUM_LENGTH),
    });

    offset = end;
  }

  return messages;
}

const AUDIO_EVENT_HEADERS = {
  ":content-type": "application/octet-stream",
  ":event-type": "AudioEvent",
  ":message-type": "event",
};

// One chunk of 16-bit PCM audio for Transcribe. An empty chunk tells
// Transcribe the audio has ended: it sends its last results and closes.
export function encodeAudioEvent(pcm: Uint8Array): Uint8Array {
  return encodeEventStreamMessage(AUDIO_EVENT_HEADERS, pcm);
}
