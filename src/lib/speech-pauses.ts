const RATE = 16000;
/** Loudness is known for every hundredth of a second. */
export const STEPS = 100;
export const STEP_SAMPLES = RATE / STEPS;
/** Next to a voice, what is this quiet is silence. */
const SILENT = 0.05;

/** How loud 16 kHz sound is at each step, along with a little around it. */
export function loudnessOf(samples: Float32Array): Float64Array {
  const count = Math.ceil(samples.length / STEP_SAMPLES);
  const power = Float64Array.from({ length: count }, (_, step) => {
    const from = step * STEP_SAMPLES;
    const part = samples.subarray(from, from + STEP_SAMPLES);
    let sum = 0;
    for (const sample of part) sum += sample * sample;
    return sum / STEP_SAMPLES;
  });
  return power.map((own, step) => {
    const [before, after] = [power[step - 1] ?? own, power[step + 1] ?? own];
    return Math.sqrt((before + own * 2 + after) / 4);
  });
}
/** How loud somebody is who talks for most of that time. */
export const voiceIn = (loudness: Float64Array): number =>
  loudness.slice().sort()[Math.floor(loudness.length * 0.9)] ?? 0;

/** From one step until another one. */
export type Stretch = { start: number; end: number };
/** Where somebody talks, from one pause to the next. */
export function stretchesOf(
  loudness: Float64Array,
  /** In steps. Shorter ones are a part of speech. */
  shortestPause: number,
): Stretch[] {
  const silence = voiceIn(loudness) * SILENT;
  const stretches: Stretch[] = [];
  loudness.forEach((value, step) => {
    if (value <= silence) return;
    const last = stretches.at(-1);
    if (last && step - last.end < shortestPause) last.end = step + 1;
    else stretches.push({ start: step, end: step + 1 });
  });
  return stretches;
}

/** The step between two others at which it is quietest. */
export function quietestStep(
  loudness: Float64Array,
  from: number,
  to: number,
  /** The one to choose if none is quieter. */
  usual = from,
): number {
  let quietest = usual;
  for (let step = from; step < to; step++)
    if (loudness[step] < loudness[quietest]) quietest = step;
  return quietest;
}
