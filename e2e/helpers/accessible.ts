import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Lets the device change to its light or dark colors while the page is open. */
export async function showColors(page: Page, colorScheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
}

/** Judges a part of the page, once nothing in it is changing its colors. */
export async function expectAccessible(page: Page, part: string) {
  // What has just begun to change is only known with the next picture.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      ),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        document
          .getAnimations()
          .map(({ effect }) => (effect as KeyframeEffect).target)
          // Whatever is in a closed section never gets to the end of a change.
          .filter((element) => element?.checkVisibility())
          .map((element) => element?.outerHTML.slice(0, 200)),
      ),
    )
    .toEqual([]);
  const { violations } = await new AxeBuilder({ page })
    .include(part)
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(violations).toEqual([]);
}
