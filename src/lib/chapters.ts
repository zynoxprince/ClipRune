import { projectForClip } from "./appearance";
import { shownText, type Bleeping } from "./bleeps";
import { outputClock } from "./cuts";
import { fitsOneClip } from "./export-settings";
import { movedRanges, type Moves } from "./moves";
import { PROJECT_LIMITS } from "./project-limits";
import { MIN_CLIP_SECONDS } from "./timeline";
import { uid, type Chapter, type Clip, type Cue, type Project } from "./types";

/** YouTube shows no chapters at all if one of them is shorter than that. */
const SHORTEST_CHAPTER = 10;
/** Spotify asks for a bit more. */
const SHORTEST_IN_PODCASTS = 30;
/** Neither shows any if there are fewer of them. */
const FEWEST_CHAPTERS = 3;
/** Nearer to each other, two of them would have the same time in a list. */
const APART = 1;
/** Nothing of the first word is lost if a chapter begins a little early. */
const EARLY = 0.25;

type Chaptered = Pick<Project, "chapters" | "duration">;

const NONE: Chapter[] = [];
const byTime = (a: Chapter, b: Chapter) => a.time - b.time;
/** All chapters in their order, whatever a file from elsewhere says. */
export function chaptersOf({
  chapters = NONE,
}: Pick<Project, "chapters">): readonly Chapter[] {
  const isSorted = chapters.every(
    ({ time }, index) => !index || chapters[index - 1].time <= time,
  );
  return isSorted ? chapters : [...chapters].sort(byTime);
}
/** The place of the one that a moment belongs to, or -1 before the first. */
export const chapterAt = (chapters: readonly Chapter[], time: number) =>
  chapters.findLastIndex((chapter) => chapter.time <= time);
/** How a chapter is called where nobody has given it a title. */
export const nameOfChapter = (title: string, index: number) =>
  title.replace(/\s+/gu, " ").trim() || `Chapter ${index + 1}`;

/** Where a chapter begins whose first words are said at some moment. */
export const beginningAt = (
  { start }: Pick<Cue, "start">,
  /** The end of what is said before. */
  before = 0,
) => Math.min(start, Math.max(0, before, start - EARLY));
/** Where the words begin that are said at some moment, or right after it. */
export function beginningNear(cues: readonly Cue[], time: number): number {
  // Whoever hears that something new begins needs a moment to say so.
  const index = cues.findLastIndex(({ start }) => start <= time + 0.5);
  return index < 0 || time - cues[index].start > 2
    ? time
    : beginningAt(cues[index], cues[index - 1]?.end);
}

/**
 * All chapters once another one begins at some moment. They tell where to go
 * in a video, so the first of them begins with it.
 */
export function withChapter(
  project: Chaptered,
  { time, title }: Omit<Chapter, "id">,
): { chapters: Chapter[]; added?: Chapter } {
  const chapters = [...chaptersOf(project)];
  const isTaken = chapters.some(
    (chapter) => Math.abs(chapter.time - time) < APART,
  );
  if (isTaken || time > project.duration - APART) return { chapters };
  const added = { id: uid(), time: time < APART ? 0 : time, title };
  const first =
    !chapters.length && added.time
      ? [{ id: uid(), time: 0, title: "Intro" }]
      : [];
  return { chapters: [...first, ...chapters, added].sort(byTime), added };
}

/**
 * All of them after one begins somewhere else, between those around it. The
 * first one always begins with the video.
 */
export function moveChapter(
  project: Chaptered,
  id: string,
  time: number,
): Chapter[] {
  const chapters = chaptersOf(project);
  return chapters.map((chapter, index) => {
    if (chapter.id !== id || !index) return chapter;
    const from = chapters[index - 1].time + APART;
    const to = (chapters[index + 1]?.time ?? project.duration) - APART;
    return { ...chapter, time: Math.max(from, Math.min(to, time)) };
  });
}

/** Without one of them, the one before goes on. */
export function withoutChapter(project: Chaptered, id: string): Chapter[] {
  const chapters = chaptersOf(project);
  const [first] = chapters;
  const rest = chapters.filter((chapter) => chapter.id !== id);
  // Nothing is before the first one, so the next one begins there instead.
  return first?.id === id && rest.length
    ? [{ ...rest[0], time: first.time }, ...rest.slice(1)]
    : rest;
}

export const renameChapter = (
  project: Chaptered,
  id: string,
  title: string,
): Chapter[] =>
  chaptersOf(project).map((chapter) =>
    chapter.id === id ? { ...chapter, title } : chapter,
  );

/** Where a chapter begins in a finished video, in seconds. */
export type Mark = { time: number; title: string };

/**
 * The chapters of a finished clip. What was cut out of it is not counted, and
 * the chapter in which it begins is the first one, unless hardly anything of
 * that is left.
 */
