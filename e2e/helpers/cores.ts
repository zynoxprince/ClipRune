import type { Page } from "@playwright/test";

/**
 * How many processor cores this device has. With four or more, ClipRune listens
 * to a short video by itself; with less, only when somebody asks for that.
 */
export const haveCores = (page: Page, count: number) =>
  page.addInitScript(
    (count) =>
      Object.defineProperty(navigator, "hardwareConcurrency", {
        get: () => count,
      }),
    count,
  );
