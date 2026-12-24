import { joinedFileName, nameOf } from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
import { revise, type Project } from "./types";

/**
 * Sound that ClipRune has made a part of a source. Only one file has all of
 * it, which nobody finds anywhere else.
 */
export type AddedSound = Pick<Project, "separateSound" | "voiceOver">;
type Kind = keyof AddedSound;

/** What people call each of them, in the order in which they are told. */
const NAMES = {
  separateSound: "separate sound",
  voiceOver: "voice-over",
} as const satisfies Record<Kind, string>;
const KINDS = Object.keys(NAMES) as Kind[];
const kindsIn = (project: AddedSound) => KINDS.filter((kind) => project[kind]);

/** All of it, to go on with in a sentence: "your voice-over". */
export const nameAdded = (project: AddedSound): string =>
  kindsIn(project)
    .map((kind) => `your ${NAMES[kind]}`)
    .join(" and ");

/** What somebody should know who uses another file, if there is anything. */
export const describeMissing = (project: AddedSound): string => {
  const names = nameAdded(project);
  const it = kindsIn(project).length > 1 ? "them" : "it";
  return (
    names && `without ${names}. Only the file that ClipRune made has ${it}.`
  );
};

/** Whether this is the file that has it. */
export const isFileWithAll = (
  project: AddedSound,
  { size }: Pick<Blob, "size">,
): boolean => kindsIn(project).some((kind) => project[kind]!.bytes === size);

/** Forgets it, for a file that does not have it. */
export const withoutAdded = (project: AddedSound): AddedSound =>
  Object.fromEntries(kindsIn(project).map((kind) => [kind, undefined]));

const endingOf = (project: AddedSound) => {
  const names = kindsIn(project).map((kind) => NAMES[kind]);
  return names.length ? ` with ${names.join(" and ")}` : "";
};
/** What the source of a project was called before ClipRune added anything. */
export const plainFileName = ({
  fileName,
  ...project
}: AddedSound & Pick<Project, "fileName">): string =>
  fileName.replace(endingOf(project), "");

/** What a project remembers about a new file that has all of it, or more. */
export function inNewFile(
  /** What its source is called without that. */
  plain: string,
  project: AddedSound,
  media: Pick<Blob, "type" | "size">,
  more?: Kind,
): AddedSound & Pick<Project, "fileName"> {
  const added: AddedSound = Object.fromEntries(
    KINDS.filter((kind) => kind === more || project[kind]).map((kind) => [
      kind,
      { bytes: media.size },
    ]),
  );
  const ending = endingOf(added);
  if (!ending) return { fileName: plain };
  const room = PROJECT_LIMITS.fileNameCharacters - ending.length - 5;
  const name = `${nameOf(plain).slice(0, room)}${ending}`;
  return { fileName: joinedFileName(name, media), ...added };
}

/** A project in whose source separate recordings are heard now. */
export const withSeparateSound = (
  project: Project,
  media: Pick<Blob, "type" | "size">,
): Project =>
  revise(project, {
    ...inNewFile(plainFileName(project), project, media, "separateSound"),
    // Somebody may be heard now where nobody was.
    ...(project.parts && {
      parts: project.parts.map((part) => ({ ...part, speechless: undefined })),
    }),
    // It has to be heard again.
    waveform: undefined,
  });
