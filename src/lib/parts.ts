import { fitsOneClip } from "./export-settings";
import { PROJECT_LIMITS } from "./project-limits";
import { isScreenRecording } from "./screen-recordings";
import { uid, type Clip, type Part, type Project } from "./types";

/** What has to be known to tell the parts of a source apart. */
export type Parts = {
  parts?: readonly Pick<Part, "start">[];
  duration: number;
};
type Range = Pick<Clip, "start" | "end">;

/** Edges of clips are whole milliseconds, and so are those of parts. */
const TICKS = 1000;
const ticks = (seconds: number) => Math.round(seconds * TICKS);

/** Where each part begins, and where the last one ends, given their lengths. */
export function startsOf(lengths: readonly number[]): number[] {
  let passed = 0;
  // Nothing of a part is lost: what is missing to a whole one is added.
  const next = (length: number) => (passed += Math.ceil(length * TICKS - 1e-6));
  return [0, ...lengths.map(next)].map((ticks) => ticks / TICKS);
}

/**
 * When something of each part is seen. A player that stops at the end of one
 * still has its last picture there, and not the first one of the next. A source
 * that was a single file from the beginning is all one part.
 */
export function partRanges({ parts, duration }: Parts): Range[] {
  const starts = parts?.length ? parts.map(({ start }) => start) : [0];
  return starts.map((start, index) => ({
    start,
    end:
      index + 1 < starts.length
        ? (ticks(starts[index + 1]) - 1) / TICKS
        : duration,
  }));
}

/** The one of them that is seen at a moment. */
export const rangeAt = (ranges: readonly Range[], time: number): Range =>
  ranges.findLast(({ start }) => start <= time) ?? ranges[0];

/**
 * An edge where two parts meet: a clip starts with the one, or ends with the
 * other.
 */
export function edgeAt(
  { parts = [] }: Pick<Parts, "parts">,
  edge: "start" | "end",
  time: number,
): number {
  const [, ...later] = parts;
  const joint = later.find(
    ({ start }) => Math.abs(ticks(start) - ticks(time)) <= 1,
  );
  if (!joint) return time;
  return (ticks(joint.start) - (edge === "end" ? 1 : 0)) / TICKS;
}

/** What a file is called, without the ending that says what is in it. */
export const nameOf = (fileName: string) => fileName.replace(/\.[^.]+$/, "");
/**
 * The part that a file with captions is for, because it is called the same.
 * Many of them also have the ending of the video, or a language in their name.
 */
export function partNamed(
  parts: readonly Pick<Part, "name">[],
  fileName: string,
): number | undefined {
  const plain = (name: string) => name.normalize().toLocaleLowerCase().trim();
  const name = `${plain(nameOf(fileName))}.`;
  const fitting = parts.map((part) => {
    const own = plain(nameOf(part.name));
    return own && name.startsWith(`${own}.`) ? own.length : 0;
  });
  const longest = Math.max(0, ...fitting);
  // Nobody knows which one is meant if two of them have the same name.
  return longest && fitting.indexOf(longest) === fitting.lastIndexOf(longest)
    ? fitting.indexOf(longest)
    : undefined;
}

/** Words that devices and apps put into names, which say nothing. */
const BY_DEVICES = new Set(
  `img image vid video videos pxl dsc dscn dscf dcim mvi mov movie gopr gp gh gx
  gl gs dji sam cimg hdr mts ts ls mp lv am pm at jan feb mar apr may jun jul
  aug sep oct nov dec audio voice memo new recording recorder recorded
  recordings rec screen screenrecording screenrecorder screencast capture
  camera cam webcam whatsapp telegram signal snapchat tiktok download file clip
  clips sequence timeline trim trimmed untitled output export exported render
  rendered copy final edited edit version v rpreplay`.split(/\s+/),
);
/** A number that nobody else has, which some apps use as a name. */
const UNIQUE = /[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}/giu;

