import type { Cue } from "./types";
export function formatTime(seconds: number, precise = false): string {
  const value = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hours = Math.floor(value / 3600);
  return (
    `${hours ? `${hours}:` : ""}${String(Math.floor(value / 60) % 60).padStart(2, "0")}` +
    `:${Math.floor(value % 60)
      .toString()
      .padStart(2, "0")}${precise ? "." + Math.floor((value % 1) * 10) : ""}`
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
export function parseSubtitles(input: string, duration = Infinity): Cue[] {
  const normalized = input
    .replace(/^\uFEFF/, "")
    .replace(/\r/g, "")
    .trim();
  const cues: Cue[] = [];
  for (const block of normalized.split(/\n\s*\n/)) {
    const lines = block.split("\n");
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0) continue;
    const [a, b] = lines[index].split("-->");
    const start = parseTime(a),
      end = Math.min(parseTime(b.trim().split(/\s/)[0]), duration);
    const text = lines
      .slice(index + 1)
      .join(" ")
      .replace(/<[^>]*>/g, "")
      .trim();
    if (
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 0 &&
      end > start &&
      text
    )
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
    .join("\n");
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
      text,
      timestamp: [
        start + ((end - start) * i) / words.length,
        start + ((end - start) * (i + 1)) / words.length,
      ],
    }));
  });
  const output: Cue[] = [];
  let group: { start: number; end: number; words: string[] } | null = null;
  const flush = () => {
    if (group && group.end > group.start && group.words.length)
      output.push({
        id: `speech-${output.length}`,
        start: group.start,
        end: group.end,
        text: group.words.join(" "),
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
      (start - group.end > 0.6 ||
        group.words.length + words.length > maxWords ||
        end - group.start > 3.5)
    )
      flush();
    if (!group) group = { start, end, words: [] };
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
