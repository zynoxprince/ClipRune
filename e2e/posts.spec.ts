import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fromMenu } from "./helpers/menu";

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name })
    .click();
const title = (page: Page) => page.getByLabel("Post title");
const caption = (page: Page) => page.getByLabel("Post caption");
const hashtags = (page: Page) => page.getByLabel("Hashtags");

async function openSample(page: Page) {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await openTool(page, "Post");
}
/** A short video with captions and one clip, quick to export. */
async function importClip(page: Page) {
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  await page
    .getByLabel("Or paste a transcript")
    .fill(
      "1\n00:00:00,000 --> 00:00:03,000\nThe best coffee needs a scale.\n\n2\n00:00:03,000 --> 00:00:06,000\nNever guess the amount of coffee again.",
    );
  await button(page, "Use transcript").click();
  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
}

test("a post is drafted on the device, edited, copied and kept", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://localhost"))
      requests.push(request.url());
  });
  await openSample(page);
  await expect(button(page, "Write with AI")).toBeDisabled();
  await button(page, "Draft it").click();
  await expect(page.locator(".toast")).toContainText("Drafted a post");
  await expect(title(page)).toHaveValue("Stop waiting for inspiration");
  await expect(caption(page)).toHaveValue(/^Creativity is a practice/);
  await expect(hashtags(page)).toHaveValue(/#inspiration/);
  expect(requests).toEqual([]);

  // Typing stays as typed, and only becomes tidy when it is finished.
  await hashtags(page).fill("#Focus, deep-work ");
  await expect(hashtags(page)).toHaveValue("#Focus, deep-work ");
  await caption(page).fill("One line of my own.");
  await expect(hashtags(page)).toHaveValue("#Focus #deepwork");
  await button(page, "Copy caption").click();
  await expect(button(page, "Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "One line of my own.\n\n#Focus #deepwork",
  );
  await expect(
    page.getByText("Fits YouTube, Instagram, TikTok, LinkedIn and X."),
  ).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .include(".editor")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);

  // A new draft for every clip leaves the other fields one step behind.
  await page.getByLabel(/Also for the 2 other clips/).check();
  await button(page, "Draft again").click();
  await expect(page.locator(".toast")).toContainText("Drafted 3 posts");
  await expect(caption(page)).toHaveValue(/^Creativity is a practice/);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(caption(page)).toHaveValue("One line of my own.");
  await expect(hashtags(page)).toHaveValue("#Focus #deepwork");

  await expect(page.getByText("Saved on this device").first()).toBeVisible();
  await page.reload();
  await openTool(page, "Post");
  await expect(caption(page)).toHaveValue("One line of my own.");
});

test("an AI model writes posts, and a failure costs none of them", async ({
  page,
}) => {
  const asked: { model: string; messages: { content: string }[] }[] = [];
  let failing = false;
  await page.route("https://openrouter.ai/**", async (route) => {
    asked.push(route.request().postDataJSON());
    if (failing) return route.fulfill({ status: 402, json: {} });
    const posts = [0, 1, 2].map((i) => ({
      i,
      title: `Title ${i}`,
      caption: `Caption ${i} #extra`,
      hashtags: ["#small steps", "makers"],
    }));
    await route.fulfill({
      json: { choices: [{ message: { content: JSON.stringify({ posts }) } }] },
    });
  });
  await openSample(page);
  await fromMenu(page, "AI settings");
  await page.getByLabel("OpenRouter API key").fill("sk-test");
  await button(page, "Save settings").click();
  await page.getByLabel(/Also for the 2 other clips/).check();
  await page.getByLabel(/Wishes for the AI/).fill("Mention my newsletter");
  await button(page, "Write with AI").click();
  await expect(page.locator(".toast")).toContainText("Wrote 3 posts");
  await expect(title(page)).toHaveValue("Title 0");
  await expect(caption(page)).toHaveValue("Caption 0");
  await expect(hashtags(page)).toHaveValue("#smallsteps #makers");
  expect(asked).toHaveLength(1);
  expect(asked[0].messages[1].content).toContain("Mention my newsletter");
  expect(asked[0].messages[1].content).toContain("One small experiment");

  await page.getByText("Permission to start small").first().click();
  await expect(title(page)).toHaveValue("Title 2");
  failing = true;
  await button(page, "Write with AI").click();
  await expect(page.locator(".toast")).toContainText("out of credits");
  await expect(title(page)).toHaveValue("Title 2");
  await expect(button(page, "Write with AI")).toBeEnabled();
});

