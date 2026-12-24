import { heardInstead, type Separate } from "./heard-instead";
import { joinSources, type Joining } from "./join-sources";
import { openRepeatedly, openSound, type OpenedSound } from "./open-sound";
import { readerOfSilence } from "./overdub";
import { foldToMono } from "./resample";
import { readSourceFile } from "./source-file";

/** A recording in a file of its own, and where it is heard in a video. */
export type SeparateFile = Omit<Separate, "sound"> & {
  media: Blob;
  /** Everything in it is heard on both sides. */
  isMono: boolean;
};

/** Opens the sounds of such files, each of them only once. */
export function createSounds(signal: AbortSignal) {
  const sounds = new Map<Blob, Promise<OpenedSound>>();
  return {
    /** What there is to hear in some files, as often as somebody wants. */
    open: (files: readonly SeparateFile[]): Promise<Separate[]> =>
      Promise.all(
        files.map(async ({ media, isMono, ...placed }) => {
          const { duration } = placed;
          const sound =
            sounds.get(media) ??
            openRepeatedly(() => openSound(media, { duration, signal }));
          sounds.set(media, sound);
          const { reader } = await sound;
          return { ...placed, sound: isMono ? foldToMono(reader) : reader };
        }),
      ),
    close() {
      for (const sound of sounds.values())
        sound.then(
          ({ dispose }) => dispose(),
          () => {},
        );
    },
  };
}

/**
 * The same video in a new file, with the sound of separate recordings wherever
 * they have what is seen. Its pictures only move there.
 */
export async function separateSource(
  source: Joining,
  files: readonly SeparateFile[],
  {
    left,
    signal,
    onProgress,
  }: {
    /** What is left of its own sound meanwhile, from 0 to 1. */
    left: number;
    signal: AbortSignal;
    /** From 0 to 1. */
    onProgress: (share: number) => void;
  },
): Promise<Blob> {
  const { width, height, audioOnly } = source;
  const { open, close } = createSounds(signal);
  try {
    const separate = await open(files);
    const written = await joinSources([source], {
      ...{ signal, onProgress },
      like: { width, height },
      change: (sound, seconds) =>
        heardInstead(sound ?? readerOfSilence(seconds), separate, {
          ...{ left, seconds },
        }),
    });
    // Nobody should lose a good video to one that does not play.
    const { media } = await readSourceFile(written);
    signal.throwIfAborted();
    return media;
  } catch (cause) {
    signal.throwIfAborted();
    throw new Error(
      `This browser could not put the new sound into this ${audioOnly ? "recording" : "video"}. Try again, or do it in a current version of Chrome, Edge, Firefox or Safari.`,
      { cause },
    );
  } finally {
    close();
  }
}
