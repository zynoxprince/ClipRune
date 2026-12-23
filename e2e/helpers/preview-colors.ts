import type { Page } from "@playwright/test";

/** A place in a picture, in shares of it. */
export type Point = readonly [x: number, y: number];
/** Each color that is far from the others, by its strongest part. */
export const colorOf = (rgb: readonly number[]) => {
  const [first, second] = [...rgb].sort((a, b) => b - a);
  return first - second < 60
    ? "mixed"
    : (["red", "green", "blue"] as const)[rgb.indexOf(first)];
};
/** The colors at some places of the preview. */
export async function colors(page: Page, ...places: readonly Point[]) {
  const found = await page
    .locator(".preview-canvas")
    .evaluate((element, places) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      return places.map(([x, y]) => [
        ...context
          .getImageData(canvas.width * x, canvas.height * y, 1, 1)
          .data.slice(0, 3),
      ]);
    }, places);
  return found.map(colorOf);
}

/**
 * Looks at the middle of every picture that the preview shows from now on. What
 * is returned says which colors were there, each of them once.
 */
export async function watchColors(page: Page) {
  await page.evaluate(() => {
    const canvas =
      document.querySelector<HTMLCanvasElement>(".preview-canvas")!;
    const context = canvas.getContext("2d")!;
    const seen: number[][] = [];
    Object.assign(window, { seen });
    const look = () => {
      const [x, y] = [canvas.width / 2, canvas.height / 2];
      seen.push([...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
      requestAnimationFrame(look);
    };
    look();
  });
  return async () => {
    const seen = await page.evaluate<number[][]>("window.seen");
    return [...new Set(seen.map(colorOf))];
  };
}
