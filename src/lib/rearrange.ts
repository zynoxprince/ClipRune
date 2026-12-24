import { projectForClip } from "./appearance";
import { asChapters, chaptersOfFile, movedChapters } from "./chapters";
import { withoutLostWords } from "./clip-languages";
import { sortSounds } from "./clip-sounds";
import { SHORTEST_CUTAWAY, sortCutaways } from "./cutaways";
import { keptRanges, keptSeconds, normalizeCuts } from "./cuts";
import { fitsOneClip } from "./export-settings";
import {
  connected,
  momentAfter,
  movedRanges,
  movedTime,
  movesFor,
  placeOf,
  runsOf,
  type Arrangement,
  type Moves,
  type Range,
} from "./moves";
import { movedTracks } from "./moved-tracks";
import {
  joinedFileName,
  nameTogether,
  plainFileName,
  talkedOverFileName,
  titleOf,
} from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
import { isScreenRecording } from "./screen-recordings";
import type { SourceFile } from "./source-file";
import { isWhole, seenIn, SHORTEST_TEXT, sortTexts } from "./text-overlays";
import { MIN_CLIP_SECONDS } from "./timeline";
import {
  revise,
  uid,
  type Bleep,
  type Clip,
  type Cut,
  type Project,
  type TextOverlay,
} from "./types";

/** What becomes of new videos: clips, a part of one that is there, or nothing. */
export type NewcomersAs = "clips" | "nothing" | { partOf: string };

const byStart = (a: Range, b: Range) => a.start - b.start;
const isSorted = (items: readonly Range[]) =>
  items.every(({ start }, index) => !index || items[index - 1].start <= start);
const lengthOf = ({ start, end }: Range) => end - start;
/**
 * Where most of something is that belongs to several parts, or nothing if so
 * little of it is left that it would only flicker.
 */
function longest(
  pieces: readonly Range[],
  item: Range,
  least: number,
): Range | undefined {
  const [most] = [...pieces].sort((a, b) => lengthOf(b) - lengthOf(a));
  return most && lengthOf(most) >= Math.min(least, lengthOf(item) / 2)
    ? most
    : undefined;
}
/** The same list, if nothing in it is different. */
const kept = <T>(before: T[], after: T[]): T[] =>
  before.length === after.length &&
  before.every((item, index) => item === after[index])
    ? before
    : after;

/** Captions and words where their part of the source is now. */
function movedSaid<T extends Range>(said: T[], moves: Moves): T[] {
  const moved = said.flatMap((item) => {
    const place = placeOf(moves, (item.start + item.end) / 2);
    if (!place) return [];
    const start = movedTime(place, item.start);
    const end = movedTime(place, item.end);
    if (start === item.start && end === item.end) return [item];
    // Only words can be so short that they take no time.
    return end > start || item.end === item.start
      ? [{ ...item, start, end }]
      : [];
  });
  return kept(said, moved.sort(byStart));
}

/** Voices that nobody has written down yet, where they are still heard. */
function movedVoices(
  voices: readonly Range[],
  moves: Moves,
): Project["unwritten"] {
  const moved = voices.flatMap((voice) => movedRanges(moves, voice));
  return moved.length ? moved.sort(byStart) : undefined;
}

/** What nobody gets to hear, together with the words that it is about. */
const movedBleeps = (bleeps: readonly Bleep[], moves: Moves): Bleep[] =>
  bleeps.flatMap((bleep) => {
    const { of, ...other } = bleep;
    const place = placeOf(moves, (bleep.start + bleep.end) / 2);
    if (!place) return [];
    const at = (time: number) => movedTime(place, time);
    const [start, end] = [at(bleep.start), at(bleep.end)];
    return end > start
      ? [{ ...other, start, end, ...(of && { of: [at(of[0]), at(of[1])] }) }]
      : [];
  });

/**
 * A clip that shows the same as before, in the order in which the source has it
 * now. What has come in between is left out, unless it belongs to the clip.
 */