export function chaptersIn(
  project: Chaptered & Pick<Project, "cues"> & Bleeping,
  clip: Clip,
): Mark[] {
  const chapters = chaptersOf(project);
  if (!chapters.length) return [];
  const clock = outputClock(clip);
  const styled = projectForClip(project, clip);
  const seen = chapters.flatMap(({ time, title }, index) => {
    const end = chapters[index + 1]?.time ?? project.duration;
    if (end <= clip.start || time >= clip.end) return [];
    const from = clock(Math.max(time, clip.start));
    const to = clock(Math.min(end, clip.end));
    // A clip may begin or end with a bit of what is around it.
    const isWhole = time >= clip.start && end <= clip.end;
    return to - from >= (isWhole ? APART : SHORTEST_CHAPTER)
      ? [{ time: from, title: shownText(styled, nameOfChapter(title, index)) }]
      : [];
  });
  if (!seen.length) return [];
  const [first, ...others] = seen;
  return first.time < SHORTEST_CHAPTER
    ? [{ ...first, time: 0 }, ...others]
    : [{ time: 0, title: "Intro" }, ...seen];
}
/** The same for all of the source, as it is. */
export const chaptersOfSource = (
  project: Chaptered & Pick<Project, "cues"> & Bleeping,
): Mark[] =>
  chaptersIn(project, { id: "", title: "", start: 0, end: project.duration });

const twoDigits = (value: number) => String(value).padStart(2, "0");
/**
 * Rows for the description of a video, such as "01:06 Pricing". YouTube and
 * Spotify make chapters of them.
 */
export function chapterRows(marks: readonly Mark[]): string {
  const hasHours = marks.some(({ time }) => time >= 3600);
  return marks
    .map(({ time, title }) => {
      const seconds = Math.floor(time);
      const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
      if (hasHours) parts.unshift(Math.floor(seconds / 3600));
      return `${parts.map(twoDigits).join(":")} ${title}`;
    })
    .join("\n");
}

/** Why nobody would see these chapters where they are for, if that is so. */
export function chaptersProblem(
  marks: readonly Mark[],
  duration: number,
  { audioOnly }: Pick<Project, "audioOnly"> = {},
): string | undefined {
  const [place, least] = audioOnly
    ? ["Spotify", SHORTEST_IN_PODCASTS]
    : ["YouTube", SHORTEST_CHAPTER];
  if (marks.length < FEWEST_CHAPTERS)
    return `${place} shows chapters only if there are at least three.`;
  const short = marks.find(
    ({ time }, index) =>
      Math.floor(marks[index + 1]?.time ?? duration) - Math.floor(time) < least,
  );
  return (
    short &&
    `“${short.title}” is too short. ${place} wants at least ${least} seconds for each chapter.`
  );
}

/**
 * The chapters of a source whose videos have changed places. Where one of them
 * is in the middle of a chapter now, that goes on there after what has come in
 * between.
 */
export function movedChapters(
  project: Chaptered,
  moves: Moves,
  /** What has come in, which is always about something else. */
  added: readonly Omit<Chapter, "id">[] = [],
): Chapter[] {
  const chapters = chaptersOf(project);
  const moved = chapters.flatMap(({ id, time, title }, index) => {
    const end = chapters[index + 1]?.time ?? project.duration;
    return movedRanges(moves, { start: time, end })
      .filter(({ start, end }) => end - start >= APART)
      .map(({ start }, piece) => ({
        id: piece ? uid() : id,
        time: start,
        title,
      }));
  });
  return [
    ...moved,
    ...added.map((chapter) => ({ id: uid(), ...chapter })),
  ].sort(byTime);
}

/** A row that begins with a time, however somebody has written it. */
const ROW =
  /^[^\p{L}\p{N}]*(?:\d{1,2}:)?\d{1,2}:\d{2}(?![\p{L}\p{N}:]).*[\p{L}\p{N}]/u;
/** The first rows of chapters in a text: from which line to which. */
function rowsIn(lines: readonly string[]): [from: number, to: number] {
  const from = lines.findIndex(
    (line, index) => ROW.test(line) && ROW.test(lines[index + 1] ?? ""),
  );
  if (from < 0) return [lines.length, lines.length];
  const to = lines.findIndex((line, index) => index > from && !ROW.test(line));
  return [from, to < 0 ? lines.length : to];
}
export const hasChapterRows = (text: string): boolean => {
  const [from, to] = rowsIn(text.split("\n"));
  return to > from;
};
/** A description with these rows in it, instead of older ones. */
export function withChapterRows(text: string, rows: string): string {
  const lines = text.split("\n");
  const [from, to] = rowsIn(lines);
  if (to > from)
    return [...lines.slice(0, from), rows, ...lines.slice(to)].join("\n");
  return text.trim() ? `${text.trimEnd()}\n\n${rows}` : rows;
}

/** A clip of each chapter, and the names of those that are too long for one. */
export function clipOfEachChapter(
  project: Chaptered & Pick<Project, "audioOnly">,
): { clips: Clip[]; tooLong: string[] } {
  const chapters = chaptersOf(project);
  const clips: Clip[] = [];
  const tooLong: string[] = [];
  for (const [index, { time: start, title }] of chapters.entries()) {
    const end = chapters[index + 1]?.time ?? project.duration;
    const name = nameOfChapter(title, index);
    if (end - start < MIN_CLIP_SECONDS) continue;
    if (fitsOneClip(end - start, project))
      clips.push({
        id: uid(),
        title: name.slice(0, PROJECT_LIMITS.clipTitleCharacters),
        start,
        end,
      });
    else tooLong.push(name);
  }
  return { clips, tooLong };
}
