import { describe, expect, it } from "vitest";
import type { Fit } from "../src/lib/sound-fit";
import { createTinyWave } from "../src/lib/tiny-wave";
import { createWaveFit } from "../src/lib/wave-fit";
import { SOUND_RATE } from "../src/lib/waveform";
import { between, byClock, fromAfar, talk } from "./fixtures/made-up-talk";
import { mixed, noise } from "./fixtures/noisy-voice";

const waveOf = (sound: Float32Array) => {
  const wave = createTinyWave(sound.length / SOUND_RATE);
  wave.add(sound);
  return wave.finish();
};
/** Asks for a place where all of a video may be in a recording. */
const asked = (
  video: Float32Array,
  recording: Float32Array,
  from: number,
  pace = 1,
) =>
  createWaveFit(
    waveOf(video),
    waveOf(recording),
  )({ start: 0, end: video.length / SOUND_RATE, from, pace });
const placeAt = ({ start, from, pace }: Fit, time: number) =>
  from + (time - start) * pace;
const hiss = (seconds: number, level: number, seed: number) =>
  noise(seconds, level, { rate: SOUND_RATE, seed });

const scene = talk(60, 3);
/** Nobody hears a tenth of a thousandth, but this is how good it is. */
const EXACT = 0.0002;

describe("the place of a sound in another one", () => {
  it("is known very exactly, with a clock of its own", () => {
    const pace = 1.00015;
    const recording = byClock(scene, { from: 4.7, pace, seconds: 55 });
    const video = fromAfar(between(scene, 10, 50));
    // Something that gets louder tells it to a few hundredths.
    for (const off of [-0.025, -0.01, 0, 0.012]) {
      const clear = asked(video, recording, 5.3 * pace + off);
      expect(clear?.height).toBeGreaterThan(15);
      expect(clear?.fit).toMatchObject({ start: 0, end: 40 });
      for (const time of [0, 20, 40])
        expect(
          Math.abs(placeAt(clear!.fit, time) - (5.3 + time) * pace),
        ).toBeLessThan(EXACT);
    }
  });

  it("is known for a stretch in the middle, too", () => {
    const fit = createWaveFit(waveOf(scene), waveOf(between(scene, 8, 40)));
    const clear = fit({ start: 12.34, end: 30, from: 4.35, pace: 1 });
    expect(clear?.fit).toMatchObject({ start: 12.34, end: 30 });
    expect(Math.abs(clear!.fit.from - 4.34)).toBeLessThan(EXACT);
    expect(Math.abs(clear!.fit.pace - 1)).toBeLessThan(0.00001);
  });

  it("is the same for microphones that hear upside down", () => {
    const upsideDown = scene.map((value) => -value);
    const clear = asked(fromAfar(between(scene, 10, 30)), upsideDown, 10);
    expect(Math.abs(clear!.fit.from - 10)).toBeLessThan(EXACT);
  });

  it("is the same if a table throws the sound back", () => {
    // Two milliseconds later, and nearly as loud
    const later = 0.002;
    const back = between(scene, 10 - later, 30 - later);
    const video = between(scene, 10, 30).map(
      (value, at) => value + 0.95 * back[at],
    );
    const clear = asked(video, scene, 10.004);
    expect(clear!.fit.from).toBeGreaterThan(10 - later - EXACT);
    expect(clear!.fit.from).toBeLessThan(10 + EXACT);
  });

  it("may be before a recording begins, or behind its end", () => {
    const recording = between(scene, 15, 40);
    const clear = asked(between(scene, 10, 50), recording, -5.01);
    expect(Math.abs(clear!.fit.from + 5)).toBeLessThan(EXACT);
  });

  it("is looked for all the way through hours of it", () => {
    // A clock is nearly right for minutes, and a tenth off behind an hour.
    const long = hiss(500, 0.05, 1);
    const pace = 1.00012;
    const recording = byClock(long, { pace, seconds: 500 });
    const video = mixed(long, hiss(500, 0.05, 9_001));
    const clear = asked(video, recording, 0.003, 1.00005);
    for (const time of [0, 250, 499])
      expect(Math.abs(placeAt(clear!.fit, time) - time * pace)).toBeLessThan(
        EXACT,
      );
    // For the first minutes, something loud was right next to the camera.
    video.set(hiss(200, 0.5, 100_003));
    const later = asked(video, recording, 0.003, 1.00005);
    for (const time of [250, 499])
      expect(Math.abs(placeAt(later!.fit, time) - time * pace)).toBeLessThan(
        EXACT,
      );
  });
});

describe("places that nobody can be sure of", () => {
  it("are those of other sounds", () => {
    const video = fromAfar(talk(12, 40));
    for (const from of [0, 11, 23.4, 40])
      expect(asked(video, scene, from)).toBeUndefined();
  });

  it("are those where only one of both is heard", () => {
    // What a computer calls zero after some sums is no sound.
    const gaps = scene.map((value, at) =>
      at % (4 * SOUND_RATE) < 2 * SOUND_RATE ? value : 0,
    );
    const others = talk(60, 40).map((value, at) =>
      at % (4 * SOUND_RATE) < 2 * SOUND_RATE ? 0 : value,
    );
    for (const from of [0, 10, 17.3])
      expect(asked(between(gaps, 0, 30), others, from)).toBeUndefined();
    const silence = new Float32Array(30 * SOUND_RATE);
    expect(asked(between(scene, 0, 30), silence, 0)).toBeUndefined();
    expect(asked(silence, scene, 0)).toBeUndefined();
  });

  it("are further away than two clocks ever get", () => {
    const recording = byClock(scene, { pace: 1.002, seconds: 60 });
    expect(asked(between(scene, 0, 50), recording, 0)).toBeUndefined();
    expect(asked(between(scene, 10, 30), scene, 10.06)).toBeUndefined();
  });

  it("are many in a tone that does not change", () => {
    const tones = Float32Array.from({ length: 20 * SOUND_RATE }, (_, at) =>
      [3, 4, 5, 6, 7].reduce(
        (sum, tone) =>
          sum + 0.05 * Math.sin((2 * Math.PI * 125 * tone * at) / SOUND_RATE),
        0,
      ),
    );
    const [video, recording] = [1, 9_001].map((seed) =>
      mixed(tones, hiss(20, 0.005, seed)),
    );
    expect(asked(between(video, 0, 10), recording, 5)).toBeUndefined();
  });

  it("have only a single moment in common", () => {
    const clap = hiss(0.06, 0.8, 77);
    const [video, recording] = [1, 9_001].map((seed) => {
      const sound = hiss(20, 0.004, seed);
      sound.set(clap, 7 * SOUND_RATE);
      return sound;
    });
    expect(asked(video, recording, 0)).toBeUndefined();
    // With another one somewhere else, it is the same place.
    for (const sound of [video, recording]) sound.set(clap, 14 * SOUND_RATE);
    for (const sound of [video, recording])
      sound.set(hiss(0.06, 0.8, 78_001), 11 * SOUND_RATE);
    expect(asked(video, recording, 0)?.fit.from).toBeCloseTo(0, 3);
    // Half a second is a single moment as well, and less is not even that.
    for (const until of [10.6, 10.3])
      expect(asked(between(scene, 10, until), scene, 10)).toBeUndefined();
  });
});
