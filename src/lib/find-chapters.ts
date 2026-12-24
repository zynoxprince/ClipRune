import { shownCaptions, type Captioned } from "./bleeps";
import { titlesFor } from "./chapter-titles";
import { beginningAt } from "./chapters";
import type { Idiom } from "./idiom";
import { partRanges, rangeAt, titleOf } from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
import { isPunctuated, joinCaptions, joinSentences, PAUSE } from "./sentences";
import { SHORTEST_SECONDS, topicShifts } from "./topic-shifts";
import type { Cue, Project } from "./types";
import { vocabularyOf, type Vocabulary } from "./vocabulary";
import { piecesOf } from "./word-pieces";

/** Where something else begins in a video, in seconds of the source. */
export type FoundChapter = { time: number; title: string };

/** How much each of these sounds like the beginning of a chapter. */
const ANOTHER_VIDEO = 20;
const NEXT_OF_LIST = 12;
const NEXT_STEP = 5;
const NEXT_TOPIC = 3;
const ANNOUNCED = 1.5;
const ANSWERED = 1.5;
const ASKED = 0.5;
const ANOTHER_SPEAKER = 0.5;
const POINTS_BACK = -1;
const TOO_SHORT = -1;
const IN_THE_MIDDLE = -2;

/** Up to this many seconds, a pause tells the more, the longer it is. */
const LONG_PAUSE = 2.5;
/** Whoever gets an answer this long has asked for something else. */
const LONG_ANSWER = 20;
const LONGEST_LINE = 30;
/** What a title is worth if it only is something that was said there. */
const LITTLE = 0.7;
/** Hellos and goodbyes are hardly ever longer. */
const FEW_SECONDS = 45;

/** An hour has about eight chapters, and ten minutes have three. */
export const usualLength = (seconds: number) => 60 * Math.sqrt(seconds / 60);

