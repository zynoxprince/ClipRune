import { describe, expect, it } from "vitest";
import type { AudioReader } from "@/lib/audio-reader";
import { cleanAudio } from "@/lib/clean-audio";
import { measureNoise } from "@/lib/noise-remover";
import {
  difference,
  level,
  mixed,
  noise,
  RATE,
  voice,
} from "./fixtures/noisy-voice";

function reader(planes: Float32Array[], piece = 4096): AudioReader {
  return {
    metadata: { sampleRate: RATE, numberOfChannels: planes.length },
    async decode(consume) {
      for (let at = 0; at < planes[0].length; at += piece) {
        const part = planes.map((plane) => plane.subarray(at, at + piece));
        await consume({
          startFrame: at,
          sampleRate: RATE,
          numberOfChannels: planes.length,
          numberOfFrames: part[0].length,
          planes: part,
        });
      }
    },
  };
}
async function read(source: AudioReader) {
  const planes = Array.from(
    { length: source.metadata.numberOfChannels },
    () => [] as number[],
  );
  let frames = 0;
  await source.decode((chunk) => {
    // The encoder relies on dense chunks of a bounded size.
    expect(chunk.startFrame).toBe(frames);
    expect(chunk.numberOfFrames).toBeGreaterThan(0);
    expect(chunk.numberOfFrames).toBeLessThanOrEqual(4096);
    frames += chunk.numberOfFrames;
    for (const [side, plane] of chunk.planes.entries()) {
      expect(plane).toHaveLength(chunk.numberOfFrames);
      planes[side].push(...plane);
    }
  });
  return planes.map((plane) => Float32Array.from(plane));
}

const clean = voice(3, { rests: [[1, 2]] });
const noisy = mixed(clean, noise(3, 0.004));
const settings = { least: 0.06, noise: measureNoise([noisy], RATE) };

describe("cleaning the sound of an export", () => {
  it("keeps every moment in its place, to the end", async () => {
    const [heard] = await read(cleanAudio(reader([noisy]), settings));
    expect(heard).toHaveLength(noisy.length);
    const wrong = difference(heard, clean);
    for (const [from, to] of [
      [0, 1],
      [2, 3],
      [2.96, 3],
    ])
      expect(level(wrong, from, to)).toBeLessThan(level(clean, from, to) - 25);
    expect(level(noisy, 1.3, 1.95) - level(heard, 1.3, 1.95)).toBeGreaterThan(
      22,
    );
  });

  it("does not change what others handed over", async () => {
    const own = noisy.slice();
    await read(cleanAudio(reader([own, own]), settings));
    expect(own.every((value, at) => value === noisy[at])).toBe(true);
  });

  it.each([1, 100, 2048, 5000])(
    "returns %i frames for as many",
    async (count) => {
      const part = noisy.slice(0, count);
      const [left, right] = await read(
        cleanAudio(reader([part, part], 1000), settings),
      );
      expect(left).toHaveLength(count);
      expect(right).toEqual(left);
    },
  );

  it("has nothing to say about nothing", async () => {
    const [heard] = await read(
      cleanAudio(reader([new Float32Array()]), settings),
    );
    expect(heard).toHaveLength(0);
  });

  it("passes on what goes wrong", async () => {
    const broken: AudioReader = {
      ...reader([noisy]),
      decode: async () => {
        throw new Error("The file ends here.");
      },
    };
    await expect(read(cleanAudio(broken, settings))).rejects.toThrow(
      "The file ends here.",
    );
  });
});
