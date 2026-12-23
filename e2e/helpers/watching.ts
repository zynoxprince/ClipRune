import { expect, type Page } from "@playwright/test";

/** Whoever watches the screen cannot tell what they saw before this is called. */
export async function holdWatching(page: Page) {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const held: (() => void)[] = [];
    let open = false;
    Object.assign(window, {
      __watch: () => {
        open = true;
        held.splice(0).forEach((tell) => tell());
      },
    });
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      const worker = new NativeWorker(url, options);
      if (options?.name !== "cliprune-screen-changes") return worker;
      let hear: ((event: MessageEvent) => void) | null = null;
      worker.addEventListener("message", (event) => {
        const isNews = event.data.type === "seen" || event.data.type === "done";
        if (open || !isNews) hear?.(event);
        else held.push(() => hear?.(event));
      });
      Object.defineProperty(worker, "onmessage", {
        set: (next: typeof hear) => void (hear = next),
      });
      return worker;
    } as unknown as typeof Worker;
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { __watch: () => void }).__watch(),
    );
}
/** The film is really watched, which takes long on a busy machine. */
export const WATCHED = { timeout: 30_000 };
export const says = (page: Page, message: string) =>
  expect(page.getByText(message)).toBeVisible(WATCHED);
/** The list of clips tells what is going on, and on wide screens the panel. */
export const watching = (page: Page) =>
  page
    .getByText(/^Watching the screen… \d+%$/)
    .filter({ visible: true })
    .last();
export const stop = (page: Page, what: string) =>
  page
    .getByRole("button", { name: `Stop ${what}`, exact: true })
    .filter({ visible: true })
    .last();