const ASKS = /[?？؟]["'”’»)\]]*\s*$/u;

type Said = Captioned & Pick<Project, "cues" | "duration" | "parts">;
/** Something that is said, as long as it belongs together. */
export type Line = Cue & {
  /** The end of what was said before it, or the beginning of a video. */
  after: number;
  /** How much it sounds like the beginning of something new. */
  opens: number;
  /** For the first line of a video: what somebody has called its file. */
  file?: string;
};

const countWords = (text: string, idiom: Idiom) =>
  piecesOf(text, idiom.languages[0]).length;

/** Captions that tell no sentences apart, put together up to the next pause. */
function joinPhrases(cues: readonly Cue[], idiom: Idiom): Cue[] {
  const joined: Cue[] = [];
  let words = 0;
  for (const cue of cues) {
    const last = joined[joined.length - 1];
    const count = countWords(cue.text, idiom);
    if (
      last &&
      cue.speaker === last.speaker &&
      cue.start - last.end < PAUSE &&
      words + count <= LONGEST_LINE
    ) {
      joined[joined.length - 1] = {
        ...last,
        end: Math.max(last.end, cue.end),
        text: joinCaptions([last.text, cue.text]),
      };
      words += count;
    } else {
      joined.push(cue);
      words = count;
    }
  }
  return joined;
}

/** For how many seconds somebody else talks after a question. */
function answerTo(
  lines: readonly Cue[],
  question: number,
  idiom: Idiom,
): number {
  const { speaker, end } = lines[question];
  let until = end;
  for (const line of lines.slice(question + 1)) {
    // "Right", "I see" and the like do not end an answer.
    if (line.speaker !== speaker) until = line.end;
    else if (countWords(line.text, idiom) > 3) break;
  }
  return until - end;
}

/**
 * What a talk is a list of: "tip one", "tip two" and "tip three". Whoever only
 * argues says "the first thing" more than once.
 */
function listsOf(cues: readonly Cue[], idiom: Idiom): Set<string> {
  const steps = cues.flatMap(({ text }) => idiom.stepIn(text) ?? []);
  const words = new Set(steps.flatMap((step) => step.split(" ")));
  return new Set(
    [...words].filter((word) => {
      const those = steps.filter((step) => step.split(" ").includes(word));
      const different = new Set(those).size;
      return different > 2 && those.length <= different * 1.5;
    }),
  );
}

/** What is said in one video of the source, thought by thought. */
function linesOf(
  cues: readonly Cue[],
  from: number,
  lists: ReadonlySet<string>,
  idiom: Idiom,
): Line[] {
  const hasSentences = isPunctuated(cues);
  const lines = hasSentences ? joinSentences(cues) : joinPhrases(cues, idiom);
  return lines.map((line, index) => {
    const before = lines[index - 1];
    if (!before) return { ...line, after: from, opens: ANOTHER_VIDEO };
    const pause = line.start - before.end;
    const isTakenUp = before.speaker !== line.speaker;
    let opens = Math.max(0, Math.min(LONG_PAUSE, pause) - 0.6);
    if (isTakenUp) opens += ANOTHER_SPEAKER;
    if (hasSentences || isTakenUp || pause >= PAUSE) {
      const point = idiom.tidy(line.text);
      if (countWords(point, idiom) < 4) opens += TOO_SHORT;
      else if (idiom.pointsBack(point)) opens += POINTS_BACK;
      else if (ASKS.test(line.text))
        opens += answerTo(lines, index, idiom) > LONG_ANSWER ? ANSWERED : ASKED;
    } else opens += IN_THE_MIDDLE;
    const step = idiom.stepIn(line.text);
    if (step)
      opens += step.split(" ").some((word) => lists.has(word))
        ? NEXT_OF_LIST
        : NEXT_STEP;
    else if (idiom.changesTopic(line.text)) opens += NEXT_TOPIC;
    else if (idiom.topicOf(line.text)) opens += ANNOUNCED;
    return { ...line, after: before.end, opens };
  });
}

/** The words that can tell one topic from another, in one form for each. */
const topicWords = (text: string, idiom: Idiom) =>
  piecesOf(text, idiom.languages[0]).flatMap(({ text }) => {
    const name = idiom.nameOf(text).toLowerCase();
    const says =
      /\p{L}/u.test(name) && !idiom.isSmall(name) && !idiom.isFiller(text);
    return says ? [idiom.stem(name)] : [];
  });

/**
 * What is said in a source, thought by thought. Anybody can read chapters, so
 * words that nobody gets to hear are left out right away.
 */
export function talkOf(project: Said): {
  lines: Line[];
  vocabulary: Vocabulary;
} {
  const cues = shownCaptions(project);
  const vocabulary = vocabularyOf(cues);
  return { lines: linesIn({ ...project, cues }, vocabulary), vocabulary };
}
function linesIn(
  {
    cues,
    ...source
  }: Pick<Project, "duration" | "parts"> & {
    cues: readonly Cue[];
  },
  { idiom }: Vocabulary,
): Line[] {
  const spoken = cues.filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
  const ranges = partRanges(source);
  if (!spoken.length && ranges.length < 2) return [];
  const lists = listsOf(spoken, idiom);
  return ranges.flatMap((range, index) => {
    const said = spoken.filter(
      ({ start, end }) => rangeAt(ranges, (start + end) / 2) === range,
    );
    const [first, ...others] = linesOf(said, range.start, lists, idiom);
    // Nobody talks in some videos, but something else begins there as well.
    const silent = { ...range, id: "", text: "", after: range.start };
    const file = source.parts?.[index]
      ? (titleOf(source.parts[index].name) ?? `Video ${index + 1}`)
      : undefined;
    return [
      { ...(first ?? { ...silent, opens: ANOTHER_VIDEO }), file },
      ...others,
    ];
  });
}

/** When a chapter begins that has this as its first line. */
export const beginningOf = (line: Line): number =>
  // Something can be seen in another video before anybody talks in it.
  line.file ? line.after : beginningAt(line, line.after);

/**
 * Where hellos end and goodbyes begin, which nobody looks for. They are short,
 * so the words alone would never tell them apart from what is next to them.
 */
function greetingsIn(
  lines: readonly Line[],
  { begins, duration }: { begins: readonly number[]; duration: number },
  idiom: Idiom,
): { intro?: number; outro?: number } {
  const greets = ({ text }: Line) => idiom.isSmallTalk(text);
  const lasts = (from: number, to: number) => to - from >= SHORTEST_SECONDS;
  const [, second = lines.length] = begins;
  const next = lines[second]?.start ?? duration;
  const intro = lines.findIndex(
    ({ start, opens }, index) =>
      index && index < second && lasts(0, start) && opens >= ANNOUNCED,
  );
  const last = begins[begins.length - 1];
  const outro = lines.findIndex(
    (line, index) =>
      index > last && duration - line.start < FEW_SECONDS && greets(line),
  );
  const goodbyes = lines.slice(outro).filter(greets).length;
  return {
    ...(intro > 0 &&
      greets(lines[0]) &&
      lines[intro].start < FEW_SECONDS &&
      lasts(lines[intro].start, next) && { intro }),
    ...(outro > 0 &&
      goodbyes * 2 >= lines.length - outro &&
      lasts(lines[outro].start, duration) &&
      lasts(lines[last].start, lines[outro].start) && { outro }),
  };
}

/**
 * Finds the chapters of a video from its captions alone. Nothing leaves the
 * device: the words that people repeat tell what they talk about, and where
 * that changes, something else begins.
 */
export function findChapters(project: Said): FoundChapter[] {
  const { duration } = project;
  const { lines, vocabulary } = talkOf(project);
  const { idiom } = vocabulary;
  const passages = lines.map(({ start, text, opens }) => ({
    start,
    opens,
    words: topicWords(text, idiom),
  }));
  const usual = usualLength(duration);
  let begins = topicShifts(passages, duration, usual);
  // YouTube shows chapters from three on, so two are worth a closer look.
  if (begins.length === 2)
    begins = topicShifts(passages, duration, usual / 1.5);
  const { intro, outro } = greetingsIn(lines, { begins, duration }, idiom);
  begins = [...begins, intro ?? [], outro ?? []].flat().sort((a, b) => a - b);
  const chapters = begins.map((first, index) =>
    lines.slice(first, begins[index + 1]),
  );
  return titlesFor(chapters, vocabulary).map(({ title, value }, index) => {
    const [first] = chapters[index];
    const time = index ? beginningOf(first) : 0;
    if (!index && intro) return named(time, "Intro");
    if (begins[index] === outro) return named(time, "Outro");
    // A name tells more than something that somebody happens to say.
    if (value < LITTLE && begins.length > 1) {
      if (first.file) return named(time, first.file);
      if (!index) return named(time, "Intro");
    }
    return named(time, title);
  });
}
const named = (time: number, title: string): FoundChapter => ({
  time,
  title: title.slice(0, PROJECT_LIMITS.chapterTitleCharacters),
});

/** What a chapter could be called that begins at some moment, among others. */
export function titleAt(
  project: Said,
  time: number,
  others: readonly number[] = [],
): string | undefined {
  const { lines, vocabulary } = talkOf(project);
  const times = [...others, time].sort((a, b) => a - b);
  const chapters = times.map((from, index) =>
    lines.filter(
      ({ start, text }) =>
        text &&
        start >= from &&
        (index + 1 === times.length || start < times[index + 1]),
    ),
  );
  const own = chapters[times.indexOf(time)];
  if (!own.length) return;
  const said = chapters.filter((lines) => lines.length);
  return titlesFor(said, vocabulary)[said.indexOf(own)].title;
}
