import { reach } from "./connection";
import type { LanguageName } from "./languages";
import { PROJECT_LIMITS } from "./project-limits";
import type { Passage } from "./translate-captions";
import { isClipLine } from "./translate-clips";
import {
  nextTranslationBatch,
  parseTranslation,
  saidByRun,
} from "./translation";
import { uid, type Cue, type TranslationRun } from "./types";

/**
 * The captions that a model gets to translate in one go, what clips say first.
 * A project keeps them with the answers, so there is a limit to them.
 */
export function sourceOf(
  passages: readonly Passage[],
  isWanted: (cue: Cue) => boolean,
): Cue[] {
  const source = new Map<string, Cue>();
  let characters = 0;
  for (const cue of passages.flatMap(({ captions }) => captions)) {
    const { length } = cue.text;
    if (!isWanted(cue) || length > PROJECT_LIMITS.translatedCharacters)
      continue;
    characters += length;
    if (
      source.size === PROJECT_LIMITS.translationCaptions ||
      characters > PROJECT_LIMITS.translationCharacters
    )
      break;
    source.set(cue.id, { ...cue, translated: undefined });
  }
  // A title in the middle of a talk would only confuse a model.
  const order = (cue: Cue) => Number(!isClipLine(cue));
  return [...source.values()].sort(
    (a, b) => order(a) - order(b) || a.start - b.start,
  );
}

export const newRun = (
  about: Pick<TranslationRun, "model" | "language" | "source">,
): TranslationRun => ({
  ...{ id: uid(), createdAt: Date.now() },
  ...about,
  translated: [],
  status: "pending",
});

/** What a saved run can still do for some captions. */
export type UsefulRun = {
  run: TranslationRun;
  /** What they say in its language, by their ids. */
  texts: Map<string, string>;
  /** Those that nobody has asked a model for yet, in a run that was stopped. */
  open: Cue[];
};
function usesOf(run: TranslationRun, captions: readonly Cue[]): UsefulRun {
  const texts = saidByRun(run, captions);
  const now = new Map(captions.map(({ id, text }) => [id, text]));
  const open = run.source.filter(
    ({ id, text }) => now.get(id) === text && !texts.has(id),
  );
  return { run, texts, open };
}
/** The latest saved run with something that these captions do not have yet. */
export const usefulRun = (
  runs: readonly TranslationRun[],
  language: LanguageName,
  captions: readonly Cue[],
): UsefulRun | undefined =>
  runs
    .filter((run) => run.language === language)
    .map((run) => usesOf(run, captions))
    .findLast(({ texts, open }) => texts.size || open.length);
/** A run without what is not worth to be asked for anymore. */
export function goingOn({ run, open }: UsefulRun): TranslationRun {
  const done = new Set(run.translated.map(({ id }) => id));
  const left = new Set(open.map(({ id }) => id));
  return {
    ...run,
    source: run.source.filter(({ id }) => done.has(id) || left.has(id)),
  };
}

/** Keeps what a model has answered, before anything else is asked. */
export type RunKeeper = {
  save: (run: TranslationRun) => Promise<void>;
  /** Makes sure that there is room for an answer before somebody pays for it. */
  reserve: (id: string, bytes: number) => void;
  release: (id: string) => void;
};
/**
 * Asks a model for every caption of a run that has no answer yet. It says how
 * far it is all the time, and only fails if that could not be saved.
 */
export async function askModel(
  run: TranslationRun,
  {
    key,
    signal,
    keeper,
    onProgress,
  }: {
    key: string;
    signal: AbortSignal;
    keeper: RunKeeper;
    onProgress: (run: TranslationRun) => void;
  },
): Promise<TranslationRun> {
  let current: TranslationRun = { ...run, status: "pending", error: undefined };
  const keep = async () => {
    onProgress(current);
    await keeper.save(current);
  };
  let isReserved = false;
  const release = () => {
    if (isReserved) keeper.release(current.id);
    isReserved = false;
  };
  // Nobody waits for an answer anymore, so nothing needs its room either.
  signal.addEventListener("abort", release);
  try {
    await keep();
    while (current.translated.length < current.source.length) {
      signal.throwIfAborted();
      const cues = nextTranslationBatch(current.source, current.translated);
      if (!cues.length)
        throw new Error(
          "A caption is too long to translate. Shorten it and start a new translation.",
        );
      // Reserve the largest valid response before a paid request starts.
      // 4,000 UTF-16 characters can occupy 24,000 escaped JSON bytes; IDs,
      // structure, status and bounded errors fit in the remaining allowance.
      keeper.reserve(current.id, cues.length * 25_000 + 16 * 1024);
      isReserved = true;
      const answer = fetch("/api/translate", {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: current.model,
          language: current.language,
          cues,
        }),
      });
      const response = await reach(answer, "the server of this studio");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Translation failed.");
      const translated = parseTranslation(
        JSON.stringify({ cues: result.cues }),
        cues,
      );
      const { cost } = result;
      current = {
        ...current,
        translated: [...current.translated, ...translated],
        cost:
          typeof cost === "number" && Number.isFinite(cost) && cost >= 0
            ? (current.cost ?? 0) + cost
            : current.cost,
      };
      await keep();
      // The last answer needs its room until it is saved that all are there.
      if (current.translated.length < current.source.length) release();
    }
    signal.throwIfAborted();
    current = { ...current, status: "complete" };
    await keep();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Translation could not finish.";
    current = {
      ...current,
      status: signal.aborted ? "cancelled" : "error",
      error: signal.aborted ? undefined : message.slice(0, 2000),
    };
    await keep();
  } finally {
    release();
    signal.removeEventListener("abort", release);
  }
  return current;
}
