import { decodeHTML, decodeHTMLStrict } from "entities/decode";
import { translationsOfParts } from "./caption-languages";
import { PROJECT_LIMITS } from "./project-limits";
import { countWords, joinCaptions, wordsOf } from "./sentences";
import { givenName, nameFrom, speakerLabels } from "./speakers";
import type { Cue, SpeakerInfo } from "./types";

export const MAX_SUBTITLE_MARKUP_TOKENS = 20_000;

export class SubtitleLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubtitleLimitError";
  }
}
export function formatTime(seconds: number, precise = false): string {
  const value = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  // Whole milliseconds: 35.24 - 30.24 is a little less than 5 to a computer. A
  // single one less than that is as good as there, for videos that end so.
  const tenths = Math.floor((Math.round(value * 1000) + 1) / 100);
  const [total, tenth] = [Math.floor(tenths / 10), tenths % 10];
  const hours = Math.floor(total / 3600);
  const two = (part: number) => String(part).padStart(2, "0");
  return (
    (hours ? `${hours}:` : "") +
    `${two(Math.floor(total / 60) % 60)}:${two(total % 60)}` +
    (precise ? `.${tenth}` : "")
  );
}
/** How long something is, such as "8.4 s", or "1:02:03" from a minute on. */
export const formatLength = (seconds: number, digits = 1) =>
  Number(seconds.toFixed(digits)) < 60
    ? `${seconds.toFixed(digits)} s`
    : formatTime(Math.round(seconds));
export function parseTime(value: string): number {
  if (!/^\d+(?::\d{1,2}){0,2}(?:[.,]\d+)?$/.test(value.trim())) return NaN;
  const parts = value.trim().replace(",", ".").split(":").map(Number);
  if (
    parts.length > 3 ||
    parts.some((p) => !Number.isFinite(p) || p < 0) ||
    parts.slice(1).some((p) => p >= 60)
  )
    return NaN;
  return parts.reduce((sum, n) => sum * 60 + n, 0);
}

type SubtitleTag = { name: string; closing: boolean; annotation?: string };
type SubtitleToken = {
  start: number;
  end: number;
  tag: SubtitleTag | null;
  remove: boolean;
};

function subtitleTag(value: string, vtt: boolean): SubtitleTag | null {
  const closing = vtt
    ? /^\/(b|i|u|c|ruby|rt|v|lang)$/.exec(value)
    : /^\/(b|i|u|font)$/i.exec(value);
  if (closing) return { name: closing[1].toLowerCase(), closing: true };
  if (!vtt) {
    // SRT formatting is a small HTML-derived convention. Unknown attributes
    // remain literal text rather than making arbitrary HTML disappear.
    if (/^(b|i|u)$/i.test(value))
      return { name: value.toLowerCase(), closing: false };
    if (
      /^font(?:[ \t]+(?:color|face|size)[ \t]*=[ \t]*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'=<>`]+))*[ \t]*$/i.test(
        value,
      )
    )
      return { name: "font", closing: false };
    return null;
  }
  const opening =
    /^(b|i|u|c|ruby|rt|v|lang)((?:\.[^\s.&<>]+)*)(?:[ \t]+([^<>]+))?$/.exec(
      value,
    );
  if (!opening) return null;
  const annotation = opening[3]?.trim();
  const requiresAnnotation = opening[1] === "v" || opening[1] === "lang";
  if (requiresAnnotation ? !annotation : opening[3] !== undefined) return null;
  return { name: opening[1], closing: false, annotation };
}

