import type { AudioReader } from "./audio-reader";
import { WORTH_A_JUMP_SECONDS, type Stretches } from "./audio-stretches";

/** The parts of a source that are left to see and hear. */
export type KeptParts = Stretches;

export const splicedDuration = (parts: KeptParts) =>
  parts.reduce((total, [start, end]) => total + (end - start), 0);

/** The source time shown by every frame of the joined parts. */
export function splicedFrameTimes(parts: KeptParts, frameRate: number) {
  // Adding up lengths leaves crumbs that must not become a frame of their own.
  const crumb = 1e-6;
  const count = Math.max(
    1,
    Math.ceil(splicedDuration(parts) * frameRate - crumb),
  );
  const times: number[] = [];
  let index = 0;
  let before = 0;
  for (let frame = 0; frame < count; frame++) {
    const time = frame / frameRate;
    for (; index < parts.length - 1; index++) {
      const length = parts[index][1] - parts[index][0];
      if (time < before + length - crumb) break;
      before += length;
    }
    times.push(parts[index][0] + Math.max(0, time - before));
  }
  return times;
}

/** Half of a crossfade, in seconds: too short to hear, long enough not to click. */
export const HALF_FADE = 0.005;

type Part = {
  from: number;
  to: number;
  /** Half of the crossfade at its beginning, and at its end. */
  lead: number;
  trail: number;
};

/** Whole frames for every part, without rounding errors adding up. */
export function framesOf(parts: KeptParts, sampleRate: number): Part[] {
  const frame = (seconds: number) => Math.round(seconds * sampleRate);
  let seconds = 0;
  const result = parts.map(([start, end], index) => {
    const before = frame(seconds);
    seconds += end - start;
    const length = frame(seconds) - before;
    // The source may end with the last part, so that one counts backwards.
    const from =
      index > 0 && index === parts.length - 1
        ? frame(end) - length
        : frame(start);
    return { from, to: from + length, lead: 0, trail: 0 };
  });
  for (let index = 1; index < result.length; index++) {
    const [one, two] = [result[index - 1], result[index]];
    const half = Math.max(
      0,
      Math.min(
        frame(HALF_FADE),
        ...[one.to - one.from, two.to - two.from, two.from - one.to].map(
          (length) => Math.floor(length / 2),
        ),
      ),
    );
    one.trail = half;
    two.lead = half;
  }
  return result;
}

/** Where so much lies between two parts that readers better jump over it. */
const farApart = (frames: readonly Part[], sampleRate: number): Stretches =>
  frames.slice(1).flatMap((next, index) => {
    const from = (frames[index].to + frames[index].trail) / sampleRate;
    const to = (next.from - next.lead) / sampleRate;
    return to - from > WORTH_A_JUMP_SECONDS ? [[from, to] as const] : [];
  });

/**
 * The sound of the kept parts as one run of frames that starts at zero. Around
 * every joint both sides overlap in a short crossfade, taken from the sound
 * that was cut, so a hum or the noise of a room goes on without a click.
 */
export function spliceAudio(
  source: AudioReader,
  parts: KeptParts,
): AudioReader {
  const { sampleRate, numberOfChannels } = source.metadata;
  return {
    metadata: source.metadata,
    async decode(consume, { onProgress } = {}) {
      const frames = framesOf(parts, sampleRate);
      /** What fades out, until the start of the next part arrives. */
      let fading: Float32Array[] = [];
      let index = 0;
      let written = 0;
      await source.decode(
        async (chunk) => {
          const chunkEnd = chunk.startFrame + chunk.numberOfFrames;
          // One chunk can hold the end of a part and the start of the next.
          for (; index < frames.length; index++) {
            const { from, to, lead, trail } = frames[index];
            const start = Math.max(from - lead, chunk.startFrame);
            const end = Math.min(to + trail, chunkEnd);
            if (start < end) {
              const count = end - start;
              const planes = chunk.planes.map((plane) =>
                plane.slice(start - chunk.startFrame, end - chunk.startFrame),
              );
              const fadeIn = from + lead;
              const fadeOut = to - trail;
              if (start < fadeIn)
                for (const [channel, plane] of planes.entries())
                  for (let at = start; at < Math.min(end, fadeIn); at++) {
                    const step = at - (from - lead);
                    const share = (step + 0.5) / (2 * lead);
                    plane[at - start] =
                      plane[at - start] * Math.sin((share * Math.PI) / 2) +
                      fading[channel][step];
                  }
              if (end > fadeOut) {
                if (start <= fadeOut)
                  fading = planes.map(() => new Float32Array(2 * trail));
                for (const [channel, plane] of planes.entries())
                  for (let at = Math.max(start, fadeOut); at < end; at++) {
                    const step = at - fadeOut;
                    const share = (step + 0.5) / (2 * trail);
                    fading[channel][step] =
                      plane[at - start] * Math.cos((share * Math.PI) / 2);
                  }
              }
              const ready = Math.min(count, fadeOut - start);
              if (ready > 0) {
                await consume({
                  startFrame: written,
                  sampleRate,
                  numberOfChannels,
                  numberOfFrames: ready,
                  planes:
                    ready === count
                      ? planes
                      : planes.map((plane) => plane.slice(0, ready)),
                });
                written += ready;
              }
            }
            if (to + trail > chunkEnd) break;
          }
        },
        {
          startTime: parts[0][0],
          endTime: parts[parts.length - 1][1],
          skip: farApart(frames, sampleRate),
          onProgress,
        },
      );
    },
  };
}
