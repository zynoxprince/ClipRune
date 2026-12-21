import { describe, expect, it } from "vitest";
import { createQuietDetector, type QuietRange } from "@/lib/quiet";
import { createSoundProfile, profileSound } from "@/lib/waveform";

const RATE = 16_000;
/** Repeatable noise, so that every run hears the same recording. */
function noise(seed = 1) {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return (state / 2_147_483_647) * 2 - 1;
  };
}
/** Speech-like bursts of sound at the given times, over some background. */
function recording(
  seconds: number,
  spoken: readonly QuietRange[],
  { background = 0, offset = 0 } = {},
) {
  const random = noise();
  return Float32Array.from({ length: seconds * RATE }, (_, frame) => {
    const time = frame / RATE;
    const talking = spoken.some(([from, to]) => time >= from && time < to);
    const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * time);
    const voice = talking
      ? 0.3 * syllable * Math.sin(2 * Math.PI * 180 * time)
      : 0;
    return voice + background * random() + offset;
  });
}
function hear(samples: Float32Array, chunk = 4096) {
  const detector = createQuietDetector(RATE);
  for (let start = 0; start < samples.length; start += chunk)
    detector.add(samples.subarray(start, start + chunk));
  return detector.finish();
}
const talk: QuietRange[] = [
  [1, 3],
  [3.2, 5],
  [5.9, 8],
  [10, 12],
];
const silences: QuietRange[] = [
  [0, 1],
  [5, 5.9],
  [8, 10],
  [12, 13],
];

describe("hearing silence", () => {
  it.each([
    ["a clean recording", {}],
    ["steady room noise", { background: 0.01 }],
    ["a noisy room", { background: 0.04 }],
    ["a microphone with an offset", { offset: 0.2 }],
  ])("finds the pauses in %s", (_, options) => {
    const quiet = hear(recording(13, talk, options));
    expect(quiet).toHaveLength(silences.length);
    quiet.forEach(([from, to], index) => {
      expect(Math.abs(from - silences[index][0])).toBeLessThan(0.15);
      expect(Math.abs(to - silences[index][1])).toBeLessThan(0.15);
    });
  });

  it("hears the same however the audio is divided", () => {
    const samples = recording(13, talk, { background: 0.01 });
    const whole = hear(samples, samples.length);
    for (const chunk of [1, 319, 5000]) {
      const part = chunk === 1 ? samples.subarray(0, RATE * 7) : samples;
      expect(hear(part, chunk)).toEqual(
        part === samples ? whole : hear(part, part.length),
      );
    }
  });

  it("finds nothing in constant sound or no sound at all", () => {
    const hum = recording(10, [[0, 10]]).map((value) => value * 0.2 + 0.1);
    const steady = Float32Array.from(
      { length: RATE * 10 },
      (_, frame) => 0.2 * Math.sin(frame / 7),
    );
    expect(hear(hum)).toEqual([]);
    expect(hear(steady)).toEqual([]);
    expect(hear(new Float32Array(RATE * 5))).toEqual([]);
    expect(hear(new Float32Array(0))).toEqual([]);
    expect(hear(new Float32Array(10).fill(NaN))).toEqual([]);
  });

  it("is not fooled by a click in the middle of a silence", () => {
    const samples = recording(13, talk);
    samples.fill(0.5, 9 * RATE, 9 * RATE + 200);
    expect(hear(samples)).toEqual(hear(recording(13, talk)));
  });

  it("comes with the waveform, streamed or not", () => {
    const samples = recording(13, talk);
    const profile = createSoundProfile(samples.length);
    for (let start = 0; start < samples.length; start += RATE)
      profile.add(samples.subarray(start, start + RATE), start);
    const streamed = profile.finish();
    expect(streamed).toEqual(profileSound(samples));
    expect(streamed.peaks).toHaveLength(1200);
    expect(streamed.quiet).toEqual(hear(samples));
  });

  it("gives long recordings a more detailed waveform", () => {
    expect(profileSound(new Float32Array(RATE * 900)).peaks).toHaveLength(1800);
  });
});