/** What a caption says, and who does according to its voice tags. */
function subtitleText(
  value: string,
  vtt: boolean,
  cueStart: number,
  cueEnd: number,
  cueNumber: number,
): { text: string; voices: string[] } {
  const tokens: SubtitleToken[] = [];
  const stack: number[] = [];
  let previousTimestamp = cueStart;
  let cursor = 0;
  while (cursor < value.length) {
    const start = value.indexOf("<", cursor);
    if (start < 0) break;
    let end = start + 1;
    let quote = "";
    let previousCharacter = "";
    for (; end < value.length; end++) {
      const character = value[end];
      if (quote) {
        if (character === quote) quote = "";
      } else if (
        (character === '"' || character === "'") &&
        previousCharacter === "="
      ) {
        quote = character;
      } else if (character === "<" || character === ">") break;
      if (!/\s/.test(character)) previousCharacter = character;
    }
    if (end === value.length) break;
    if (value[end] === "<") {
      cursor = end;
      continue;
    }
    cursor = end + 1;
    if (tokens.length >= MAX_SUBTITLE_MARKUP_TOKENS)
      throw new SubtitleLimitError(
        "A caption contains too much subtitle markup. Simplify its formatting and import it again.",
      );
    const inner = value.slice(start + 1, end);
    const token: SubtitleToken = {
      start,
      end: cursor,
      tag: subtitleTag(inner, vtt),
      remove: false,
    };
    if (vtt && /^(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}$/.test(inner)) {
      const timestamp = parseTime(inner);
      if (timestamp > previousTimestamp && timestamp < cueEnd) {
        previousTimestamp = timestamp;
        token.remove = true;
      }
    }
    const index = tokens.push(token) - 1;
    if (!token.tag) continue;
    if (!token.tag.closing) {
      stack.push(index);
    } else if (tokens[stack.at(-1) ?? -1]?.tag?.name === token.tag.name) {
      tokens[stack.pop()!].remove = true;
      token.remove = true;
    } else {
      // Crossed or orphan tags are ambiguous plain text. Do not repair them
      // by deleting unmatched opening tags.
      stack.length = 0;
    }
  }
  // WebVTT permits the closing voice tag to be omitted when the voice span
  // is the sole outer component of the cue.
  if (vtt && stack.length === 1) {
    const voice = tokens[stack[0]];
    if (voice.tag?.name === "v" && !value.slice(0, voice.start).trim())
      voice.remove = true;
  }
  const decode = vtt ? decodeHTML : decodeHTMLStrict;
  const text: string[] = [];
  let characters = 0;
  const append = (raw: string) => {
    let decoded = decode(raw);
    if (!characters) decoded = decoded.trimStart();
    if (!decoded) return;
    // Preserve the existing outer-trim behavior, including whitespace spread
    // across formatting runs, while rejecting excess meaningful output early.
    const meaningfulLength = decoded.trimEnd().length;
    if (
      meaningfulLength &&
      characters + meaningfulLength > PROJECT_LIMITS.captionCharacters
    )
      throw new SubtitleLimitError(
        `Caption ${cueNumber} exceeds 20,000 characters. Split or shorten it before continuing.`,
      );
    characters += decoded.length;
    text.push(decoded);
  };
  cursor = 0;
  for (const token of tokens) {
    // Decode original text runs once. Joining before decoding would invent
    // an entity across tags: &am<b></b>p; must remain the text "&amp;".
    append(value.slice(cursor, token.start));
    if (!token.remove) append(value.slice(token.start, token.end));
    cursor = token.end;
  }
  append(value.slice(cursor));
  const voices = tokens.flatMap(({ remove, tag }) =>
    remove && tag?.name === "v" && tag.annotation
      ? decode(tag.annotation).replace(/\s+/g, " ").trim()
      : [],
  );
  return { text: text.join("").trim(), voices: [...new Set(voices)] };
}

function* subtitleBlocks(value: string) {
  let start = 0;
  for (const separator of value.matchAll(/\n\s*\n/g)) {
    yield value.slice(start, separator.index);
    start = separator.index + separator[0].length;
  }
  yield value.slice(start);
}

