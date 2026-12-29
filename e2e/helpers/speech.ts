import type { Page } from "@playwright/test";
import type { Excerpt } from "../../src/lib/excerpts";

/** What the speech model of this page is going to hear, with its times. */
export type Heard = [start: number, end: number, text: string][];
/** What it was asked to listen to. */
export type Asked = {
  duration: number;
  excerpt?: Pick<Excerpt, "duration" | "stretches">;
};

/** Stands in for the speech model, which answers when it is told to. */
export async function fakeSpeech(page: Page, heard: Heard) {
  await page.addInitScript((usual) => {
    const chunksOf = (heard: typeof usual) =>
      heard.map(([start, end, text]) => ({
        text: ` ${text}`,
        timestamp: [start, end],
      }));
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-transcription")
        return new NativeWorker(url, options);
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        postMessage({
          jobId,
          duration,
          excerpt,
        }: { jobId: string } & Record<string, unknown>) {
          const tell = (data: object) =>
            worker.onmessage?.({ data: { jobId, ...data } });
          /** Whoever asks for the next one waits until it is there. */
          const end = (data: object) => {
            Object.assign(window, { __speech: undefined });
            tell(data);
          };
          Object.assign(window, {
            __speech: {
              asked: () => ({ duration, excerpt }),
              part: () => {
                tell({ type: "status", message: "Listening… 50%" });
                tell({ type: "partial", part: { chunks: chunksOf(usual) } });
              },
              fail: (message: string) => end({ type: "error", message }),
              finish: (heard = usual) => {
                const output = { text: "", chunks: chunksOf(heard) };
                end({ type: "complete", output });
              },
            },
          });
        },
        terminate() {},
      };
      return worker;
    } as unknown as typeof Worker;
  }, heard);
  const tell = async (what: string, ...values: (string | Heard)[]) => {
    await page.waitForFunction("window.__speech");
    return page.evaluate(
      ([what, values]) =>
        (
          window as unknown as {
            __speech: Record<string, (...values: unknown[]) => unknown>;
          }
        ).__speech[what](...values),
      [what, values] as const,
    );
  };
  return {
    /** What it is listening to. */
    asked: () => tell("asked") as Promise<Asked>,
    /** Everything was heard, or something else than usual. */
    finish: (heard?: Heard) => tell("finish", ...(heard ? [heard] : [])),
    /** Something is heard while it goes on. */
    part: () => tell("part"),
    fail: (message: string) => tell("fail", message),
  };
}
