import { heardInstead, type Separate } from "./heard-instead";
import { openRepeatedly, openSound, type OpenedSound } from "./open-sound";
import {
  withOtherSound,
  type SourceFacts,
  type WritingOptions,
} from "./other-sound";
import { foldToMono } from "./resample";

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
 * The source of a project in a new file, with the sound of separate recordings
 * wherever they have what is seen.
 */
export async function separateSource(
  project: SourceFacts,
  files: readonly SeparateFile[],
  /** What is left of its own sound meanwhile, from 0 to 1. */
  left: number,
  media: Blob,
  options: WritingOptions,
): Promise<Blob> {
  const { open, close } = createSounds(options.signal);
  try {
    return await withOtherSound(project, media, {
      ...{ ...options, what: "the new sound" },
      prepare: async () => {
        const separate = await open(files);
        return (sound, seconds) =>
          heardInstead(sound, separate, { left, seconds });
      },
    });
  } finally {
    close();
  }
}
