import { MAX_CHUNK_FRAMES, type AudioReader } from "./audio-reader";
import { atMixRate, MIX_RATE } from "./mix-audio";
import { startsOf } from "./parts";

type Part = {
  /** In seconds, which can be more than there is sound for. */
  duration: number;
  /** Absent if nothing is heard in it. */
  sound?: AudioReader;
  /** Where in its recording it begins, */
  from?: number;
  /** and where that ends, if that is sooner than expected. */
  until?: number;
};

/** Too short to hear, but long enough that no joint clicks. */
const FADE_FRAMES = 0.004 * MIX_RATE;

/**
 * The sound of several recordings, one after the other, without a gap. Each one
 * begins exactly where its picture does. Nothing if none of them has any.
 */
export function joinSound(parts: readonly Part[]): AudioReader | undefined {
  const sounds = parts.map(({ sound }) => sound && atMixRate(sound));
  const numberOfChannels = Math.max(
    0,
    ...sounds.map((sound) => sound?.metadata.numberOfChannels ?? 0),
  );
  if (!numberOfChannels) return;
  const starts = startsOf(parts.map(({ duration }) => duration)).map((start) =>
    Math.round(start * MIX_RATE),
  );
  return {
    metadata: { sampleRate: MIX_RATE, numberOfChannels },
    async decode(consume, { onProgress } = {}) {
      let written = 0;
      const write = async (planes: Float32Array[]) => {
        const numberOfFrames = planes[0].length;
        await consume({
          startFrame: written,
          sampleRate: MIX_RATE,
          numberOfChannels,
          numberOfFrames,
          planes,
        });
        written += numberOfFrames;
      };
      for (const [index, sound] of sounds.entries()) {
        const [start, end] = [starts[index], starts[index + 1]];
        const { duration, from = 0, until = from + duration } = parts[index];
        await sound?.decode(
          ({ planes, numberOfFrames }) => {
            const place = written - start;
            const kept = Math.min(numberOfFrames, end - written);
            if (kept <= 0) return;
            return write(
              Array.from({ length: numberOfChannels }, (_, side) =>
                faded(
                  // One microphone is heard on both sides.
                  (planes[side] ?? planes[0]).slice(0, kept),
                  place,
                  end - start,
                ),
              ),
            );
          },
          { startTime: from, endTime: until, onProgress },
        );
        while (written < end) {
          const frames = Math.min(MAX_CHUNK_FRAMES, end - written);
          await write(
            Array.from(
              { length: numberOfChannels },
              () => new Float32Array(frames),
            ),
          );
        }
      }
    },
  };
}

/** Turns sound down at both ends of a part, given where in it this is. */
function faded(plane: Float32Array, place: number, length: number) {
  for (let index = 0; index < plane.length; index++) {
    const frame = place + index;
    const edge = Math.min(frame, length - 1 - frame) + 0.5;
    if (edge < FADE_FRAMES) plane[index] *= edge / FADE_FRAMES;
    else if (frame < length / 2)
      // Nothing happens again until the other end.
      index = Math.max(index, length - Math.ceil(FADE_FRAMES) - 2 - place);
  }
  return plane;
}
