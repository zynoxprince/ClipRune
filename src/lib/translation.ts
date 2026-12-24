import { z } from "zod";
import { LANGUAGES, type LanguageName } from "./languages";
import { translate } from "./caption-languages";
import { PROJECT_LIMITS } from "./project-limits";
import type { Cue, TranslationRun } from "./types";

/** What people call Hinglish is written in more than one way. */
const HINGLISH =
  "Hinglish: everyday spoken Hindi in Latin letters, spelled the way people write it in chats (such as “kya aap jante hain”), with common English words kept in English, and without any Devanagari letters";
/** A language as a model has to be asked for it. */
export const inWords = (language: LanguageName) =>
  language === "Hinglish" ? HINGLISH : language;
const lineSchema = z.object({
  id: z.string().min(1).max(150),
  text: z.string().trim().min(1).max(PROJECT_LIMITS.translatedCharacters),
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
/** What a saved translation says of captions that are still the same. */
export function saidByRun(
  { source, translated }: Pick<TranslationRun, "source" | "translated">,
  cues: readonly Cue[],
): Map<string, string> {
  const texts = new Map(translated.map(({ id, text }) => [id, text]));
  const before = new Map(source.map(({ id, text }) => [id, text]));
  return new Map(
    cues.flatMap(({ id, text }) => {
      const said = before.get(id) === text && texts.get(id);
      return said ? [[id, said] as const] : [];
    }),
  );
}
/**
 * Translations once took the place of what was said. Captions get their own
 * words back, and keep the others as what they say in that language.
 */
export function withOriginals(
  cues: readonly Cue[],
  { source, translated, language }: TranslationRun,
): Cue[] {
  const texts = new Map(translated.map(({ id, text }) => [id, text]));
  const before = new Map(source.map((cue) => [cue.id, cue]));
  return cues.map((cue) => {
    const said = before.get(cue.id);
    return !said || said.text === cue.text || texts.get(cue.id) !== cue.text
      ? cue
      : translate(
          { ...cue, text: said.text, keywords: said.keywords },
          language,
          cue.text,
        );
  });
}
