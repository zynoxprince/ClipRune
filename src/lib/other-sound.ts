import type { AudioReader } from "./audio-reader";
import { joinSources } from "./join-sources";
import { readerOfSilence } from "./overdub";
import { readSourceFile } from "./source-file";
import { sourceWord, type Project } from "./types";

/** What to know about the source of a project, apart from its file. */
export type SourceFacts = Pick<
  Project,
  "fileName" | "duration" | "width" | "height" | "audioOnly"
>;
export type WritingOptions = {
  signal: AbortSignal;
  /** From 0 to 1. */
  onProgress: (share: number) => void;
};
/** Makes something else of a sound that is so many seconds long. */
type Change = (sound: AudioReader, seconds: number) => AudioReader;

/**
 * The source of a project in a new file, with another sound. Its pictures only
 * move there.
 */
export async function withOtherSound(
  { fileName: name, duration, width, height, audioOnly }: SourceFacts,
  media: Blob,
  {
    what,
    prepare,
    signal,
    onProgress,
  }: WritingOptions & {
    /** What comes into it, for whoever reads that it did not work out. */
    what: string;
    /** Gets everything that is needed for that. */
    prepare: () => Promise<Change>;
  },
): Promise<Blob> {
  try {
    const change = await prepare();
    const source = { name, media, duration, width, height, audioOnly };
    const written = await joinSources([source], {
      ...{ signal, onProgress },
      like: { width, height },
      change: (sound = readerOfSilence(duration), seconds) =>
        change(sound, seconds),
    });
    // Nobody should lose a good video to one that does not play.
    const { media: played } = await readSourceFile(written);
    signal.throwIfAborted();
    return played;
  } catch (cause) {
    signal.throwIfAborted();
    throw new Error(
      `This browser could not put ${what} into this ${sourceWord({ audioOnly })}. Try again, or do it in a current version of Chrome, Edge, Firefox or Safari.`,
      { cause },
    );
  }
}
