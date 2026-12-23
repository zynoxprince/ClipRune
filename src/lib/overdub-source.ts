import { joinSources, type Joining } from "./join-sources";
import { readerOfSilence, talkOver, type Overdub } from "./overdub";
import { readSourceFile } from "./source-file";

/**
 * The same video in a new file, in which somebody talks over a clip. Its
 * pictures only move there.
 */
export async function overdubSource(
  source: Joining,
  overdub: Overdub,
  options: {
    signal: AbortSignal;
    /** From 0 to 1. */
    onProgress: (share: number) => void;
  },
): Promise<Blob> {
  const { width, height } = source;
  try {
    const written = await joinSources([source], {
      ...options,
      like: { width, height },
      change: (sound, seconds) =>
        talkOver(sound ?? readerOfSilence(seconds), overdub),
    });
    // Nobody should lose a good video to one that does not play.
    const { media } = await readSourceFile(written);
    options.signal.throwIfAborted();
    return media;
  } catch (cause) {
    options.signal.throwIfAborted();
    throw new Error(
      "This browser could not put your voice into this video. Try again, or do it in a current version of Chrome, Edge, Firefox or Safari.",
      { cause },
    );
  }
}
