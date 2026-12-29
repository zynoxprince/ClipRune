import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { getSpeechModel } from "../src/lib/speech-models";
import { expectAccessible } from "./helpers/accessible";
import { drawnConversation } from "./helpers/drawn-people";
import { colors } from "./helpers/preview-colors";
import {
  keptVersion,
  startStudio,
  waitUntilKept,
} from "./helpers/studio-server";
import { fromMenu, unfold } from "./helpers/menu";

// Everywhere else, tests get every file from the server.
test.use({ serviceWorkers: "allow" });
test.beforeEach(async ({ request }) => {
  const { "cache-control": caching = "" } = (await request.get("/")).headers();
  test.skip(
    !caching.includes("s-maxage"),
    "Only a production build stays on the device.",
  );
});

const VIDEO = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const studio = (page: Page) => page.getByRole("dialog");
const tools = (page: Page) =>
  page.getByRole("list", { name: "What works offline" }).getByRole("listitem");

async function importVideo(page: Page, file: string) {
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(file);
  await button(page, "Clips 0").click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
}
async function exportClip(
  page: Page,
  format: "mp4" | "webm" | "mp3",
  file: string,
  method = "auto",
) {
  await button(page, "Export clip").click();
  const choose = (label: string, value: string) =>
    page.getByLabel(label, { exact: true }).selectOption(value);
  if (format === "mp3") {
    await button(page, "Only the sound").click();
    await choose("Sound format", format);
  } else {
    await choose("Video format", format);
    await unfold(page, "If something looks wrong");
    await choose("Export method", method);
  }
  const waiting = page.waitForEvent("download", { timeout: 90_000 });
  await button(page, /^Export (video|sound)$/).click();
  await (await waiting).saveAs(file);
  await button(page, "Close dialog").click();
  const answer = execFileSync("ffprobe", [
    ...["-v", "error", "-of", "json", "-show_streams", file],
  ]);
  const { streams }: { streams: { codec_name: string }[] } = JSON.parse(
    answer.toString(),
  );
  return streams.map(({ codec_name }) => codec_name).toSorted();
}
/** As if the speech model had been used before. It is not a part of the app. */
const haveSpeechModel = (page: Page) =>
  page.evaluate(
    async ({ repository, revision }) => {
      const store = await caches.open("transformers-cache");
      for (const file of [
        "onnx/encoder_model_quantized.onnx",
        "onnx/decoder_model_merged_quantized.onnx",
        "preprocessor_config.json",
        "tokenizer.json",
      ])
        await store.put(
          `https://huggingface.co/${repository}/resolve/${revision}/${file}`,
          new Response("a stand-in"),
        );
    },
    { ...getSpeechModel("tiny") },
  );

test("the studio opens and exports without a connection", async ({
  page,
  context,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await waitUntilKept(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".toast")).toContainText(
    "You are offline. Everything on this device goes on working.",
  );
  await expect(button(page, "Working offline")).toBeVisible();
  // Speech recognition is much slower without shared memory.
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await importVideo(page, VIDEO);
  // Nothing of the exporter had been loaded before.
  expect(
    await exportClip(page, "webm", testInfo.outputPath("offline.webm")),
  ).toEqual(["opus", "vp9"]);
  // A recording removes noise in the audio thread, which loads its own file.
  await button(page, "Sound").click();
  await page
    .getByRole("group", { name: "Background noise" })
    .getByRole("button", { name: "Remove" })
    .click();
  const recorded = testInfo.outputPath("recorded.webm");
  expect(await exportClip(page, "webm", recorded, "capture")).toContain("opus");
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  expect(errors).toEqual([]);
});

