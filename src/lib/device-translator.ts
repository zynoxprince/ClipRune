import { languageCode, type LanguageName } from "./languages";
import { isClipLine } from "./translate-clips";
import type { Cue } from "./types";

/**
 * Some browsers can translate on the device: free, and nothing leaves it. They
 * load what they need for a pair of languages once.
 */
type Pair = { sourceLanguage: string; targetLanguage: string };
type BrowserTranslator = {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy(): void;
};
type Translators = {
  availability(
    pair: Pair,
  ): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  create(
    options: Pair & {
      signal?: AbortSignal;
      monitor?: (monitor: EventTarget) => void;
    },
  ): Promise<BrowserTranslator>;
};
const translators = () =>
  (globalThis as { Translator?: Partial<Translators> }).Translator;
/** Whether this browser has a translator, for whatever languages. */
export const hasTranslator = () =>
  typeof translators()?.create === "function" &&
  typeof translators()?.availability === "function";

/** The same words in other letters need no translator, whatever the browser. */
export const isRespelling = (from: LanguageName, into: LanguageName) =>
  from === "Hindi" && into === "Hinglish";
/** What captions and lines of clips say if they are written like that. */
export async function respell(
  lines: readonly Cue[],
): Promise<Map<string, string>> {
  const { latinCaptions, latinLine } = await import("./latin-captions");
  const written = lines.filter(isClipLine);
  const { cues } = latinCaptions({
    cues: lines.filter((line) => !isClipLine(line)),
  });
  return new Map([
    ...written.map(({ id, text }) => [id, latinLine(text)] as const),
    ...cues.map(({ id, text }) => [id, text] as const),
  ]);
}

/** Hinglish is Hindi for a translator, and gets its letters here. */
const pairOf = (from: LanguageName, into: LanguageName): Pair => ({
  sourceLanguage: languageCode(from),
  targetLanguage: languageCode(into === "Hinglish" ? "Hindi" : into),
});

/** Some browsers have a translator that never says what it can do. */
const PATIENCE_MS = 6_000;
/** What it takes to translate from one language into another one. */
export type Readiness = "ready" | "download" | "impossible";
export async function askTranslator(
  from: LanguageName,
  into: LanguageName,
): Promise<Readiness> {
  if (isRespelling(from, into)) return "ready";
  if (!hasTranslator()) return "impossible";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), PATIENCE_MS);
  });
  try {
    const pair = pairOf(from, into);
    const answer = await Promise.race([
      (translators() as Translators).availability(pair),
      silence,
    ]);
    if (!answer || answer === "unavailable") return "impossible";
    return answer === "available" ? "ready" : "download";
  } catch {
    return "impossible";
  } finally {
    clearTimeout(timer);
  }
}

/** Someone has to have pressed a button right before, or it may not load. */
export class TranslatorError extends Error {}

/**
 * Translates texts one after the other, and says each as soon as it is known,
 * so that nothing is lost of what is done when somebody stops it.
 */
export async function translateHere(
  texts: readonly string[],
  {
    from,
    into,
    signal,
    onLoading,
    onText,
  }: {
    from: LanguageName;
    into: LanguageName;
    signal: AbortSignal;
    /** How much of a language has come, from 0 to 1. */
    onLoading: (share: number) => void;
    onText: (text: string, index: number) => void;
  },
): Promise<void> {
  if (!hasTranslator())
    throw new TranslatorError("This browser has no translator of its own.");
  const latin =
    into === "Hinglish"
      ? (await import("./latin-captions")).latinTranslation
      : null;
  signal.throwIfAborted();
  let translator: BrowserTranslator;
  try {
    translator = await (translators() as Translators).create({
      ...pairOf(from, into),
      signal,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) => {
          const { loaded } = event as Event & { loaded?: number };
          if (typeof loaded === "number" && !signal.aborted)
            onLoading(Math.min(1, Math.max(0, loaded)));
        });
      },
    });
  } catch (error) {
    signal.throwIfAborted();
    throw new TranslatorError(
      error instanceof Error && error.name === "NotAllowedError"
        ? "Your browser did not let ClipRune use its translator. Press the button once more."
        : `Your browser could not get its translator ready. Check your connection, or choose another way.`,
    );
  }
  try {
    for (const [index, text] of texts.entries()) {
      signal.throwIfAborted();
      const translated = await translator.translate(text, { signal });
      signal.throwIfAborted();
      onText(latin ? latin(translated, text) : translated, index);
    }
  } catch (error) {
    signal.throwIfAborted();
    throw error instanceof TranslatorError
      ? error
      : new TranslatorError(
          "Your browser’s translator stopped. Go on with the rest, or choose another way.",
        );
  } finally {
    translator.destroy();
  }
}
