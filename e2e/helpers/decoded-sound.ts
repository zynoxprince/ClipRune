import { execFileSync } from "node:child_process";

/** What is heard in a file: two channels at 48 kHz. */
export function decodeSound(file: string) {
  const { buffer, byteOffset, length } = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-f", "f32le", "-ac", "2", "-ar", "48000", "-"],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const samples = new Float32Array(
    buffer.slice(byteOffset, byteOffset + length),
  );
  return {
    seconds: samples.length / 2 / 48_000,
    /** How loud one pitch is on one side for a while, in decibels. */
    level(frequency: number, from: number, to: number, side = 0) {
      let [sine, cosine] = [0, 0];
      const [first, last] = [from, to].map((at) => Math.round(at * 48_000));
      for (let at = first; at < last; at++) {
        const angle = (2 * Math.PI * frequency * at) / 48_000;
        sine += samples[2 * at + side] * Math.sin(angle);
        cosine += samples[2 * at + side] * Math.cos(angle);
      }
      return 20 * Math.log10((2 * Math.hypot(sine, cosine)) / (last - first));
    },
    /** How loud everything is for a while, in decibels. */
    power(from: number, to: number, side = 0) {
      const [first, last] = [from, to].map((at) => Math.round(at * 48_000));
      let energy = 0;
      for (let at = first; at < last; at++)
        energy += samples[2 * at + side] ** 2;
      return 10 * Math.log10(energy / (last - first));
    },
  };
}