/** A caption of a file, and who talks in it according to that file. */
type Line = { cue: Cue; voice?: string };
/** Some transcripts begin every caption with the name of whoever talks. */
const NAMED = /^(\p{L}[\p{L}\p{M}\p{N}_.,'’()/& -]{0,59}?)\s*[:：]\s*(?=\S)/u;
/** With fewer captions than this, a colon can be a part of what is said. */
const LEAST_NAMED = 3;
/** Takes such names out of the captions, if really all of them have one. */
function takeNames(lines: Line[]): Line[] {
  const names = lines.flatMap(({ cue }) => NAMED.exec(cue.text)?.[1] ?? []);
  const isScript =
    lines.length >= LEAST_NAMED &&
    names.length === lines.length &&
    // In a conversation, people say more than one thing.
    new Set(names).size * 2 <= lines.length;
  return isScript
    ? lines.map(({ cue }, index) => ({
        cue: { ...cue, text: cue.text.replace(NAMED, "") },
        voice: names[index],
      }))
    : lines;
}

/** The captions of an SRT or VTT file, and who talks in them if it says so. */
export function readSubtitles(
  input: string,
  duration = Infinity,
): { cues: Cue[]; speakers?: SpeakerInfo[] } {
  const normalized = input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  const vtt = /^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(normalized);
  let lines: Line[] = [];
  for (const block of subtitleBlocks(normalized)) {
    const rows = block.split("\n");
    if (vtt && /^NOTE(?:[ \t]|$)/.test(rows[0])) continue;
    const index = rows.findIndex((row) => row.includes("-->"));
    if (index < 0) continue;
    const [a, b] = rows[index].split("-->");
    const start = parseTime(a),
      originalEnd = parseTime(b.trim().split(/\s/)[0]),
      end = Math.min(originalEnd, duration);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start
    )
      continue;
    const { text, voices } = subtitleText(
      rows.slice(index + 1).join(" "),
      vtt,
      start,
      originalEnd,
      lines.length + 1,
    );
    if (!text) continue;
    if (lines.length >= PROJECT_LIMITS.cues)
      throw new SubtitleLimitError(
        "A project can contain up to 20,000 captions. Use a shorter transcript or remove some captions first.",
      );
    lines.push({
      cue: { id: `cue-${lines.length}`, start, end, text },
      // Several people in one caption cannot be told apart.
      ...(voices.length === 1 && { voice: voices[0] }),
    });
  }
  lines.sort((a, b) => a.cue.start - b.cue.start);
  if (!lines.some(({ voice }) => voice)) lines = takeNames(lines);
  const labels = [...new Set(lines.flatMap(({ voice }) => voice ?? []))].slice(
    0,
    PROJECT_LIMITS.speakers,
  );
  const names = labels.map(nameFrom);
  return {
    cues: lines.map(({ cue, voice = "" }) => {
      const speaker = labels.indexOf(voice);
      return speaker < 0 ? cue : { ...cue, speaker };
    }),
    ...(names.some(Boolean) && {
      speakers: names.map((name) => (name ? { name } : {})),
    }),
  };
}
function subtitleTime(seconds: number, vtt: boolean) {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  return `${Math.floor(ms / 3600000)
    .toString()
    .padStart(
      2,
      "0",
    )}:${(Math.floor(ms / 60000) % 60).toString().padStart(2, "0")}:${(Math.floor(ms / 1000) % 60).toString().padStart(2, "0")}${vtt ? "." : ","}${(ms % 1000).toString().padStart(3, "0")}`;
}
const escapeMarkup = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function subtitlePayload(text: string) {
  // A blank payload line terminates a cue in both SRT and VTT. Preserve every
  // nonblank line while keeping paragraph spacing from splitting the cue.
  return escapeMarkup(
    text
      .split(/\r\n?|\n/)
      .filter((line) => line.trim().length > 0)
      .join("\n"),
  );
}
export function serializeSubtitles(
  cues: Cue[],
  start = 0,
  end = Infinity,
  vtt = false,
  /** Only VTT can say who talks. */
  speakers?: SpeakerInfo[],
): string {
  const selected = cues.filter((c) => c.end > start && c.start < end);
  const label = speakerLabels(selected, { speakers });
  const payload = ({ text, speaker }: Cue) => {
    const name = label(speaker) || givenName({ speakers }, speaker);
    return vtt && name
      ? `<v ${escapeMarkup(name)}>${subtitlePayload(text)}</v>`
      : subtitlePayload(text);
  };
  return (
    (vtt ? "WEBVTT\n\n" : "") +
    selected
      .map(
        (c, i) =>
          `${i + 1}\n${subtitleTime(Math.max(0, c.start - start), vtt)} --> ${subtitleTime(Math.min(c.end, end) - start, vtt)}\n${payload(c)}`,
      )
      .join("\n\n") +
    "\n"
  );
}
export function activeCue(cues: Cue[], time: number) {
  return cues.find((c) => c.start <= time && c.end > time);
}
export function plainTextCues(text: string, duration: number): Cue[] {
  const sentences = text
    .trim()
    .split(/(?<=[.!?])\s+|\n+/)
    .filter(Boolean);
  const total = sentences.reduce((n, s) => n + s.length, 0);
  let time = 0;
  return sentences.map((text, i) => {
    const start = time;
    time += (duration * text.length) / total;
    return { id: `cue-${i}`, text, start, end: time };
  });
}

export type SpeechChunk = {
  text: string;
  timestamp: [number | null, number | null];
  /** Diarized speaker index, when the speech model provides one. */
  speaker?: number;
};
/** Group word timestamps into readable captions, preserving pauses and sentence boundaries. */
export function speechChunksToCues(
  chunks: SpeechChunk[],
  duration: number,
  maxWords = 6,
): Cue[] {
  // Whisper Tiny's compact ONNX export provides segment timestamps. Subdivide
  // long segments proportionally; individual word positions remain estimates.
  chunks = chunks.flatMap((chunk, index) => {
    const words = wordsOf(chunk.text);
    if (words.length <= maxWords) return [chunk];
    const start = chunk.timestamp[0] ?? 0;
    const end = Math.min(
      duration,
      chunk.timestamp[1] ?? chunks[index + 1]?.timestamp[0] ?? duration,
    );
    return words.map((text, i): SpeechChunk => ({
      speaker: chunk.speaker,
      text,
      timestamp: [
        start + ((end - start) * i) / words.length,
        start + ((end - start) * (i + 1)) / words.length,
      ],
    }));
  });
  const output: Cue[] = [];
  let group: {
    start: number;
    end: number;
    words: string[];
    speaker?: number;
  } | null = null;
  const flush = () => {
    if (group && group.end > group.start && group.words.length)
      output.push({
        id: `speech-${output.length}`,
        start: group.start,
        end: group.end,
        text: joinCaptions(group.words),
        ...(group.speaker === undefined ? {} : { speaker: group.speaker }),
      });
    group = null;
  };
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const text = chunk.text.trim();
    if (!text) continue;
    const start = Math.max(0, chunk.timestamp[0] ?? group?.end ?? 0);
    const end = Math.min(
      duration,
      chunk.timestamp[1] ?? chunks[i + 1]?.timestamp[0] ?? duration,
    );
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      start >= duration
    )
      continue;
    const words = wordsOf(text);
    if (
      group &&
      (chunk.speaker !== group.speaker ||
        start - group.end > 0.6 ||
        countWords(joinCaptions([...group.words, ...words])) > maxWords ||
        end - group.start > 3.5)
    )
      flush();
    if (!group) group = { start, end, words: [], speaker: chunk.speaker };
    group.end = end;
    group.words.push(...words);
    if (
      /[.!?。！？؟۔।॥]$/.test(text) ||
      countWords(joinCaptions(group.words)) >= maxWords
    )
      flush();
  }
  flush();
  return output;
}

