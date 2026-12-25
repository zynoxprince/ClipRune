import type { Page } from "@playwright/test";

/** Hears everything, but keeps it until somebody calls `tellWhatIsHeard`. */
export const keepsWhatIsHeard = (page: Page) =>
  page.addInitScript(() => {
    const kept: (() => void)[] = [];
    let isTold = false;
    const descriptor = Object.getOwnPropertyDescriptor(
      Worker.prototype,
      "onmessage",
    )!;
    Object.defineProperty(Worker.prototype, "onmessage", {
      ...descriptor,
      set(this: Worker, listener: (event: MessageEvent) => void) {
        descriptor.set!.call(this, (event: MessageEvent) => {
          if (isTold || event.data?.type !== "heard") listener(event);
          else kept.push(() => listener(event));
        });
      },
    });
    Object.assign(window, {
      __tell() {
        isTold = true;
        for (const tell of kept.splice(0)) tell();
      },
    });
  });
export const tellWhatIsHeard = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tell(): void }).__tell());
