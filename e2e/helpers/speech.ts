import type { Page } from "@playwright/test";

/** What the speech model of this page is going to hear, with its times. */
export type Heard = [start: number, end: number, text: string][];

/** Stands in for the speech model, which answers when it is told to. */
export async function fakeSpeech(page: Page, heard: Heard) {
  await page.addInitScript((heard) => {
    const chunks = heard.map(([start, end, text]) => ({
      text: ` ${text}`,
      timestamp: [start, end],
    }));
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-transcription")
        return new NativeWorker(url, options);
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        postMessage({ jobId }: { jobId: string }) {
          const tell = (data: object) =>
            worker.onmessage?.({ data: { jobId, ...data } });
          Object.assign(window, {
            __speech: {
              part: () => tell({ type: "partial", part: { chunks } }),
              fail: (message: string) => tell({ type: "error", message }),
              finish: () =>
                tell({ type: "complete", output: { text: "", chunks } }),
            },
          });
        },
        terminate() {},
      };
      return worker;
    } as unknown as typeof Worker;
  }, heard);
  const tell = async (what: string, ...values: string[]) => {
    await page.waitForFunction("window.__speech");
    await page.evaluate(
      ([what, ...values]) =>
        (
          window as unknown as {
            __speech: Record<string, (...values: string[]) => void>;
          }
        ).__speech[what](...values),
      [what, ...values],
    );
  };
  return {
    /** Everything was heard. */
    finish: () => tell("finish"),
    /** Something is heard while it goes on. */
    part: () => tell("part"),
    fail: (message: string) => tell("fail", message),
  };
}
