// Converts microphone audio (32-bit float samples at the device's rate,
// usually 44.1 or 48 kHz) to what Transcribe expects: 16-bit little-endian
// PCM, mono, at 16 kHz.
//
// The downsampler averages each output sample's span of input samples and
// carries the fractional position across chunks, so long answers don't
// drift and word timings stay accurate.
//
// No imports on purpose: this file also runs as-is in Node for the live check.

export const TRANSCRIBE_SAMPLE_RATE = 16000;

export type PcmEncoder = (samples: Float32Array) => Uint8Array;

export function createPcmEncoder(
  inputSampleRate: number,
  outputSampleRate = TRANSCRIBE_SAMPLE_RATE,
): PcmEncoder {
  if (!Number.isFinite(inputSampleRate) || inputSampleRate < outputSampleRate) {
    throw new Error(`Unsupported microphone sample rate: ${inputSampleRate}`);
  }

  const ratio = inputSampleRate / outputSampleRate;
  let pending = new Float32Array(0);
  // Where the next output sample starts, as a fractional index into pending.
  let position = 0;

  return (input) => {
    const samples = new Float32Array(pending.length + input.length);
    samples.set(pending, 0);
    samples.set(input, pending.length);

    const outputCount = Math.max(0, Math.floor((samples.length - position) / ratio));
    const output = new Uint8Array(outputCount * 2);
    const view = new DataView(output.buffer);

    for (let index = 0; index < outputCount; index += 1) {
      const from = Math.floor(position);
      const to = Math.max(from + 1, Math.floor(position + ratio));
      let sum = 0;

      for (let sample = from; sample < to; sample += 1) {
        sum += samples[sample];
      }

      const value = Math.max(-1, Math.min(1, sum / (to - from)));
      view.setInt16(index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
      position += ratio;
    }

    const consumed = Math.min(samples.length, Math.floor(position));
    pending = samples.slice(consumed);
    position -= consumed;

    return output;
  };
}
