import type { Page } from "@playwright/test";

/** Where the transcript says how many captions there are. */
export const captionCount = (page: Page, count: number) =>
  count
    ? page.getByPlaceholder(
        `Search ${count} ${count === 1 ? "caption" : "captions"}…`,
      )
    : page.getByRole("heading", { name: "Start with the words." });
