import { describe, expect, it } from "vitest";
import type { AudioReader } from "@/lib/audio-reader";
import { createLimiter } from "@/lib/limiter";
import {
  finishedSound,
  mixAudio,
  MIX_RATE,
  type LoadedMusic,
} from "@/lib/mix-audio";
import { measureNoise } from "@/lib/noise-remover";
import { GAIN_STEP, type SoundMix } from "@/lib/sound-mix";
import * as noisy from "./fixtures/noisy-voice";

const CEILING = 10 ** (-1.5 / 20);
const constant = (value: number, seconds: number) =>
  new Float32Array(Math.round(seconds / GAIN_STEP) + 2).fill(value);
const mixOf = (
  duration: number,
  changes: Partial<SoundMix> = {},
): SoundMix => ({
  duration,
  voice: constant(1, duration),
  mono: false,
  limited: false,
  ...changes,
});
const tone = (
  frequency: number,
  level: number,
  frames: number,
  rate = MIX_RATE,
) =>
  Float32Array.from(
    { length: frames },
    (_, at) => level * Math.sin((2 * Math.PI * frequency * at) / rate),
  );
function reader(planes: Float32Array[], sampleRate = MIX_RATE): AudioReader {
  return {
    metadata: { sampleRate, numberOfChannels: planes.length },
    async decode(consume, { endTime = Infinity } = {}) {
      const end = Math.min(planes[0].length, Math.round(endTime * sampleRate));
      for (let at = 0; at < end; at += 1024) {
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
}
async function render(source: AudioReader) {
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
  return planes;
}
const peakOf = (samples: ArrayLike<number>) =>
  Array.from(samples).reduce(
    (peak, value) => Math.max(peak, Math.abs(value)),
    0,
  );

describe("a finished mix", () => {
  it("is as long as its clip and has the gain of every moment", async () => {
    const voice = new Float32Array(MIX_RATE).fill(0.5);
    const gains = Float32Array.from(
      { length: 1 / GAIN_STEP + 2 },
      (_, index) => index * GAIN_STEP,
    );
    const [samples] = await render(
      mixAudio(reader([voice]), mixOf(1, { voice: gains })),
    );
    expect(samples).toHaveLength(MIX_RATE);
    for (const time of [0, 0.123, 0.5, 0.987])
      expect(samples[Math.round(time * MIX_RATE)]).toBeCloseTo(0.5 * time, 4);
  });

  it("plays music under a voice, again and again without its silence", async () => {
    const track = Float32Array.from({ length: 1000 }, (_, at) =>
      at < 100 || at >= 900 ? 0.9 : at / 10_000,
    );
    const music: LoadedMusic = {
      planes: [track, track.map((value) => -value)],
      from: 100,
      to: 900,
      gain: 0.5,
    };
    const voice = new Float32Array(MIX_RATE / 10).fill(0.1);
    const [left, right] = await render(
      mixAudio(
        reader([voice]),
        mixOf(0.1, {
          music: {
            choice: { id: "a", name: "A" },
            start: 200 / MIX_RATE,
            gains: constant(0.2, 0.1),
          },
        }),
        music,
      ),
    );
    for (const frame of [0, 599, 600, 1400, 4799]) {
      const played = track[100 + ((frame + 200) % 800)] * 0.5 * 0.2;
      expect(left[frame]).toBeCloseTo(0.1 + played, 5);
      expect(right[frame]).toBeCloseTo(0.1 - played, 5);
    }
  });

  it("gives music to a video without sound", async () => {
    const music: LoadedMusic = {
      planes: [new Float32Array(500).fill(0.4)],
      from: 0,
      to: 500,
      gain: 1,
    };
    const [left, right] = await render(
      mixAudio(
        undefined,
        mixOf(0.5, {
          limited: true,
          music: {
            choice: { id: "a", name: "A" },
            start: 0,
            gains: constant(0.5, 0.5),
          },
        }),
        music,
      ),
    );
    expect(left).toHaveLength(MIX_RATE / 2);
    expect(right).toEqual(left);
    expect(left[1000]).toBeCloseTo(0.2, 5);
    expect(left[MIX_RATE / 2 - 1]).toBeCloseTo(0.2, 5);
  });

  it("puts a one-sided voice in the middle", async () => {
    const voice = new Float32Array(4800).fill(0.6);
    const [left, right] = await render(
      mixAudio(
        reader([voice, new Float32Array(4800)]),
        mixOf(0.1, { mono: true }),
      ),
    );
    expect(left[100]).toBeCloseTo(0.3, 5);
    expect(right).toEqual(left);
  });

  it("keeps sound from other sample rates in time", async () => {
    const rate = 44_100;
    const click = new Float32Array(rate);
    click[rate / 2] = 1;
    const [samples] = await render(
      mixAudio(reader([click], rate), mixOf(1, { limited: true })),
    );
    expect(samples).toHaveLength(MIX_RATE);
    const peak = peakOf(samples);
    expect(samples.findIndex((value) => Math.abs(value) === peak)).toBe(
      MIX_RATE / 2,
    );
  });

  it("does not change sound that is not too loud", async () => {
    const voice = tone(440, 0.7, MIX_RATE);
    const [samples] = await render(
      mixAudio(reader([voice]), mixOf(1, { limited: true })),
    );
    let largest = 0;
    for (const [at, value] of samples.entries())
      largest = Math.max(largest, Math.abs(value - voice[at]));
    expect(largest).toBeLessThan(1e-6);
  });

  it("catches peaks instead of clipping them", async () => {
    const voice = tone(200, 0.3, 2 * MIX_RATE);
    // A sudden shout in the middle, far beyond what a file can hold.
    for (let at = MIX_RATE; at < MIX_RATE + 4800; at++) voice[at] *= 10;
    const [samples] = await render(
      mixAudio(reader([voice]), mixOf(2, { limited: true })),
    );
    expect(samples).toHaveLength(2 * MIX_RATE);
    expect(peakOf(samples)).toBeLessThanOrEqual(CEILING + 1e-6);
    // Before it and a while after it, everything is as loud as ever.
    expect(peakOf(samples.slice(0, MIX_RATE - 400))).toBeCloseTo(0.3, 3);
    expect(peakOf(samples.slice(-MIX_RATE / 10))).toBeCloseTo(0.3, 2);
  });
});

describe("sound for a clip at another speed", () => {
  const passes = (samples: readonly number[]) =>
    samples.filter((value, at) => at && samples[at - 1] < 0 && value >= 0)
      .length;
  it("is shorter, and as high as before", async () => {
    // Recorded at another rate, with a part left out.
    const voice = tone(200, 0.5, 44_100 * 4, 44_100);
    const parts = [
      [0, 1],
      [2, 4],
    ] as const;
    const [heard] = await render(
      finishedSound(reader([voice], 44_100), parts, {}, 1.5)!,
    );
    expect(heard).toHaveLength(MIX_RATE * 2);
    expect(Math.abs(passes(heard) - 400)).toBeLessThanOrEqual(3);
  });
  it("has its gains at the right time, over music at its own speed", async () => {
    const seconds = 2;
    const gains = constant(1, seconds);
    // The second half of the finished clip is silent.
    gains.fill(0, 1 / GAIN_STEP + 1);
    const beat = tone(100, 0.25, MIX_RATE);
    const music = { planes: [beat, beat], from: 0, to: MIX_RATE, gain: 1 };
    const mix = mixOf(seconds, {
      voice: gains,
      music: {
        choice: { id: "song", name: "Song" },
        start: 0,
        gains: constant(1, seconds),
      },
    });
    const voice = new Float32Array(MIX_RATE * 4).fill(0.5);
    const [left] = await render(
      finishedSound(reader([voice]), [[0, 4]], { mix, music }, 2)!,
    );
    expect(left).toHaveLength(MIX_RATE * seconds);
    const without = left.map((value, at) => value - beat[at % MIX_RATE]);
    expect(without[MIX_RATE * 0.5]).toBeCloseTo(0.5, 3);
    expect(without[MIX_RATE * 0.99]).toBeCloseTo(0.5, 3);
    expect(without[MIX_RATE * 1.05]).toBeCloseTo(0, 3);
    expect(without[MIX_RATE * 1.9]).toBeCloseTo(0, 3);
  });
});

describe("a clip without its noise", () => {
  const clean = noisy.voice(4, { rests: [[1, 2]] });
  const sound = noisy.mixed(clean, noisy.noise(4, 0.004));
  const noise = measureNoise([sound], MIX_RATE);
  const loaded = { mix: mixOf(2, { noise: "remove", limited: true }), noise };

  it("keeps its voices, and their time", async () => {
    // A cut within the pause, and one at each end.
    const parts = [
      [0.5, 1.3],
      [1.6, 2.8],
    ] as const;
    const [heard] = await render(
      finishedSound(reader([sound]), parts, loaded)!,
    );
    expect(heard).toHaveLength(2 * MIX_RATE);
    const spoken = (from: number, to: number) => noisy.level(heard, from, to);
    expect(Math.abs(spoken(0, 0.5) - noisy.level(clean, 0.5, 1))).toBeLessThan(
      0.3,
    );
    expect(Math.abs(spoken(1.2, 2) - noisy.level(clean, 2, 2.8))).toBeLessThan(
      0.3,
    );
    expect(noisy.level(sound, 1.1, 1.3) - spoken(0.6, 0.8)).toBeGreaterThan(22);
    expect(noisy.level(sound, 1.6, 1.9) - spoken(0.8, 1.1)).toBeGreaterThan(22);
  });

  it("is quiet at another speed as well", async () => {
    const [heard] = await render(
      finishedSound(reader([sound]), [[0, 4]], loaded, 2)!,
    );
    expect(heard).toHaveLength(2 * MIX_RATE);
    expect(
      noisy.level(sound, 1.2, 1.8) - noisy.level(heard, 0.6, 0.9),
    ).toBeGreaterThan(20);
    expect(
      Math.abs(noisy.level(heard, 1.1, 1.9) - noisy.level(clean, 2.2, 3.8)),
    ).toBeLessThan(1);
  });
});

describe("the limiter", () => {
  it("never lets a peak through, whatever comes", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const rate of [8000, 48000]) {
      const limiter = createLimiter(2, rate);
      let peak = 0;
      for (let turn = 0; turn < 40; turn++) {
        const loud = random() < 0.3 ? 8 : 0.5;
        const planes = [0, 1].map(() =>
          Float32Array.from(
            { length: 1 + Math.floor(random() * 900) },
            () => 0,
          ),
        );
        planes[1] = new Float32Array(planes[0].length);
        for (const plane of planes)
          for (let at = 0; at < plane.length; at++)
            plane[at] = (random() * 2 - 1) * loud * (random() < 0.01 ? 4 : 1);
        limiter.process(planes);
        peak = Math.max(peak, ...planes.map(peakOf));
      }
      expect(peak).toBeLessThanOrEqual(CEILING + 1e-6);
      expect(peak).toBeGreaterThan(CEILING * 0.5);
    }
  });

  it("turns both sides down together", () => {
    const limiter = createLimiter(2, MIX_RATE);
    const planes = [
      new Float32Array(4000).fill(2),
      new Float32Array(4000).fill(0.2),
    ];
    limiter.process(planes);
    expect(planes[0][3000]).toBeCloseTo(CEILING, 4);
    expect(planes[1][3000]).toBeCloseTo(CEILING / 10, 4);
  });
});
