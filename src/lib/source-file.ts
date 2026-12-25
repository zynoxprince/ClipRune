import { PLAIN_ARTWORK } from "./artwork";
import { asChapters, type Mark } from "./chapters";
import { openInput, withIndex } from "./indexed-file";
import { readArtwork } from "./picture-file";
import type { Playable } from "./playable";
import { PROJECT_LIMITS } from "./project-limits";
import { isScreenRecording, SCREEN_ONLY } from "./screen-recordings";
import { createProject, type Project } from "./types";

type Bunny = typeof import("mediabunny");

/** A file that somebody has chosen, ready to be kept with a project. */
export type SourceFile = {
  /** The same video or sound, in a file where every moment can be found. */
  media: Blob;
  /** What the file calls itself. */
  title?: string;
  /** At least two that it brings along, from its beginning on. */
  chapters?: readonly Mark[];
} & Pick<Project, "duration" | "width" | "height" | "audioOnly" | "artwork">;

/** A new project for such a file. */
export function projectFrom(
  {
    duration,
    width,
    height,
    audioOnly,
    artwork,
    chapters,
  }: Omit<SourceFile, "media" | "title">,
  { name, fileName }: Pick<Project, "name" | "fileName">,
): Project {
  const project = {
    ...createProject(
      name.slice(0, PROJECT_LIMITS.projectNameCharacters),
      duration,
      fileName,
      width,
      height,
    ),
    ...(chapters && {
      chapters: asChapters(chapters.slice(0, PROJECT_LIMITS.chapters)),
    }),
  };
  if (!audioOnly) return project;
  // A picture that never changes needs something that moves around it.
  return {
    ...project,
    audioOnly,
    ...(artwork && { artwork }),
    frameMode: "card",
  };
}

/** A new project for a file from somewhere else. */
export function importedProject(
  { title, ...source }: Omit<SourceFile, "media">,
  fileName: string,
): Project {
  const name = title ?? fileName.replace(/\.[^.]+$/, "");
  const project = projectFrom(source, { name, fileName });
  return !source.audioOnly && isScreenRecording(fileName)
    ? { ...project, ...SCREEN_ONLY }
    : project;
}

/** Whoever can wait for a file to be converted. */
export type Converting = {
  signal: AbortSignal;
  /**
   * How much of it is converted, from 0 to 1. This is only called if something
   * has to be.
   */
  onProgress: (share: number) => void;
  /**
   * Throws if somebody has no use for anything that long. It is called as soon
   * as that is known, so that nobody waits for nothing.
   */
  check?: (seconds: number) => void;
};

/** Files that had to change. Nobody should have to wait for that twice. */
const changed = new WeakMap<Blob, SourceFile>();

/** Finds out what is in a file, and prepares it for the editor. */
export async function readSourceFile(
  file: Blob,
  /** Without this, it has to be a file that this browser can read. */
  converting?: Converting,
): Promise<SourceFile> {
  const source = changed.get(file) ?? (await readAnew(file, converting));
  converting?.check?.(source.duration);
  return source;
}

async function readAnew(
  file: Blob,
  converting?: Converting,
): Promise<SourceFile> {
  const { marks, ...read } = await readMedia(file, converting);
  const chapters = await import("./file-chapters").then(
    ({ chaptersAmong, chaptersInFile }) =>
      marks
        ? chaptersAmong(marks, read.duration)
        : chaptersInFile(file, read.duration),
    // It can do without them where nothing more can be loaded.
    () => [],
  );
  const source = chapters.length ? { ...read, chapters } : read;
  // Without somebody who waits, this is not the best that there can be of it.
  if (converting && source.media !== file) changed.set(file, source);
  return source;
}

/** Nobody can call off what only takes a moment. */
const NEVER = new AbortController().signal;
type Read = Omit<SourceFile, "chapters"> & {
  /** Those that a converter has found, as its own file has none. */
  marks?: readonly Mark[];
};

/** Looks for a version of a file in which this browser can play everything. */
async function readMedia(file: Blob, converting?: Converting): Promise<Read> {
  const [bunny, { lookAt }] = await Promise.all([
    import("mediabunny"),
    import("./playable"),
  ]);
  const signal = converting?.signal ?? NEVER;
  const read = async (
    media: Blob,
    { duration, width, height }: Pick<Read, "duration" | "width" | "height">,
    from = file,
  ): Promise<Read> => ({
    ...{ media, duration, width, height },
    ...(!width && { audioOnly: true, ...(await describe(bunny, from)) }),
  });

  const found = await lookAt(bunny, file, signal);
  if (found.isGood && found.hasIndex) return read(file, found.seen!);
  if (found.canMove) {
    const media = await withIndex(bunny, file, converting);
    const moved = media && (await lookAt(bunny, media, signal));
    if (moved?.isGood || (moved?.plays && !converting))
      return read(media!, moved.seen!);
  }
  // It still plays, only less exactly.
  if (found.isGood || (found.plays && !converting))
    return read(file, found.seen!);

  if (converting)
    try {
      converting.onProgress(0);
      const { convertSource } = await import("./convert-source");
      let last: Playable | undefined;
      const { media, chapters } = await convertSource(file, {
        ...converting,
        async works(media) {
          last = await lookAt(bunny, media, signal);
          return last.isGood;
        },
      });
      return { ...(await read(media, last!.seen!, media)), marks: chapters };
    } catch (error) {
      signal.throwIfAborted();
      // Whatever is strange about it, the player does not mind.
      if (found.isUnknown && found.plays) return read(file, found.seen!);
      throw error;
    }
  if (!found.seen) throw found.reason;
  throw new Error(
    found.isFilm && !found.seen.width
      ? "This browser can play the sound of this video, but not its picture. Save it as an H.264 MP4 file and import that."
      : "This file does not say how long it is. Convert it to MP4 and import that.",
  );
}

/** The title and the picture that podcasts have in their files. */
async function describe(bunny: Bunny, file: Blob) {
  const input = openInput(bunny, file);
  try {
    // Broken or strange tags are no reason to refuse a recording.
    const tags = await input.getMetadataTags().catch(() => undefined);
    const images = tags?.images ?? [];
    const cover = images.find(({ kind }) => kind === "coverFront") ?? images[0];
    const drawn =
      cover &&
      (await readArtwork(
        new Blob([cover.data.slice()], { type: cover.mimeType }),
      ).catch(() => undefined));
    return {
      ...{ ...PLAIN_ARTWORK, ...drawn },
      title: tags?.title?.trim() || undefined,
    };
  } finally {
    input.dispose();
  }
}