function movedClip(
  clip: Clip,
  project: Project,
  moves: Moves,
  /** What becomes a part of it. */
  added: readonly Range[] = [],
): Clip | undefined {
  const own = movedRanges(moves, clip);
  if (!own.length) return;
  const shown = connected([...own, ...added].sort(byStart));
  const range = { start: shown[0].start, end: shown.at(-1)!.end };
  /** All of it has moved together, with nothing else in it. */
  const isTogether =
    shown.length === 1 &&
    runsOf(moves).some(
      (run) =>
        run[0].from &&
        run[0].from.start <= clip.start &&
        run.at(-1)!.from!.end >= clip.end,
    );
  const between = shown.slice(1).map((next, index): Cut => ({
    start: shown[index].end,
    end: next.start,
    kind: "manual",
  }));
  const inside = clip.cuts?.flatMap((cut) =>
    movedRanges(moves, cut).map((range): Cut => ({ ...cut, ...range })),
  );
  let cuts = inside;
  if (!isTogether) {
    // It can have left out what is at its beginning or its end now.
    const kept = keptRanges(clip)
      .flatMap(([start, end]) => movedRanges(moves, { start, end }))
      .concat(added)
      .sort(byStart);
    if (!kept.length) return;
    range.start = kept[0].start;
    range.end = kept.at(-1)!.end;
    cuts = normalizeCuts([...(inside ?? []), ...between], range);
  }
  const next: Clip = { ...clip, ...range, ...(cuts && { cuts }) };
  if (next.cuts && !next.cuts.length) delete next.cuts;
  if (keptSeconds(next) < MIN_CLIP_SECONDS) return;
  if (clip.texts) next.texts = movedTexts(clip, next, moves);
  if (clip.sounds)
    next.sounds = sortSounds(
      clip.sounds.flatMap((sound) => {
        const time = momentAfter(moves, sound.time);
        return time === undefined ? [] : [{ ...sound, time }];
      }),
    );
  if (clip.appearance)
    next.appearance = {
      ...clip.appearance,
      ...movedTracks(
        clip.appearance,
        projectForClip(project, clip),
        moves,
        (place) => shown.some((range) => overlaps(range, place)),
      ),
    };
  return withoutLostWords(next);
}
const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

/** The texts of a clip, each at what it was written for. */
function movedTexts(
  before: Clip,
  after: Clip,
  moves: Moves,
): TextOverlay[] | undefined {
  const texts = before.texts!.flatMap((text): TextOverlay[] => {
    if (isWhole(text, before))
      return [{ ...text, start: after.start, end: after.end }];
    const [first, last] = [text.start, text.end].map((time) =>
      placeOf(moves, time),
    );
    if (first && first === last) {
      const start = movedTime(first, text.start);
      const end = movedTime(first, text.end);
      return end > start ? [{ ...text, start, end }] : [];
    }
    // A cut between two parts of it is not seen, so it goes on there.
    const pieces = movedRanges(moves, seenIn(text, before));
    const bridged = pieces.reduce<Range[]>((bridged, piece) => {
      const last = bridged.at(-1);
      const isCut = after.cuts?.some(
        ({ start, end }) =>
          last && start <= last.end + 0.01 && end >= piece.start - 0.01,
      );
      if (last && isCut) last.end = piece.end;
      else bridged.push({ ...piece });
      return bridged;
    }, []);
    const place = longest(bridged, text, SHORTEST_TEXT);
    return place ? [{ ...text, ...place }] : [];
  });
  return sortTexts(texts);
}

/**
 * What AI has found, where that is now. It was paid for, so it stays as long as
 * the video that it is about.
 */
export function movedResults(
  project: Project,
  moves: Moves,
): Pick<Project, "analyses" | "translations"> {
  const { analyses, translations } = project;
  return {
    analyses: analyses?.map((run) => ({
      ...run,
      clips: run.clips.flatMap((clip) => movedClip(clip, project, moves) ?? []),
    })),
    translations: translations?.flatMap((run) => {
      const source = movedSaid(run.source, moves);
      const ids = new Set(source.map(({ id }) => id));
      const translated = run.translated.filter(({ id }) => ids.has(id));
      return source.length ? [{ ...run, source, translated }] : [];
    }),
  };
}

/** A chapter for each video of a project that has none yet. */
const ofVideos = ({ parts, fileName }: Project) =>
  asChapters(
    (parts ?? [{ name: fileName, start: 0 }]).flatMap((part) =>
      chaptersOfFile(part, part.start),
    ),
  );

