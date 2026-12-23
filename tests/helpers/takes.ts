import { MIX_RATE } from "../../src/lib/mix-audio";
import type { Range } from "../../src/lib/sound-mix";
import { placePhrases, type VoiceTake } from "../../src/lib/voice-takes";

/** Somebody who says something at these times of a take: a steady tone. */
export function takeOf(
  speech: readonly Range[],
  {
    id = "take",
    begins = 0,
    seconds = speech[speech.length - 1][1] + 0.5,
    level = 0.1,
    pitch = 1000,
    loudness = -20,
    at = (time: number) => begins + time,
  }: {
    id?: string;
    /** When the take begins in the clip. */
    begins?: number;
    seconds?: number;
    level?: number;
    pitch?: number;
    loudness?: number;
    at?: (time: number) => number;
  } = {},
): VoiceTake {
  const samples = new Float32Array(Math.round(seconds * MIX_RATE));
  for (const [start, end] of speech)
    for (
      let index = Math.round(start * MIX_RATE);
      index < Math.round(end * MIX_RATE);
      index++
    )
      samples[index] =
        level * Math.sin((2 * Math.PI * pitch * index) / MIX_RATE);
  return {
    ...{ id, name: id, samples, loudness, speech },
    phrases: placePhrases(speech, at),
  };
}

/** How loud a pitch is between two moments, as its amplitude. */
export function pitchAt(
  samples: ArrayLike<number>,
  pitch: number,
  from: number,
  to: number,
): number {
  let [re, im] = [0, 0];
  const first = Math.round(from * MIX_RATE);
  const last = Math.round(to * MIX_RATE);
  for (let index = first; index < last; index++) {
    const angle = (2 * Math.PI * pitch * index) / MIX_RATE;
    re += (samples[index] ?? 0) * Math.cos(angle);
    im += (samples[index] ?? 0) * Math.sin(angle);
  }
  return (2 * Math.hypot(re, im)) / (last - first);
}
