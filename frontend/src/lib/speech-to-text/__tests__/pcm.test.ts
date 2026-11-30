import { describe, expect, it } from "vitest";

import { createPcmEncoder } from "../pcm";

function samplesOf(pcm: Uint8Array): number[] {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return Array.from({ length: pcm.length / 2 }, (_, index) => view.getInt16(index * 2, true));
}

describe("createPcmEncoder", () => {
  it("averages 48 kHz down to 16 kHz little-endian 16-bit samples", () => {
    const encode = createPcmEncoder(48000);
    const pcm = encode(Float32Array.from([0.5, 0.5, 0.5, -1, -1, -1, 0, 0.3, 0.6]));

    expect(samplesOf(pcm)).toEqual([
      Math.trunc(0.5 * 0x7fff),
      -0x8000,
      Math.trunc(0.3 * 0x7fff),
    ]);
  });

  it("clamps samples outside -1..1", () => {
    const encode = createPcmEncoder(16000);

    expect(samplesOf(encode(Float32Array.from([2, -3])))).toEqual([0x7fff, -0x8000]);
  });

  it("carries leftover samples into the next chunk", () => {
    const encode = createPcmEncoder(48000);

    expect(encode(new Float32Array(2).fill(0.25)).length).toBe(0);
    expect(samplesOf(encode(new Float32Array(1).fill(0.25)))).toEqual([
      Math.trunc(0.25 * 0x7fff),
    ]);
  });

  it("doesn't drift over a long answer at 44.1 kHz", () => {
    const encode = createPcmEncoder(44100);
    let outputSamples = 0;

    // Two minutes of audio in 128-sample worklet-sized chunks.
    const chunks = Math.floor((44100 * 120) / 128);

    for (let index = 0; index < chunks; index += 1) {
      outputSamples += encode(new Float32Array(128)).length / 2;
    }

    const expected = (chunks * 128 * 16000) / 44100;
    expect(Math.abs(outputSamples - expected)).toBeLessThanOrEqual(1);
  });

  it("rejects sample rates below 16 kHz", () => {
    expect(() => createPcmEncoder(8000)).toThrow(/sample rate/);
  });
});
