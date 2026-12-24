import type { Input } from "mediabunny";
import { PLAIN_ARTWORK } from "./artwork";
import { asChapters, type Mark } from "./chapters";
import { hasIndex, openInput, withIndex } from "./indexed-file";
import { inspectMedia } from "./media";
import { readArtwork } from "./picture-file";
import { PROJECT_LIMITS } from "./project-limits";
import { isScreenRecording, SCREEN_ONLY } from "./screen-recordings";
import { createProject, type Project } from "./types";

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

const known = (duration: number) => Number.isFinite(duration) && duration > 0;

/** Finds out what is in a file, and prepares it for the editor. */
export async function readSourceFile(file: Blob): Promise<SourceFile> {
  const source = await readMedia(file);
  const chapters = await import("./file-chapters").then(
    ({ chaptersInFile }) => chaptersInFile(file, source.duration),
    // It can do without them where nothing more can be loaded.
    () => [],
  );
  return chapters.length ? { ...source, chapters } : source;
}

async function readMedia(file: Blob): Promise<SourceFile> {
  const seen = await inspectMedia(file);
  if (seen.width && known(seen.duration)) return { media: file, ...seen };
  const bunny = await import("mediabunny");
  const input = openInput(bunny, file);
  try {
    const readable = await input.canRead();
    if (
      !seen.width &&
      readable &&
      // Some podcasts bring pictures for their chapters as a video track.
      !file.type.startsWith("audio/") &&
      (await input.getPrimaryVideoTrack())
    )
      throw new Error(
        "This browser can play the sound of this video, but not its picture. Save it as an H.264 MP4 file and import that.",
      );
    let source = { media: file, ...seen };
    if (readable && !(known(seen.duration) && (await hasIndex(input)))) {
      // Where that fails, a recording still plays, only less exactly.
      const media = await withIndex(bunny, input, file);
      const better = media && (await inspectMedia(media).catch(() => null));
      if (better && known(better.duration)) source = { media, ...better };
    }
    if (!known(source.duration))
      throw new Error(
        "This file does not say how long it is. Convert it to MP4 and import that.",
      );
    if (source.width) return source;
    const { title, artwork } = readable ? await describe(input) : {};
    return {
      ...source,
      ...PLAIN_ARTWORK,
      ...artwork,
      audioOnly: true,
      title,
    };
  } finally {
    input.dispose();
  }
}

/** The title and the picture that podcasts have in their files. */
async function describe(input: Input) {
  // Broken or strange tags are no reason to refuse a recording.
  const tags = await input.getMetadataTags().catch(() => undefined);
  const images = tags?.images ?? [];
  const cover = images.find(({ kind }) => kind === "coverFront") ?? images[0];
  return {
    title: tags?.title?.trim() || undefined,
    artwork:
      cover &&
      (await readArtwork(
        new Blob([cover.data.slice()], { type: cover.mimeType }),
      ).catch(() => undefined)),
  };
}
