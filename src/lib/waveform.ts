export type Waveform = { peaks: number[]; duration: number };
/** Normalized peak envelope. The waveform shows relative level, not loudness units. */
export function buildWaveform(
  samples: Float32Array,
  sampleRate = 16000,
  bins = 1200,
): Waveform {
  if (!samples.length || sampleRate <= 0 || !Number.isFinite(sampleRate))
    throw new Error("No decodable audio was found.");
  const count = Math.min(Math.max(1, Math.floor(bins)), 4096, samples.length);
  const peaks: number[] = [];
  let maximum = 0;
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * samples.length) / count);
    const end = Math.floor(((i + 1) * samples.length) / count);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const value = Math.abs(samples[j]);
      if (Number.isFinite(value)) peak = Math.max(peak, value);
    }
    peaks.push(peak);
    maximum = Math.max(maximum, peak);
  }
  return {
    duration: samples.length / sampleRate,
    peaks: peaks.map((p) =>
      maximum ? Math.round((p / maximum) * 1000) / 1000 : 0,
    ),
  };
}
