import { decodeHTML, decodeHTMLStrict } from "entities/decode";
import { PROJECT_LIMITS } from "./project-limits";
import type { Cue } from "./types";

export const MAX_SUBTITLE_MARKUP_TOKENS = 20_000;

export class SubtitleLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubtitleLimitError";
  }
}
export function formatTime(seconds: number, precise = false): string {
  const value = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  // Whole milliseconds: 35.24 - 30.24 is a little less than 5 to a computer.
  const tenths = Math.floor(Math.round(value * 1000) / 100);
  const [total, tenth] = [Math.floor(tenths / 10), tenths % 10];
  const hours = Math.floor(total / 3600);
  const two = (part: number) => String(part).padStart(2, "0");
  return (
    (hours ? `${hours}:` : "") +
    `${two(Math.floor(total / 60) % 60)}:${two(total % 60)}` +
    (precise ? `.${tenth}` : "")
  );
}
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

type SubtitleTag = { name: string; closing: boolean };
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
  return { name: opening[1], closing: false };
}

function subtitleText(
  value: string,
  vtt: boolean,
  cueStart: number,
  cueEnd: number,
  cueNumber: number,
): string {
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
  return text.join("").trim();
}

function* subtitleBlocks(value: string) {
  let start = 0;
  for (const separator of value.matchAll(/\n\s*\n/g)) {
    yield value.slice(start, separator.index);
    start = separator.index + separator[0].length;
  }
  yield value.slice(start);
}

export function parseSubtitles(input: string, duration = Infinity): Cue[] {
  const normalized = input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  const vtt = /^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(normalized);
  const cues: Cue[] = [];
  for (const block of subtitleBlocks(normalized)) {
    const lines = block.split("\n");
    if (vtt && /^NOTE(?:[ \t]|$)/.test(lines[0])) continue;
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0) continue;
    const [a, b] = lines[index].split("-->");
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
    const text = subtitleText(
      lines.slice(index + 1).join(" "),
      vtt,
      start,
      originalEnd,
      cues.length + 1,
    );
    if (!text) continue;
    if (cues.length >= PROJECT_LIMITS.cues)
      throw new SubtitleLimitError(
        "A project can contain up to 20,000 captions. Use a shorter transcript or remove some captions first.",
      );
    cues.push({ id: `cue-${cues.length}`, start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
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
function subtitlePayload(text: string) {
  // A blank payload line terminates a cue in both SRT and VTT. Preserve every
  // nonblank line while keeping paragraph spacing from splitting the cue.
  return text
    .split(/\r\n?|\n/)
    .filter((line) => line.trim().length > 0)
    .join("\n")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
export function serializeSubtitles(
  cues: Cue[],
  start = 0,
  end = Infinity,
  vtt = false,
): string {
  const selected = cues.filter((c) => c.end > start && c.start < end);
  return (
    (vtt ? "WEBVTT\n\n" : "") +
    selected
      .map(
        (c, i) =>
          `${i + 1}\n${subtitleTime(Math.max(0, c.start - start), vtt)} --> ${subtitleTime(Math.min(c.end, end) - start, vtt)}\n${subtitlePayload(c.text)}`,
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
    const words = chunk.text.trim().split(/\s+/);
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
        text: group.words.join(" "),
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
    const words = text.split(/\s+/);
    if (
      group &&
      (chunk.speaker !== group.speaker ||
        start - group.end > 0.6 ||
        group.words.length + words.length > maxWords ||
        end - group.start > 3.5)
    )
      flush();
    if (!group) group = { start, end, words: [], speaker: chunk.speaker };
    group.end = end;
    group.words.push(...words);
    if (/[.!?。！？]$/.test(text) || group.words.length >= maxWords) flush();
  }
  flush();
  return output;
}

export function splitCue(cue: Cue, at: number): [Cue, Cue] | null {
  const words = cue.text.trim().split(/\s+/);
  if (at <= cue.start || at >= cue.end || words.length < 2) return null;
  const pivot = Math.max(
    1,
    Math.min(
      words.length - 1,
      Math.round((words.length * (at - cue.start)) / (cue.end - cue.start)),
    ),
  );
  return [
    { ...cue, end: at, text: words.slice(0, pivot).join(" ") },
    {
      ...cue,
      id: `${cue.id}-split`,
      start: at,
      text: words.slice(pivot).join(" "),
    },
  ];
}

/** Split long segments without changing their total duration; new boundaries are estimates. */
export function reflowCues(cues: Cue[], maxWords = 6): Cue[] {
  return cues.flatMap((cue) => {
    const words = cue.text.trim().split(/\s+/).filter(Boolean);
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
    return result;
  });
}
