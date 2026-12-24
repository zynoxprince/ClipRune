import { SOUND_RATE } from "./waveform";

/**
 * Lets one band of a sound at `SOUND_RATE` through, piece by piece, and weakens
 * the rest by 12 dB for every octave.
 */
export function createBandPass(low: number, high: number) {
  const angle = (2 * Math.PI * Math.sqrt(low * high)) / SOUND_RATE;
  const width = (Math.log(high / low) / 2) * (angle / Math.sin(angle));
  const alpha = Math.sin(angle) * Math.sinh(width);
  const factors = [
    alpha / (1 + alpha),
    (-2 * Math.cos(angle)) / (1 + alpha),
    (1 - alpha) / (1 + alpha),
  ] as const;
  /** What two filters in a row remember of the last samples. */
  const memory = new Float64Array(6);

  return (samples: Float32Array, passed: Float32Array | Float64Array) => {
    const [gain, first, second] = factors;
    let x1 = memory[0];
    let x2 = memory[1];
    let y1 = memory[2];
    let y2 = memory[3];
    let z1 = memory[4];
    let z2 = memory[5];
    for (let index = 0; index < samples.length; index++) {
      const x = samples[index];
      const y = gain * (x - x2) - first * y1 - second * y2;
      const z = gain * (y - y2) - first * z1 - second * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      passed[index] = z;
    }
    memory.set([x1, x2, y1, y2, z1, z2]);
  };
}
