import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { fromMenu, inMenu } from "./helpers/menu";

// What browsers do for an installed app cannot be started from a test, so the
// events and the queue that they use for it are stand-ins here.

const VIDEO = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

type Launch = { targetURL?: string; files: unknown[] };
type AppWindow = Window & { launch(launch: Launch): void };
const queueLaunches = (page: Page) =>
  page.addInitScript(() => {
    const waiting: Launch[] = [];
    let consumer: ((launch: Launch) => void) | undefined;
    const value = {
      setConsumer(next: typeof consumer) {
        consumer = next;
        for (const launch of waiting.splice(0)) next?.(launch);
      },
    };
    // The one that browsers have cannot be assigned to.
    Object.defineProperty(window, "launchQueue", { value });
    (window as unknown as AppWindow).launch = (launch) => {
      if (consumer) consumer(launch);
      else waiting.push(launch);
    };
  });
/** Opens files as if somebody had chosen ClipRune for them. */
async function openFiles(page: Page, names: string[]) {
  const content = (await fs.readFile(VIDEO)).toString("base64");
  await page.evaluate(
    ({ names, content }) => {
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      (window as unknown as AppWindow).launch({
        targetURL: location.origin,
        files: names.map((name) => ({
          getFile: async () => new File([bytes], name, { type: "video/mp4" }),
        })),
      });
    },
    { names, content },
  );
}

test("a file that is opened with the app becomes a project", async ({
  page,
}) => {
  await queueLaunches(page);
  await page.goto("/");
  await openFiles(page, ["First.mp4"]);
  await expect(page.getByLabel("Project name")).toHaveValue("First");
  await expect(button(page, "Clips 0")).toBeVisible();
  // Another one that is opened later gets a project of its own.
  await openFiles(page, ["Second.mp4"]);
  await expect(page.getByLabel("Project name")).toHaveValue("Second");
  await button(page, "Back to projects").click();
  await expect(page.locator(".project-card")).toHaveCount(2);
});

test("files that are opened together can become one project", async ({
  page,
}) => {
  await queueLaunches(page);
  await page.goto("/");
  await openFiles(page, ["Second.mp4", "First.mp4"]);
  const dialog = page.getByRole("dialog", { name: "Several videos at once" });
  await expect(dialog.locator("li strong")).toHaveText([
    "First.mp4",
    "Second.mp4",
  ]);
  await button(page, "Create project").click();
  await expect(button(page, "Clips 2")).toBeVisible();
  await button(page, "Back to projects").click();
  await expect(page.locator(".project-card")).toHaveCount(1);
});

test("an opened file waits until nothing else is going on", async ({
  page,
}) => {
  await queueLaunches(page);
  await page.goto("/");
  await button(page, "Explore a sample").click();
  const name = page.getByLabel("Project name");
  const sample = await name.inputValue();
  await button(page, "Export clip").click();
  await openFiles(page, ["Later.mp4"]);
  // Both would take the place of a dialog that may have started something.
  await page.evaluate(() =>
    (window as unknown as AppWindow).launch({ targetURL: "/?new", files: [] }),
  );
  await expect(page.getByLabel("Video format", { exact: true })).toBeVisible();
  await expect(name).toHaveValue(sample);
  await button(page, "Close dialog").click();
  await expect(name).toHaveValue("Later");
  await expect(
    page.getByRole("dialog").getByLabel("Upload video", { exact: true }),
  ).toBeAttached();
});

test("the shortcut of the app starts a new project, but only once", async ({
  page,
}) => {
  await page.goto("/?new");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("Upload video", { exact: true }),
  ).toBeAttached();
  expect(new URL(page.url()).search).toBe("");
  await page.reload();
  await expect(button(page, "Import a video")).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("sharing says when a file got lost on its way", async ({ page }) => {
  // Without a service worker, which these tests block, nobody can keep it.
  await page.goto("/?shared");
  await expect(page.locator(".toast")).toContainText(
    "The shared file did not get here. Import it instead.",
  );
  expect(new URL(page.url()).search).toBe("");
});

test("installing is one click away when the browser offers it", async ({
  page,
}) => {
  await page.goto("/");
  const install = () => inMenu(page, "Install app");
  await expect(button(page, "Import a video")).toBeVisible();
  await expect(await install()).toHaveCount(0);
  await page.keyboard.press("Escape");
  const offer = () =>
    page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      const prompt = async () => void document.body.classList.add("asked");
      window.dispatchEvent(Object.assign(event, { prompt }));
    });
  await offer();
  await (await install()).click();
  await expect(page.locator("body")).toHaveClass(/asked/);
  await expect(await install()).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Somebody who said no can still change their mind.
  await offer();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("install");
  await page.keyboard.press("Enter");
  await button(page, "Install ClipRune").click();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(page.getByText("Installed as an app.")).toBeVisible();
});

test("the app has a manifest, and colors for the parts around it", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const cdp = await page.context().newCDPSession(page);
  const { errors, url } = await cdp.send("Page.getAppManifest");
  expect(errors).toEqual([]);
  expect(new URL(url).pathname).toBe("/manifest.webmanifest");
  const colors = () =>
    page
      .locator('meta[name="theme-color"]')
      .evaluateAll((all) => all.map((meta) => meta.getAttribute("content")));
  await fromMenu(page, "Dark theme");
  await expect.poll(colors).toEqual(["#121611", "#121611"]);
  // The next visit is dark from the start, whatever the device says.
  await page.reload();
  await expect.poll(colors).toEqual(["#121611", "#121611"]);
});
