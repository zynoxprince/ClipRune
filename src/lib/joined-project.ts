import { chaptersOfFile } from "./chapters";
import { fitsOneClip } from "./export-settings";
import {
  clipOfEach,
  inOrder,
  joinedFileName,
  nameTogether,
  startsOf,
} from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
import { clipOfAll } from "./recorded-project";
import { isScreenRecording, SCREEN_ONLY } from "./screen-recordings";
import { soundsFor } from "./sound-settings";
import {
  projectFrom,
  readSourceFile,
  type Converting,
  type SourceFile,
} from "./source-file";
import type { Between } from "./transitions";
import type { Part, Project } from "./types";

type Facts = Omit<SourceFile, "media">;
/** What several files become: a clip for each of them, or one with all. */
export type Becoming = "each" | "all";

/** A new project for files that are one after the other in a single one now. */
export function joinedProject(
  joined: Facts & Pick<SourceFile, "media">,
  files: readonly (Facts & { name: string })[],
  becoming: Becoming,
  /** What happens where one of them ends and the next begins. */
  { transition = "none", sound = false }: Partial<Between> = {},
): Project {
  const names = files.map(({ name }) => name);
  const starts = startsOf(files.map(({ duration }) => duration));
  const name = nameTogether(names);
  // The picture of a podcast is in one of its files, if there is any.
  const { width, height, artwork } = joined.audioOnly
    ? (files.find(({ artwork }) => artwork) ?? joined)
    : joined;
  const source: Facts = {
    width,
    height,
    artwork,
    audioOnly: joined.audioOnly,
    // Encoders like to add a moment of silence at the end.
    duration: Math.min(joined.duration, starts[files.length]),
    ...(files.some(({ chapters }) => chapters) && {
      chapters: files.flatMap((file, index) =>
        chaptersOfFile(file, starts[index]),
      ),
    }),
  };
  const project: Project = {
    ...projectFrom(source, {
      name,
      fileName: joinedFileName(name, joined.media),
    }),
    ...(!joined.audioOnly && names.every(isScreenRecording) && SCREEN_ONLY),
    parts: names.map((name, index) => ({
      name: name.slice(0, PROJECT_LIMITS.fileNameCharacters),
      start: starts[index],
    })),
  };
  if (becoming === "all")
    return {
      ...project,
      ...(transition !== "none" && { transition }),
      ...(sound && { soundFor: soundsFor([], "jumps", true) }),
      ...(fitsOneClip(project.duration, project) && {
        clips: [clipOfAll(project)],
      }),
    };
  const titles = files.map(({ title }) => title);
  return { ...project, clips: clipOfEach(project, titles) };
}
/** The files that a project was made of, in words. */
export function filesOf(parts: readonly Part[]): string {
  const names = parts.map(({ name }) => name);
  const shown = names.length > 4 ? names.slice(0, 3) : names;
  const rest = names.length - shown.length;
  return new Intl.ListFormat("en").format([
    ...shown,
    ...(rest ? [`${rest} more`] : []),
  ]);
}

/** Lengths that differ by more than this are not those of the same file. */
const NEAR = 1;
/** Puts the files of a project together again, in whatever order they come. */
export async function joinAgain(
  files: readonly File[],
  { parts = [], duration, audioOnly, width, height }: Project,
  {
    converting,
    ...options
  }: {
    signal: AbortSignal;
    /** How much of them is together, from 0 to 1. */
    onProgress: (share: number) => void;
    /** For those that this browser cannot read. */
    converting: (file: File) => Converting;
  },
): Promise<SourceFile> {
  if (files.length !== parts.length)
    throw new Error(
      `Choose all ${parts.length} files that this project was made of: ${filesOf(parts)}.`,
    );
  const left: (SourceFile & { name: string })[] = [];
  for (const file of inOrder(files)) {
    const source = await readSourceFile(file, converting(file));
    left.push({ ...source, name: file.name });
    options.signal.throwIfAborted();
  }
  const lengths = parts.map(
    ({ start }, index) => (parts[index + 1]?.start ?? duration) - start,
  );
  const take = (index: number, name?: string) => {
    const at = left.findIndex(
      (file) =>
        !!file.audioOnly === !!audioOnly &&
        Math.abs(file.duration - lengths[index]) <= NEAR &&
        (name === undefined || file.name === name),
    );
    return at < 0 ? undefined : left.splice(at, 1)[0];
  };
  // Some may have another name by now, but only those can take another place.
  const known = parts.map(({ name }, index) => take(index, name));
  const sources = parts.map(({ name }, index) => {
    const source = known[index] ?? take(index);
    if (!source)
      throw new Error(
        `None of these files is like “${name}”. Choose the ones that this project was made of.`,
      );
    // Everything has to be exactly where it was, and to look like that.
    return { ...source, part: { from: 0, duration: lengths[index] } };
  });
  const { joinSources } = await import("./join-sources");
  const like = { width, height };
  return readSourceFile(await joinSources(sources, { ...options, like }));
}
