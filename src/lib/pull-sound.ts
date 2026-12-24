import type { AudioReader } from "./audio-reader";
import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "./native-audio-source";

/**
 * The pieces of a sound, one whenever somebody asks for it. Readers hand theirs
 * over as they come, so that only one sound at a time could be read.
 */
export async function* chunksOf(
  source: AudioReader,
  options?: NativeAudioDecodeOptions,
): AsyncGenerator<NativeAudioChunk, void, undefined> {
  /** The next piece, or nothing after the last one. */
  const awaited = () => {
    const piece = Promise.withResolvers<NativeAudioChunk | undefined>();
    // It may fail before anybody asks for it.
    piece.promise.catch(() => {});
    return piece;
  };
  let next = awaited();
  let wanted = Promise.withResolvers<void>();
  let isOver = false;
  const reading = source
    .decode(async (chunk) => {
      next.resolve(chunk);
      await wanted.promise;
      if (isOver) throw new Error("Nobody listens to the rest.");
    }, options)
    .then(
      () => next.resolve(undefined),
      (error: unknown) => next.reject(error),
    );
  try {
    for (;;) {
      const chunk = await next.promise;
      if (!chunk) return;
      next = awaited();
      yield chunk;
      const before = wanted;
      wanted = Promise.withResolvers();
      before.resolve();
    }
  } finally {
    isOver = true;
    wanted.resolve();
    await reading;
  }
}
