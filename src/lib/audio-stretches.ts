/** Stretches of a source in seconds, in order and apart from each other. */
export type Stretches = readonly (readonly [start: number, end: number])[];

/** Decoders need a moment of sound before the first sample is right. */
export const RUN_UP_SECONDS = 0.1;
/** Decoding less than this is quicker than starting a decoder further on. */
export const WORTH_A_JUMP_SECONDS = 2;

/** The runs of frames that remain of a range without its skipped stretches. */
export function framesToRead(
  [start, end]: readonly [number, number],
  skip: Stretches,
  sampleRate: number,
) {
  const runs: [from: number, to: number][] = [];
  let from = start;
  for (const [skipStart, skipEnd] of skip) {
    const to = Math.min(end, Math.round(skipStart * sampleRate));
    if (to > from) runs.push([from, to]);
    from = Math.max(from, Math.round(skipEnd * sampleRate));
  }
  if (end > from) runs.push([from, end]);
  return runs;
}
