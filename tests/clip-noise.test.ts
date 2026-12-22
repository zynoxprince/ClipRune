import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ openSound: vi.fn(), dispose: vi.fn() }));
vi.mock("@/lib/open-sound", () => ({ openSound: state.openSound }));

import type { AudioReader } from "@/lib/audio-reader";
import { cleanAudio } from "@/lib/clean-audio";
import { noiseOfClip, noiseUnder } from "@/lib/clip-noise";
import { atMixRate } from "@/lib/mix-audio";
import { measureNoise } from "@/lib/noise-remover";
import { level, noise, RATE } from "./fixtures/noisy-voice";

/** Remembers which stretches somebody wanted to hear. */
function reader(planes: Float32Array[], sampleRate = RATE) {
  const heard: [number, number][] = [];
  const source: AudioReader = {
    metadata: { sampleRate, numberOfChannels: planes.length },
    async decode(consume, { startTime = 0, endTime = Infinity } = {}) {
      heard.push([startTime, endTime]);
      const end = Math.min(planes[0].length, Math.round(endTime * sampleRate));
      const start = Math.floor((startTime * sampleRate) / 1024) * 1024;
      for (let at = start; at < end; at += 1024) {
        const part = planes.map((plane) =>
          plane.subarray(at, Math.min(end, at + 1024)),
        );
        await consume({
          startFrame: at,
          sampleRate,
          numberOfChannels: planes.length,
          numberOfFrames: part[0].length,
          planes: part,
        });
      }
    },
  };
  return { source, heard };
}
const clip = (start: number, end: number, cuts: [number, number][] = []) => ({
  start,
  end,
  cuts: cuts.map(([start, end]) => ({ start, end, kind: "manual" as const })),
});
const options = () => ({ duration: 60, signal: new AbortController().signal });
/** Loud first, then quiet noise. */
const sound = noise(20, 0.004);
sound.set(noise(8, 0.2, { seed: 7 }));

beforeEach(() => {
  vi.clearAllMocks();
  state.openSound.mockImplementation(async () => ({
    kind: "native",
    reader: reader([sound]).source,
    dispose: state.dispose,
  }));
});

describe("the noise under a clip", () => {
  it("is measured where the clip starts, without what was cut", async () => {
    const { source, heard } = reader([sound]);
    const found = await noiseUnder(source, [
      [6, 7],
      [10, 11],
      [12, 18],
    ]);
    const kept = Float32Array.from([
      ...sound.subarray(6 * RATE, 7 * RATE),
      ...sound.subarray(10 * RATE, 14 * RATE),
    ]);
    expect(found!.sampleRate).toBe(RATE);
    expect(found!.powers).toHaveLength(
      measureNoise([kept.subarray(0, 4 * RATE)], RATE)!.powers.length,
    );
    // Four seconds of the clip are enough.
    expect(Math.max(...heard.map(([, end]) => end))).toBeLessThanOrEqual(14.1);
  });

  it("fits a finished clip at another sample rate", async () => {
    const recorded = noise(5, 0.02, { rate: 44_100 });
    const { source } = reader([recorded], 44_100);
    const found = await noiseUnder(source, [[0, 5]]);
    expect(found!.sampleRate).toBe(RATE);
    // It is gone from the first moment on.
    const heard: number[] = [];
    await cleanAudio(atMixRate(source), { least: 0.06, noise: found }).decode(
      ({ planes: [plane] }) => void heard.push(...plane),
    );
    expect(heard).toHaveLength(5 * RATE);
    expect(
      level(recorded, 0, 0.5, 44_100) - level(heard, 0, 0.5),
    ).toBeGreaterThan(22);
  });

  it("is measured once for all shapes and previews of a clip", async () => {
    const source = new Blob(["video"]);
    const first = await noiseOfClip(source, clip(10, 18), options());
    expect(first).toBeDefined();
    // Whatever changes after the first seconds does not matter.
    expect(await noiseOfClip(source, clip(10, 20), options())).toBe(first);
    expect(state.openSound).toHaveBeenCalledOnce();
    expect(state.dispose).toHaveBeenCalledOnce();
    await noiseOfClip(source, clip(11, 20), options());
    await noiseOfClip(source, clip(10, 20, [[11, 12]]), options());
    await noiseOfClip(new Blob(["other"]), clip(10, 20), options());
    expect(state.openSound).toHaveBeenCalledTimes(4);
  });

  it("is unknown for a file that cannot be read, or without a clip", async () => {
    state.openSound.mockRejectedValue(new Error("Unsupported"));
    expect(
      await noiseOfClip(new Blob(["video"]), clip(0, 5), options()),
    ).toBeUndefined();
    state.openSound.mockClear();
    expect(
      await noiseOfClip(new Blob(["video"]), clip(0, 5, [[0, 5]]), options()),
    ).toBeUndefined();
    expect(state.openSound).not.toHaveBeenCalled();
  });

  it("is asked for again after somebody cancelled", async () => {
    const source = new Blob(["video"]);
    const controller = new AbortController();
    state.openSound.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("Stopped");
    });
    await expect(
      noiseOfClip(source, clip(10, 15), {
        duration: 60,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await noiseOfClip(source, clip(10, 15), options())).toBeDefined();
  });
});
