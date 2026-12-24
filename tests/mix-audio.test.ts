import { describe, expect, it } from "vitest";
import type { AudioReader } from "@/lib/audio-reader";
import { soundKey } from "@/lib/effect-sounds";
import { createLimiter } from "@/lib/limiter";
import {
  finishedSound,
  mixAudio,
  MIX_RATE,
  placedSounds,
  type LoadedMusic,
  type LoadedSounds,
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

describe("sounds over a clip", () => {
  /** A sound of two samples a peak, so that it is clear where it is. */
  const loaded: LoadedSounds = new Map([
    ["pop", { planes: [Float32Array.of(0.5, 0.25, 0.1)], lead: 0 }],
    [
      "whoosh",
      {
        planes: [
          Float32Array.from({ length: 4800 }, () => 0.2),
          Float32Array.from({ length: 4800 }, () => 0.1),
        ],
        lead: 0.05,
      },
    ],
  ]);
  const over = (
    list: NonNullable<SoundMix["sounds"]>["list"],
    seconds: number,
    gain = 1,
  ) => mixOf(seconds, { sounds: { list, gains: constant(gain, seconds) } });

  it("are heard at the very sample of their moment", async () => {
    const voice = new Float32Array(MIX_RATE).fill(0.1);
    const mix = over(
      [
        { sound: "pop", time: 0.2, gain: 1 },
        { sound: "pop", time: 0.6, gain: 0.5 },
      ],
      1,
      0.8,
    );
    const [left, right] = await render(
      mixAudio(reader([voice]), mix, undefined, loaded),
    );
    expect(left).toHaveLength(MIX_RATE);
    const added = left.map((value) => value - 0.1);
    const at = (time: number) =>
      added.slice(time * MIX_RATE - 1, time * MIX_RATE + 4);
    for (const [index, value] of [0, 0.4, 0.2, 0.08, 0].entries())
      expect(at(0.2)[index]).toBeCloseTo(value, 5);
    for (const [index, value] of [0, 0.2, 0.1, 0.04, 0].entries())
      expect(at(0.6)[index]).toBeCloseTo(value, 5);
    expect(added.filter((value) => Math.abs(value) > 1e-6)).toHaveLength(6);
    // One channel is heard on both sides.
    expect(right).toEqual(left);
  });

  it("have their peak at that moment, on the right side", async () => {
    const mix = over([{ sound: "whoosh", time: 0.5, gain: 1 }], 1);
    // Also over a video that has no sound of its own.
    const [left, right] = await render(
      finishedSound(undefined, [[0, 1]], { mix, sounds: loaded })!,
    );
    const heard = (samples: number[]) => [
      samples.findIndex((value) => value > 0) / MIX_RATE,
      (samples.findLastIndex((value) => value > 0) + 1) / MIX_RATE,
    ];
    expect(heard(left)).toEqual([0.45, 0.55]);
    expect(heard(right)).toEqual([0.45, 0.55]);
    expect(left[MIX_RATE / 2]).toBeCloseTo(0.2, 5);
    expect(right[MIX_RATE / 2]).toBeCloseTo(0.1, 5);
  });

  it("get quieter with the clip", async () => {
    const list = [0.2, 0.5, 0.8].map((time) => ({
      ...{ sound: "whoosh" as const, time, gain: 1 },
    }));
    const mix = over(list, 1);
    const { gains } = mix.sounds!;
    for (let index = 0; index < gains.length; index++)
      gains[index] = 1 - index / (gains.length - 1);
    const [left] = await render(mixAudio(undefined, mix, undefined, loaded));
    const at = (time: number) => left[Math.round(time * MIX_RATE)];
    for (const { time } of list)
      expect(at(time)).toBeCloseTo(0.2 * (1 - time), 2);
  });

  it("can have begun before the clip, and go on after it", async () => {
    const mix = over(
      [
        { sound: "whoosh", time: 0.02, gain: 1 },
        { sound: "whoosh", time: 0.98, gain: 1 },
      ],
      1,
    );
    const [left] = await render(mixAudio(undefined, mix, undefined, loaded));
    expect(left).toHaveLength(MIX_RATE);
    const heard = left.flatMap((value, index) => (value > 0 ? [index] : []));
    expect(heard[0]).toBe(0);
    expect(left.lastIndexOf(0) + 1).toBe(Math.round(0.93 * MIX_RATE));
    expect(left.indexOf(0)).toBe(Math.round(0.07 * MIX_RATE));
  });

  it("add up, also with music and faster voices", async () => {
    const beat = new Float32Array(MIX_RATE).fill(0.05);
    const music = { planes: [beat, beat], from: 0, to: MIX_RATE, gain: 1 };
    const mix = {
      ...over(
        [
          { sound: "whoosh", time: 0.5, gain: 1 },
          { sound: "whoosh", time: 0.55, gain: 1 },
        ],
        1,
      ),
      music: {
        ...{ choice: { id: "song", name: "Song" }, start: 0 },
        gains: constant(1, 1),
      },
    };
    const voice = new Float32Array(2 * MIX_RATE).fill(0.1);
    const [left] = await render(
      finishedSound(
        reader([voice]),
        [[0, 2]],
        { mix, music, sounds: loaded },
        2,
      )!,
    );
    expect(left).toHaveLength(MIX_RATE);
    const at = (time: number) => left[Math.round(time * MIX_RATE)];
    expect(at(0.4)).toBeCloseTo(0.15, 3);
    expect(at(0.47)).toBeCloseTo(0.35, 3);
    expect(at(0.52)).toBeCloseTo(0.55, 3);
    expect(at(0.58)).toBeCloseTo(0.35, 3);
    expect(at(0.7)).toBeCloseTo(0.15, 3);
  });

  it("last as long as they should, and then leave without a click", async () => {
    const mix = over(
      [
        { sound: "whoosh", time: 0.1, gain: 1, seconds: 0.05 },
        // One that is over sooner is not heard again.
        { sound: "whoosh", time: 0.6, gain: 1, seconds: 0.25 },
      ],
      1,
    );
    const [left] = await render(mixAudio(undefined, mix, undefined, loaded));
    const at = (time: number) => left[Math.round(time * MIX_RATE)];
    expect(at(0.04)).toBe(0);
    expect(at(0.08)).toBeCloseTo(0.2, 5);
    expect(at(0.0925)).toBeCloseTo(0.1, 2);
    expect(at(0.101)).toBe(0);
    expect(at(0.64)).toBeCloseTo(0.2, 5);
    expect(at(0.66)).toBe(0);
  });

  it("go on without a gap if they are of that kind", async () => {
    const mix = over([{ sound: "clock", time: 0.1, gain: 1, seconds: 0.5 }], 1);
    // Its end is still heard when it begins again.
    const plane = Float32Array.from({ length: 0.12 * MIX_RATE }, (_, at) =>
      at < 0.1 * MIX_RATE ? 0.3 : 0.1,
    );
    const clock = { planes: [plane], lead: 0, every: 0.1 };
    const [left] = await render(
      mixAudio(undefined, mix, undefined, new Map([["clock", clock]])),
    );
    const at = (time: number) => left[Math.round(time * MIX_RATE)];
    expect(at(0.09)).toBe(0);
    expect(at(0.15)).toBeCloseTo(0.3, 5);
    for (const time of [0.21, 0.31, 0.41, 0.51])
      expect(at(time)).toBeCloseTo(0.4, 5);
    expect(at(0.45)).toBeCloseTo(0.3, 5);
    expect(at(0.5925)).toBeCloseTo(0.15, 2);
    expect(at(0.601)).toBe(0);
  });

  it("can be the own ones of videos, which have to go along with them", async () => {
    const sound = {
      ...{ id: "film", name: "Bakery" },
      film: { from: 1, until: 9, seconds: 0.5 },
    };
    const planes = [new Float32Array(MIX_RATE / 2).fill(0.4)];
    const both = new Map([...loaded, [soundKey(sound), { planes, lead: 0 }]]);
    const mix = over(
      [
        { sound, time: 0.25, gain: 0.5 },
        { sound: "pop", time: 0.9, gain: 1 },
      ],
      1,
    );
    const [film, pop] = placedSounds(mix, both);
    expect(film.isSeen).toBe(true);
    expect(pop.isSeen).toBeUndefined();
    const voice = new Float32Array(MIX_RATE).fill(0.1);
    const [left] = await render(
      mixAudio(reader([voice]), mix, undefined, both),
    );
    const at = [0.24, 0.26, 0.74, 0.76].map((time) => left[time * MIX_RATE]);
    for (const [index, value] of [0.1, 0.3, 0.3, 0.1].entries())
      expect(at[index]).toBeCloseTo(value, 5);
    // One without a sound is not there, and changes nothing.
    expect(placedSounds(mix, loaded)).toHaveLength(1);
  });

  it("are nothing if they are not there", async () => {
    const mix = over([{ sound: "ding", time: 0.5, gain: 1 }], 1);
    expect(finishedSound(undefined, [[0, 1]], { mix, sounds: new Map() })).toBe(
      undefined,
    );
    const voice = new Float32Array(MIX_RATE).fill(0.1);
    const [left] = await render(
      mixAudio(reader([voice]), mix, undefined, loaded),
    );
    expect(Math.max(...left)).toBeCloseTo(0.1, 5);
  });
});

describe("a voice that is not heard for a while", () => {
  const voice = new Float32Array(2 * MIX_RATE).fill(0.4);
  const hidden = [
    [0.5, 0.7],
    [1.2, 1.4],
  ] as const;
  const at = (samples: number[], time: number) =>
    samples[Math.round(time * MIX_RATE)];
  it("is exactly silent then, and as loud as before next to that", async () => {
    const mix = mixOf(2, { hidden });
    const both = await render(mixAudio(reader([voice, voice]), mix));
    for (const samples of both) {
      const silent = samples.flatMap((value, index) =>
        value === 0 ? [index / MIX_RATE] : [],
      );
      expect(silent).toHaveLength(2 * (0.2 * MIX_RATE + 1));
      expect([silent[0], silent.at(-1)]).toEqual([0.5, 1.4]);
      // It leaves and comes back in a hundredth of a second, without a click.
      for (const [time, level] of [
        [0.48, 1],
        [0.4899, 1],
        [0.495, 0.5],
        [0.705, 0.5],
        [0.7101, 1],
        [1.195, 0.5],
        [1.9, 1],
      ])
        expect(at(samples, time)).toBeCloseTo(0.4 * level, 3);
      const steps = samples.slice(1).map((value, i) => value - samples[i]);
      expect(Math.max(...steps.map(Math.abs))).toBeLessThan(0.001);
    }
  });

  it("leaves everything else that is heard then", async () => {
    const beat = new Float32Array(MIX_RATE).fill(0.05);
    const music = { planes: [beat], from: 0, to: MIX_RATE, gain: 1 };
    const mix = mixOf(2, {
      hidden,
      music: {
        ...{ choice: { id: "song", name: "Song" }, start: 0 },
        gains: constant(1, 2),
      },
      sounds: {
        list: [{ sound: "beep", time: 0.5, seconds: 0.2, gain: 0.5 }],
        gains: constant(1, 2),
      },
    });
    const beep = { planes: [new Float32Array(MIX_RATE).fill(0.6)], lead: 0 };
    const sounds: LoadedSounds = new Map([["beep", beep]]);
    const [left] = await render(
      finishedSound(reader([voice]), [[0, 2]], { mix, music, sounds })!,
    );
    expect(at(left, 0.4)).toBeCloseTo(0.45, 5);
    expect(at(left, 0.6)).toBeCloseTo(0.35, 5);
    expect(at(left, 1)).toBeCloseTo(0.45, 5);
    expect(at(left, 1.3)).toBeCloseTo(0.05, 5);
  });

  it("can be silent from the first or to the last moment", async () => {
    const mix = mixOf(1, {
      hidden: [
        [0, 0.3],
        [0.8, 1],
      ],
    });
    const [left] = await render(
      finishedSound(reader([voice]), [[0, 1]], { mix })!,
    );
    expect(left).toHaveLength(MIX_RATE);
    expect(left.findIndex((value) => value !== 0)).toBe(0.3 * MIX_RATE + 1);
    expect(left.findLastIndex((value) => value !== 0)).toBe(0.8 * MIX_RATE - 1);
    expect(at(left, 0.5)).toBeCloseTo(0.4, 5);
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