test("a finished video comes with its post, ready to share", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { __shared: shared });
    Object.assign(navigator, {
      canShare: ({ files }: ShareData) => files?.[0].type === "video/webm",
      share: async ({ files, title, text }: ShareData) => {
        shared.push({
          name: files![0].name,
          size: files![0].size,
          title,
          text,
        });
      },
    });
  });
  await importClip(page);
  await button(page, "Export clip").click();
  await page.getByLabel("Video format", { exact: true }).selectOption("webm");
  const download = page.waitForEvent("download", { timeout: 45_000 });
  await button(page, "Export video").click();
  await (await download).path();
  const post = page.getByRole("region", { name: "Post it" });
  await expect(post).toContainText("The best coffee needs a scale");
  await expect(post).toContainText("#coffee");
  await post.getByRole("button", { name: "Share video" }).click();
  const shared = () =>
    page.evaluate(
      () => (window as unknown as { __shared: unknown[] }).__shared,
    );
  await expect.poll(shared).toEqual([
    {
      name: "Clip 1.webm",
      size: expect.any(Number),
      title: "The best coffee needs a scale",
      text: expect.stringContaining("Never guess the amount of coffee"),
    },
  ]);
  const accessibility = await new AxeBuilder({ page })
    .include("dialog")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);

  // Editing it keeps the draft with the clip.
  await post.getByRole("button", { name: "Edit this post" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(title(page)).toHaveValue("The best coffee needs a scale");
  await expect(button(page, "Undo")).toBeEnabled();
});

test("the picture at the playhead becomes a full HD cover", async ({
  page,
}) => {
  await importClip(page);
  await openTool(page, "Post");
  const cover = page.getByRole("region", { name: "Cover image" });
  const save = async () => {
    const waiting = page.waitForEvent("download");
    await cover.getByRole("button", { name: "Save cover" }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe("Clip 1 cover.jpg");
    const file = (await download.path())!;
    const [width, height] = execFileSync("ffprobe", [
      ...["-v", "error", "-show_entries", "stream=width,height"],
      ...["-of", "csv=p=0", file],
    ])
      .toString()
      .split(",")
      .map(Number);
    expect([width, height]).toEqual([1080, 1920]);
    return execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", file, "-pix_fmt", "gray", "-f", "rawvideo", "-"],
      { maxBuffer: 1e8 },
    );
  };
  /** Rows of the picture, in percent, where two covers are not the same. */
  const changed = (a: Buffer, b: Buffer) => {
    const rows = new Set<number>();
    for (let at = 0; at < a.length; at++)
      if (Math.abs(a[at] - b[at]) > 60)
        rows.add(Math.floor((at / a.length) * 100));
    return [...rows].sort((x, y) => x - y);
  };
  const seek = async (seconds: string) => {
    await page.getByLabel("Video playhead").fill(seconds);
    await expect
      .poll(() =>
        page
          .locator(".source-video")
          .evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeCloseTo(+seconds, 1);
  };
  await seek("2");
  const titled = await save();
  await cover.getByLabel("Title on the cover").uncheck();
  const plain = await save();
  const title = changed(titled, plain);
  expect(title.length).toBeGreaterThan(2);
  expect(title[0]).toBeGreaterThan(8);
  expect(title[title.length - 1]).toBeLessThan(25);
  await cover.getByLabel("Captions on the cover").check();
  const captions = changed(await save(), plain);
  expect(captions.length).toBeGreaterThan(2);
  expect(captions[0]).toBeGreaterThan(50);
  await cover.getByLabel("Captions on the cover").uncheck();
  await seek("5");
  expect(changed(await save(), plain).length).toBeGreaterThan(5);
  const accessibility = await new AxeBuilder({ page })
    .include(".editor")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("a batch export has a text file for every post", async ({ page }) => {
  await importClip(page);
  await openTool(page, "Post");
  await title(page).fill("Scales matter");
  await hashtags(page).fill("coffee");
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  await page.getByLabel("Format", { exact: true }).selectOption("webm");
  await button(page, "Export selected").click();
  const zip = page.getByRole("button", { name: /completed as ZIP/ });
  await expect(zip).toBeEnabled({ timeout: 45_000 });
  const download = page.waitForEvent("download");
  await zip.click();
  const files = unzipSync(
    new Uint8Array(await fs.readFile((await (await download).path())!)),
  );
  expect(Object.keys(files).sort()).toEqual([
    "01 - Clip 1.srt",
    "01 - Clip 1.txt",
    "01 - Clip 1.webm",
    "manifest.json",
  ]);
  expect(strFromU8(files["01 - Clip 1.txt"])).toBe(
    "Scales matter\n\n#coffee\n",
  );
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  expect(manifest.clips[0].post).toEqual({
    title: "Scales matter",
    caption: "",
    hashtags: ["coffee"],
  });
});
