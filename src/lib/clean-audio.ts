import type { AudioReader } from "./audio-reader";
import { createNoiseRemover, type NoiseSettings } from "./noise-remover";

/** The same sound, as long as before, without most of its steady noise. */
export function cleanAudio(
  source: AudioReader,
  settings: NoiseSettings,
): AudioReader {
  const { sampleRate, numberOfChannels } = source.metadata;
  return {
    metadata: source.metadata,
    async decode(consume, { onProgress } = {}) {
      const remover = createNoiseRemover(sampleRate, settings);
      let entered = 0;
      let written = 0;
      const clean = async (planes: Float32Array[], total = Infinity) => {
        remover.process(planes);
        const frames = planes[0].length;
        // The answers come late: first none, and then some beyond the end.
        const from = Math.min(frames, Math.max(0, remover.delay - entered));
        const to = Math.min(frames, from + total - written);
        entered += frames;
        if (to <= from) return;
        await consume({
          startFrame: written,
          sampleRate,
          numberOfChannels,
          numberOfFrames: to - from,
          planes: planes.map((plane) => plane.slice(from, to)),
        });
        written += to - from;
      };
      await source.decode(
        // Others may still need what they handed over.
        ({ planes }) => clean(planes.map((plane) => plane.slice())),
        { onProgress },
      );
      const total = entered;
      if (total)
        await clean(
          Array.from(
            { length: numberOfChannels },
            () => new Float32Array(remover.delay),
          ),
          total,
        );
    },
  };
}