test("one click brings all tools, which then need no connection", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(180_000);
  const film = await drawnConversation(context, testInfo);
  await page.goto("/");
  await haveSpeechModel(page);
  await fromMenu(page, "Install or use offline");
  await expect(tools(page)).toHaveText([
    "Editing, previews and WebM exportsReady",
    /^Exporting MP4 and MP3\d+ MB$/,
    /^Finding faces and people\d+ MB$/,
    /^Transcribing with Whisper Tiny\d+ MB$/,
  ]);
  await page.getByRole("button", { name: /^Get everything ready · / }).click();
  await expect(tools(page)).toHaveText(Array(4).fill(/Ready$/), {
    timeout: 60_000,
  });
  await expect(page.getByRole("button", { name: /^Get every/ })).toHaveCount(0);
  await button(page, "Close dialog").click();

  await context.setOffline(true);
  await page.reload();
  await importVideo(page, film);
  await button(page, "Layout").click();
  await button(page, "Suggest face framing").click();
  await expect(studio(page).getByRole("status")).toHaveText(
    /suggested focus points ready to review/,
    { timeout: 65_000 },
  );
  await button(page, "Apply to this clip").click();
  await expect(studio(page)).toHaveCount(0);
  await button(page, "Effects").click();
  await page
    .getByRole("group", { name: "Behind people" })
    .getByRole("button", { name: "Color", exact: true })
    .click();
  await button(page, "Green screen").click();
  await expect.poll(() => colors(page, [0.05, 0.05])).toEqual(["green"]);
  await page.getByLabel("Clip end seconds").fill("2");
  expect(
    await exportClip(page, "mp4", testInfo.outputPath("offline.mp4")),
  ).toEqual(["h264"]);
  await page.goto("/");
  await importVideo(page, VIDEO);
  await page.getByLabel("Clip end seconds").fill("2");
  expect(
    await exportClip(page, "mp3", testInfo.outputPath("offline.mp3")),
  ).toEqual(["mp3"]);

  // They only make room again while something could bring them back.
  await page.goto("/");
  await expect(page.locator(".project-card").first()).toBeVisible();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await expect(button(page, "New project")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(viewport);
  await button(page, "Working offline").click();
  const remove = page.getByRole("button", { name: /^Remove the tools that/ });
  await expect(remove).toBeDisabled();
  await context.setOffline(false);
  await remove.click();
  await expect(tools(page)).toHaveText([/Ready$/, ...Array(3).fill(/MB$/)]);
  await expect(remove).toHaveCount(0);
});

test("a tool that is not here yet says what it needs", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await waitUntilKept(page);
  await context.setOffline(true);
  await importVideo(page, VIDEO);
  await button(page, "Export clip").click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  await button(page, "Export video").click();
  await expect(studio(page).getByRole("alert")).toContainText(
    "The MP4 converter is not on this device yet. Connect to the internet once to get it.",
    { timeout: 60_000 },
  );
});

test("a new version takes the place of the last one", async ({ page }) => {
  const server = await startStudio();
  await page.goto(server.address);
  await waitUntilKept(page);
  const build = page.locator('meta[name="build"]');
  await expect(build).toHaveCount(0);
  server.update("second");
  server.asked.length = 0;
  await page.reload();
  await expect(build).toHaveAttribute("content", "second");
  await expect.poll(() => keptVersion(page)).toBe("second");
  // Everything else was here. Browsers always look for a new service worker,
  // but not before they have shown the page.
  await expect
    .poll(() => [
      ...new Set(server.asked.filter((asked) => asked.includes("/_next/"))),
    ])
    .toEqual(["GET /_next/static/service-worker/sw.js"]);
  server.disappear();
  await page.reload();
  await expect(build).toHaveAttribute("content", "second");
  await expect(button(page, "Import a video")).toBeVisible();
  server.close();
});

test("another app at the same address gets it for itself", async ({ page }) => {
  const server = await startStudio();
  await page.goto(server.address);
  await waitUntilKept(page);
  server.show("/", "<title>Another app</title>");
  await page.reload();
  await expect(page).toHaveTitle("Another app");
  await expect
    .poll(() =>
      page.evaluate(async () => [
        (await navigator.serviceWorker.getRegistrations()).length,
        (await caches.keys()).length,
      ]),
    )
    .toEqual([0, 0]);
  server.disappear();
  await expect(page.reload()).rejects.toThrow();
  server.close();
});

test("a shared video opens in the studio and never reaches the server", async ({
  page,
}) => {
  const server = await startStudio();
  // Another app that shares a file sends it in the same way.
  server.show(
    "/another-app",
    '<form method="post" enctype="multipart/form-data" action="/share"><input type="file" name="file" multiple><button>Share</button></form>',
  );
  await page.goto(server.address);
  await waitUntilKept(page);
  await page.goto(`${server.address}another-app`);
  await page.locator("input").setInputFiles(VIDEO);
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  expect(page.url()).toMatch(/\?project=[\w-]+$/);
  await page.goto(server.address);
  await expect(page.locator(".project-card")).toHaveCount(1);
  // Several of them arrive together.
  await page.goto(`${server.address}another-app`);
  await page.locator("input").setInputFiles([VIDEO, VIDEO]);
  await page.getByRole("button", { name: "Share" }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Several videos at once" })
      .getByText("test-video.mp4"),
  ).toHaveCount(2);
  expect(server.asked.filter((asked) => asked.startsWith("POST"))).toEqual([]);
  server.close();
});

for (const colorScheme of ["light", "dark"] as const)
  test(`phones find all of this in the ${colorScheme} studio`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await fromMenu(page, "Install or use offline");
    await expect(tools(page)).toHaveCount(4);
    await expectAccessible(page, "dialog");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await button(page, "See what your projects take up").click();
    await button(
      page,
      "See what ClipRune itself keeps to work offline",
    ).click();
    await expect(tools(page)).toHaveCount(4);
  });