/** A name as a title, if somebody has given it and not a device. */
function titleFrom(given: string): string | undefined {
  const name = given.replace(/[_\s]+/gu, " ").trim();
  const rest = name.replace(UNIQUE, "");
  const words = rest.match(/[\p{L}\p{M}]+/gu) ?? [];
  const says = (word: string) =>
    !BY_DEVICES.has(word.toLowerCase()) &&
    // One letter next to a number only counts something.
    !(/^[a-z]$/iu.test(word) && /\d/u.test(rest));
  return words.some(says) && !isScreenRecording(name) ? name : undefined;
}
/** What somebody has called a file; nothing if a device has done that. */
export const titleOf = (fileName: string) => titleFrom(nameOf(fileName));

/**
 * The files that a source was made of and when they are seen. They need no name
 * where a clip in them has the same one.
 */
export function filesIn({
  parts = [],
  duration,
  clips,
}: Pick<Project, "parts" | "duration" | "clips">): (Range & {
  name?: string;
})[] {
  if (!parts.length) return [];
  return partRanges({ parts, duration }).map((range, index) => {
    const { name } = parts[index];
    const isTold = clips.some(
      ({ start, end, title }) =>
        start >= range.start && end <= range.end && title === titleOf(name),
    );
    return { ...range, ...(!isTold && { name: nameOf(name) }) };
  });
}

/** GoPro counts the parts of a recording in front of its number. */
const GOPRO = /^(?:GOPR|G[A-Z](\d\d))(\d{4})(?=\.)/iu;
const byName = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
/** Files in the order that people expect: 2 comes before 10. */
export function inOrder<T extends { name: string }>(files: readonly T[]): T[] {
  const key = ({ name }: T) =>
    name.replace(GOPRO, (_, part = "00", number) => `GoPro ${number} ${part}`);
  return [...files].sort((a, b) => byName.compare(key(a), key(b)));
}

/** One name for several files: what theirs have in common, or the first one. */
export function nameTogether(fileNames: readonly string[]): string {
  const names = fileNames.map(nameOf);
  let common = names[0];
  for (const name of names)
    while (!name.startsWith(common)) common = common.slice(0, -1);
  // Half of a word is nothing that they have in common.
  const cut = names.some((name) =>
    /^[\p{L}\p{M}]/u.test(name.slice(common.length)),
  );
  if (cut) common = common.replace(/[\p{L}\p{M}]+$/u, "");
  // Neither is the beginning of a number, or whatever stands in front of it.
  common = common.replace(/[^\p{L}\p{M}!?"'”’»)]+$/u, "");
  return (
    titleFrom(common) ??
    `${titleFrom(names[0]) ?? names[0]} and ${names.length - 1} more`
  );
}

/** What a file that was made of several others is called. */
export const joinedFileName = (
  name: string,
  { type }: Pick<Blob, "type">,
): string => `${name}${type.endsWith("webm") ? ".webm" : ".mp4"}`;

const WITH_VOICE = " with voice-over";
/** What the source of a project was called before somebody talked over it. */
export const plainFileName = ({
  fileName,
  voiceOver,
}: Pick<Project, "fileName" | "voiceOver">): string =>
  voiceOver ? fileName.replace(WITH_VOICE, "") : fileName;
/** What the file is called that also has a voice in it. */
export const talkedOverFileName = (
  plain: string,
  media: Pick<Blob, "type">,
): string => {
  const room = PROJECT_LIMITS.fileNameCharacters - WITH_VOICE.length - 5;
  return joinedFileName(`${nameOf(plain).slice(0, room)}${WITH_VOICE}`, media);
};

/**
 * A clip of each part, called like its file or whatever that says about itself.
 * Those that are too long for a clip are there to find some in.
 */
export const clipOfEach = (
  {
    parts = [],
    duration,
    audioOnly,
  }: Pick<Project, "parts" | "duration" | "audioOnly">,
  titles: readonly (string | undefined)[] = [],
): Clip[] =>
  partRanges({ parts, duration }).flatMap((range, index) => {
    const title = titles[index] ?? titleOf(parts[index]?.name ?? "");
    const clip = {
      id: uid(),
      title: (title ?? `Clip ${index + 1}`).slice(
        0,
        PROJECT_LIMITS.clipTitleCharacters,
      ),
      ...range,
    };
    const fits = fitsOneClip(range.end - range.start, { audioOnly });
    return fits ? [clip] : [];
  });
