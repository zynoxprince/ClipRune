import { expect, test, type Page } from "@playwright/test";
import { fromMenu, inMenu } from "./helpers/menu";

const theme = (page: Page) => page.locator("html").getAttribute("data-theme");
/** From 0 for black to 255 for white. */
const brightness = (page: Page) =>
  page.evaluate(() => {
    const color = getComputedStyle(document.body).backgroundColor;
    const parts = color.match(/\d+/g)!.slice(0, 3).map(Number);
    return parts.reduce((sum, part) => sum + part, 0) / 3;
  });

for (const colorScheme of ["light", "dark"] as const)
  test.describe(`on a ${colorScheme} device`, () => {
    test.use({ colorScheme });
    test("the very first picture has the right colors", async ({ page }) => {
      // Without its scripts, a page stays the way it looks while they load.
      await page.route("**/_next/static/**/*.js*", (route) => route.abort());
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Loading your studio…")).toBeVisible();
      if (colorScheme === "dark")
        expect(await brightness(page)).toBeLessThan(40);
      else expect(await brightness(page)).toBeGreaterThan(220);
    });
  });

test("the theme follows the device until somebody chooses another", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()))
      problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const offersLight = async () => {
    await expect(await inMenu(page, "Light theme")).toBeVisible();
    await page.keyboard.press("Escape");
  };
  await offersLight();
  expect(await brightness(page)).toBeLessThan(40);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => theme(page)).toBe("light");

  await fromMenu(page, "Dark theme");
  await expect.poll(() => brightness(page)).toBeLessThan(40);
  await page.reload();
  await offersLight();
  expect(await theme(page)).toBe("dark");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  expect(await theme(page)).toBe("dark");

  // The command menu does it too, and agreeing with the device follows it.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("light theme");
  await page.keyboard.press("Enter");
  await expect.poll(() => theme(page)).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => theme(page)).toBe("dark");
  expect(problems).toEqual([]);
});

test("phones switch themes from the menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await fromMenu(page, "Dark theme");
  await expect.poll(() => brightness(page)).toBeLessThan(40);
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(page.getByLabel("Project name")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