/** The clips of which nothing is left in a new arrangement. */
export function clipsWithout(project: Project, order: Arrangement): Clip[] {
  const moves = movesFor(project, order);
  return project.clips.filter((clip) => !movedClip(clip, project, moves));
}

/**
 * The same project for a source whose parts have changed places. Everything in
 * it goes along with the video that it belongs to, and is gone if that was left
 * out.
 */
export function rearranged(
  before: Project,
  order: Arrangement,
  /** All of them, put together in this order. */
  source: Pick<SourceFile, "duration" | "width" | "height"> & {
    media: Pick<Blob, "type" | "size">;
  },
  as: NewcomersAs = "nothing",
): { project: Project; moves: Moves } {
  const moves = movesFor(before, order, source.duration);
  const { places } = moves;
  const { width, height } = source;
  // The size of a recording without video is that of its picture.
  const project = before.audioOnly ? before : { ...before, width, height };
  const names = order.map((item) =>
    typeof item === "number"
      ? (project.parts?.[item].name ?? plainFileName(project))
      : item.name.slice(0, PROJECT_LIMITS.fileNameCharacters),
  );
  const files = order.flatMap((item, index) =>
    typeof item === "number" ? [] : [{ ...item, place: places[index] }],
  );
  const added = files.map(({ place: { start, end } }) => ({ start, end }));
  const clips = project.clips.flatMap(
    (clip) =>
      movedClip(
        clip,
        project,
        moves,
        typeof as === "object" && as.partOf === clip.id ? added : [],
      ) ?? [],
  );
  if (as === "clips")
    for (const { name, title, place } of files) {
      // Those that are too long for a clip are there to find some in.
      if (!fitsOneClip(lengthOf(place), project)) continue;
      const called = title ?? titleOf(name) ?? `Clip ${clips.length + 1}`;
      clips.push({
        id: uid(),
        title: called.slice(0, PROJECT_LIMITS.clipTitleCharacters),
        start: place.start,
        end: place.end,
      });
    }
  // A list in another order was sorted by something else, such as by a score.
  if (isSorted(project.clips)) clips.sort(byStart);
  const { cues, words, bleeps, broll, chapters, screenOnly, unwritten } =
    project;
  const { media } = source;
  const only = names.length === 1 ? names[0] : undefined;
  const fileName = only ?? joinedFileName(nameTogether(names), media);
  const next = revise(project, {
    ...movedTracks(project, project, moves, () => true),
    ...movedResults(project, moves),
    cues: movedSaid(cues, moves),
    ...(words && { words: movedSaid(words, moves) }),
    ...(unwritten && { unwritten: movedVoices(unwritten, moves) }),
    ...(bleeps && { bleeps: movedBleeps(bleeps, moves) }),
    ...((chapters?.length || files.some(({ chapters }) => chapters)) && {
      chapters: movedChapters(
        chapters?.length
          ? project
          : { ...project, chapters: ofVideos(project) },
        moves,
        files.flatMap((file) => chaptersOfFile(file, file.place.start)),
      ),
    }),
    ...(broll && {
      broll: sortCutaways(
        broll.flatMap((item) => {
          const place = longest(
            movedRanges(moves, item),
            item,
            SHORTEST_CUTAWAY,
          );
          return place ? [{ ...item, ...place }] : [];
        }),
      ),
    }),
    clips,
    duration: places.at(-1)!.end,
    // The files that all of it is from do not have the voice.
    ...(project.voiceOver
      ? {
          fileName: talkedOverFileName(fileName, media),
          voiceOver: { bytes: media.size },
        }
      : { fileName }),
    parts: only
      ? undefined
      : places.map(({ start }, index) => {
          const item = order[index];
          const known = typeof item === "number" && project.parts?.[item];
          return { ...known, name: names[index], start };
        }),
    // Something else in it means that nobody can tell anymore.
    ...(screenOnly && {
      screenOnly: files.every(({ name }) => isScreenRecording(name))
        ? true
        : undefined,
    }),
    waveform: undefined,
  });
  return { project: next, moves };
}
