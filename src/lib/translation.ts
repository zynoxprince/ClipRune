import { z } from "zod";
import type { Cue } from "./types";
export const LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Hindi",
  "Hinglish",
  "Portuguese",
  "Italian",
  "Japanese",
  "Chinese",
  "Arabic",
  "Russian",
  "Korean",
  "Dutch",
] as const;
export type Language = (typeof LANGUAGES)[number];
/** What people call Hinglish is written in more than one way. */
const HINGLISH =
  "Hinglish: everyday spoken Hindi in Latin letters, spelled the way people write it in chats (such as “kya aap jante hain”), with common English words kept in English, and without any Devanagari letters";
/** A language as a model has to be asked for it. */
export const inWords = (language: Language) =>
  language === "Hinglish" ? HINGLISH : language;
const lineSchema = z.object({
  id: z.string().min(1).max(150),
  text: z.string().trim().min(1).max(4000),
});
export const translationSchema = z
  .object({
    model: z.string().regex(/^[a-zA-Z0-9_.:/-]{3,150}$/),
    language: z.enum(LANGUAGES),
    cues: z.array(lineSchema).min(1).max(30),
  })
  .refine(
    (d) =>
      new Set(d.cues.map((c) => c.id)).size === d.cues.length &&
      d.cues.reduce((n, c) => n + c.text.length, 0) <= 8000,
  );
export function parseTranslation(
  content: string,
  source: Pick<Cue, "id" | "text">[],
) {
  const parsed = z.object({ cues: z.array(lineSchema).max(30) }).parse(
    JSON.parse(
      content
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim(),
    ),
  );
  const byId = new Map(parsed.cues.map((c) => [c.id, c.text]));
  if (
    parsed.cues.length !== source.length ||
    byId.size !== source.length ||
    source.some((c) => !byId.has(c.id))
  )
    throw new Error("Translation must include each caption exactly once.");
  return source.map((c) => ({ id: c.id, text: byId.get(c.id)! }));
}
export function nextTranslationBatch(
  source: Cue[],
  translated: { id: string; text: string }[],
) {
  const done = new Set(translated.map((c) => c.id));
  const batch: { id: string; text: string }[] = [];
  let length = 0;
  for (const cue of source) {
    if (done.has(cue.id)) continue;
    if (batch.length === 30 || length + cue.text.length > 8000) break;
    batch.push({ id: cue.id, text: cue.text });
    length += cue.text.length;
  }
  return batch;
}
export function sameCaptionSource(a: Cue[], b: Cue[]) {
  return (
    a.length === b.length &&
    a.every(
      (c, i) =>
        c.id === b[i].id &&
        c.text === b[i].text &&
        c.start === b[i].start &&
        c.end === b[i].end,
    )
  );
}