export function splitCue(cue: Cue, at: number): [Cue, Cue] | null {
  const words = wordsOf(cue.text);
  if (at <= cue.start || at >= cue.end || words.length < 2) return null;
  const pivot = Math.max(
    1,
    Math.min(
      words.length - 1,
      Math.round((words.length * (at - cue.start)) / (cue.end - cue.start)),
    ),
  );
  const texts = [words.slice(0, pivot).join(" "), words.slice(pivot).join(" ")];
  const [first, second] = translationsOfParts(cue, texts);
  return [
    { ...cue, end: at, text: texts[0], ...first },
    {
      ...{ ...cue, id: `${cue.id}-split`, start: at },
      ...{ text: texts[1], ...second },
    },
  ];
}

/** Split long segments without changing their total duration; new boundaries are estimates. */
export function reflowCues(cues: Cue[], maxWords = 6): Cue[] {
  return cues.flatMap((cue) => {
    const words = wordsOf(cue.text);
    if (words.length <= maxWords) return [cue];
    const result: Cue[] = [];
    for (let i = 0; i < words.length; i += maxWords) {
      const end = Math.min(words.length, i + maxWords);
      result.push({
        ...cue,
        id: `${cue.id}-part-${i}`,
        start: cue.start + ((cue.end - cue.start) * i) / words.length,
        end: cue.start + ((cue.end - cue.start) * end) / words.length,
        text: words.slice(i, end).join(" "),
      });
    }
    const others = translationsOfParts(
      cue,
      result.map(({ text }) => text),
    );
    return result.map((part, at) => ({ ...part, ...others[at] }));
  });
}
