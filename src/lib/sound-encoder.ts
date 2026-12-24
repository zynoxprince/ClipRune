import type { AudioCodec, Output } from "mediabunny";
import type { SoundTrack } from "./aac-sound";
import type { AudioReader } from "./audio-reader";
import { createWindowedAudioPump } from "./export-audio-pump";

/**
 * Puts sound into a file that was not started yet, as far as somebody asks for
 * it at a time.
 */
export function encodeSound(
  bunny: typeof import("mediabunny"),
  into: Output,
  source: AudioReader,
  {
    codec,
    bitrate,
    seconds,
    signal,
    onProgress,
    onActivity,
  }: {
    codec: AudioCodec;
    /** Bits per second, for codecs that leave something out. */
    bitrate?: number;
    /** How much of it there is. */
    seconds: number;
    signal: AbortSignal;
    /** From 0 to 1. */
    onProgress?: (share: number) => void;
    onActivity?: () => void;
  },
): SoundTrack & { cancel: (reason?: Error) => void } {
  const track = new bunny.AudioSampleSource({
    codec,
    ...(bitrate && { quality: new bunny.Quality({ bitrate }) }),
  });
  into.addAudioTrack(track);
  const pump = createWindowedAudioPump({
    source,
    startTime: 0,
    endTime: seconds,
    signal,
    makeSample({ planes, ...format }, timestamp) {
      const { sampleRate, numberOfChannels, numberOfFrames } = format;
      const data = new Float32Array(numberOfFrames * numberOfChannels);
      for (const [side, plane] of planes.entries())
        data.set(plane, side * numberOfFrames);
      return new bunny.AudioSample({
        data,
        format: "f32-planar",
        sampleRate,
        numberOfChannels,
        timestamp,
      });
    },
    addSample: (sample) => track.add(sample),
    onProgress,
    onActivity,
  });
  return {
    advanceUntil: (until) => pump.advanceUntil(until),
    async finish() {
      await pump.finish();
      track.close();
    },
    cancel: (reason) => pump.cancel(reason),
  };
}
