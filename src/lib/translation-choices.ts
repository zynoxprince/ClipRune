import { z } from "zod";
import { LANGUAGES, type LanguageName } from "./languages";

/** Who translates: the browser, a model that costs something, or somebody else. */
export const TRANSLATORS = ["device", "ai", "hand"] as const;
export type TranslatorKind = (typeof TRANSLATORS)[number];

const choices = z.object({
  by: z.enum(TRANSLATORS).optional().catch(undefined),
  into: z.enum(LANGUAGES).optional().catch(undefined),
  /** Whether both languages are seen, or only the new one. */
  both: z.boolean().catch(false),
});
/** How somebody likes to translate. It stays in this browser. */
export type TranslationChoices = z.infer<typeof choices>;

const KEY = "cliprune:translation";
export function readTranslationChoices(): TranslationChoices {
  let stored: unknown;
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    // Unreadable or not allowed: everybody starts with the usual ones.
  }
  return choices.catch(() => choices.parse({})).parse(stored);
}
export function keepTranslationChoices(next: TranslationChoices) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // They are only a convenience.
  }
}

/** The language that somebody most likely wants, if they have not said it. */
export const usualTarget = (
  from: LanguageName | undefined,
  { into }: Pick<TranslationChoices, "into">,
): LanguageName =>
  into && into !== from ? into : from === "Spanish" ? "English" : "Spanish";
