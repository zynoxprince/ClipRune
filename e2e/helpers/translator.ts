import type { Page } from "@playwright/test";

type Fake = {
  /** What it knows, by whole texts. */
  says: Record<string, string>;
  /** The languages that it can translate into, by their codes. */
  into?: string[];
  /** Whether it has to load something before. */
  isLoaded?: boolean;
  /** It never answers for more texts than these. */
  answers?: number;
};
type Asked = { asked: string[]; answers: number | null };

/** Gives the page a translator, as Chrome has one on computers. */
export const fakeTranslator = (
  page: Page,
  { says, into = ["es"], isLoaded = true, answers = Infinity }: Fake,
) =>
  page.addInitScript(
    ({ says, into, isLoaded, answers }) => {
      const asked: string[] = [];
      const fake = {
        ...{ asked, answers },
        availability: async (pair: { targetLanguage: string }) =>
          !into.includes(pair.targetLanguage)
            ? "unavailable"
            : isLoaded
              ? "available"
              : "downloadable",
        async create(options: { monitor?: (monitor: EventTarget) => void }) {
          const monitor = new EventTarget();
          options.monitor?.(monitor);
          for (const loaded of isLoaded ? [] : [0, 0.5, 1])
            monitor.dispatchEvent(
              Object.assign(new Event("downloadprogress"), { loaded }),
            );
          return {
            async translate(text: string, { signal }: { signal: AbortSignal }) {
              asked.push(text);
              if (fake.answers !== null && asked.length > fake.answers)
                await new Promise((_, reject) =>
                  signal.addEventListener("abort", () => reject(signal.reason)),
                );
              return says[text] ?? `(${text})`;
            },
            destroy() {},
          };
        },
      };
      // The one of this browser would have to load its languages first.
      Object.defineProperty(window, "Translator", { value: fake });
    },
    // Infinity is null once it gets there.
    { says, into, isLoaded, answers: answers as number | null },
  );
/** Lets it answer for everything from now on. */
export const translateTheRest = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { Translator: Asked }).Translator.answers = null;
  });
/** What the page has asked it so far. */
export const askedTranslator = (page: Page): Promise<string[]> =>
  page.evaluate(
    () => (window as unknown as { Translator: Asked }).Translator.asked,
  );
