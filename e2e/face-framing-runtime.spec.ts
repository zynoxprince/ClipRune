import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import type { FaceFramingResponse } from "../src/lib/face-framing-protocol";
import type { SeenStretch } from "../src/lib/face-scan";
import type { Project } from "../src/lib/types";
import { drawnConversation, LEFT, RIGHT } from "./helpers/drawn-people";

// These tests run the real worker with the real models. Nothing that it asks
// for, sees or answers is made up.

type Search = {
  messages: string[];
  seen: SeenStretch[];
  errors: string[];
  terminated: boolean;
};
type SearchWindow = Window & { __faceSearches: Search[] };

async function watch(page: Page, context: BrowserContext, baseURL: string) {
  const { origin } = new URL(baseURL);
  const external: string[] = [];
  const assets: { path: string; status: number }[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await context.route(/^https?:\/\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    external.push(url.href);
    await route.abort("blockedbyclient");
  });
  context.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/face-framing/"))
      assets.push({ path: url.pathname, status: response.status() });
  });
  await page.addInitScript(() => {
    const state = window as unknown as SearchWindow;
    state.__faceSearches = [];
    const searches = new WeakMap<Worker, Search>();
    const NativeWorker = window.Worker;
    // Subclass only to observe messages and cleanup.
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (options?.name !== "cliprune-face-framing") return;
        const search: Search = {
          messages: [],
          seen: [],
          errors: [],
          terminated: false,
        };
        searches.set(this, search);
        state.__faceSearches.push(search);
        this.addEventListener(
          "message",
          ({ data }: MessageEvent<FaceFramingResponse>) => {
            search.messages.push(data.type);
            if (data.type === "seen") search.seen.push(data.stretch);
            if (data.type === "failed") search.errors.push(data.message);
          },
        );
        this.addEventListener("error", (event) =>
          search.errors.push(event.message),
        );
      }
      override terminate() {
        const search = searches.get(this);
        if (search) search.terminated = true;
        super.terminate();
      }
    };
  });
  return {
    /** The only search there was, which has to be over. */
    async search() {
      const searches = await page.evaluate(
        () => (window as unknown as SearchWindow).__faceSearches,
      );
      expect(searches).toHaveLength(1);
      const [search] = searches;
      expect(search).toMatchObject({ errors: [], terminated: true });
      expect(search.messages[0]).toBe("ready");
      expect(search.messages.at(-1)).toBe("done");
      return search;
    },
    /** Each model came once, with one matching engine, and all from here. */
    expectLocalModels() {
      const loaded = assets
        .filter(({ status }) => status >= 200 && status < 300)
        .map(({ path }) => path);
      const said = `Loaded face assets: ${JSON.stringify(assets)}`;
      const models = [
        "blaze_face_short_range.tflite",
        "face_landmarker.task",
      ].map((name) => loaded.filter((file) => file.endsWith(`/${name}`)));
      expect(
        models.map((files) => files.length),
        said,
      ).toEqual([1, 1]);
      const directory = path.posix.dirname(models[0][0]);
      const engines = ["vision_wasm_internal", "vision_wasm_module_internal"];
      expect(
        engines.filter((name) =>
          [".js", ".wasm"].every((ending) =>
            loaded.includes(`${directory}/${name}${ending}`),
          ),
        ),
        said,
      ).toHaveLength(1);
      expect(
        assets.filter(({ status }) => status >= 400),
        said,
      ).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(external).toEqual([]);
    },
  };
}

async function importVideo(page: Page, file: string, name: string) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(file);
  await expect(page.getByLabel("Project name")).toHaveValue(name);
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
}

async function backup(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".cliprune.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(await fs.readFile((await (await waiting).path())!, "utf8"));
}

async function suggest(page: Page) {
  await page
    .getByRole("button", { name: "Suggest face framing", exact: true })
    .click();
  return page.getByRole("dialog", {
    name: "Suggest face framing",
    exact: true,
  });
}

test("the real face worker loads a matching local engine and preserves framing when no faces are found", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const watched = await watch(page, context, baseURL!);
  await importVideo(
    page,
    path.join(process.cwd(), "e2e/fixtures/test-video.mp4"),
    "test-video",
  );
  await page.getByLabel("Clip end seconds").fill("3");
  await page.getByLabel("Clip start seconds").fill("1");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await page.getByLabel("Horizontal focus", { exact: true }).fill("25");
  await page
    .getByRole("button", { name: "Add focus point", exact: true })
    .click();
  const before = await backup(page);
  expect(before.clips[0].appearance?.cropKeyframes).toHaveLength(1);
  const dialog = await suggest(page);
  await expect(dialog.getByRole("status")).toHaveText(
    "No faces detected. Your focus points are unchanged.",
    { timeout: 65_000 },
  );
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip", exact: true }),
  ).toBeDisabled();
  const { seen, messages } = await watched.search();
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ first: 5, last: 15 });
  expect(seen[0].looks).toHaveLength(11);
  expect(seen[0].looks.every(({ faces }) => !faces.length)).toBe(true);
  expect(messages.filter((type) => type === "looked")).toHaveLength(11);
  watched.expectLocalModels();
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  const after = await backup(page);
  expect(after.clips).toEqual(before.clips);
  expect(after.cropKeyframes).toEqual(before.cropKeyframes);
  expect(after.cues).toEqual(before.cues);
});

test("the real models find two drawn people, and the crop turns to whoever talks", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const film = await drawnConversation(context, testInfo);
  const watched = await watch(page, context, baseURL!);
  await importVideo(page, film, "conversation");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  const dialog = await suggest(page);
  await expect(dialog.getByRole("status")).toHaveText(
    /suggested focus points ready to review/,
    { timeout: 65_000 },
  );
  await expect(
    dialog
      .getByRole("list", { name: "Framing review notes" })
      .getByRole("listitem"),
  ).toHaveText([
    "Up to 2 people are there at once. The crop turns once, to whoever seems to talk.",
  ]);
  const { seen } = await watched.search();
  const looks = seen.flatMap((stretch) => stretch.looks);
  // Five a second, from the first picture to the last one.
  expect(looks).toHaveLength(31);
  for (const { faces } of looks) {
    const [left, right] = faces.toSorted((a, b) => a.x - b.x);
    expect(faces).toHaveLength(2);
    expect(Math.abs(left.x + left.width / 2 - LEFT)).toBeLessThan(12);
    expect(Math.abs(right.x + right.width / 2 - RIGHT)).toBeLessThan(12);
    expect(faces.every(({ mouth }) => mouth !== undefined)).toBe(true);
  }
  expect(seen.flatMap(({ cuts }) => cuts)).toEqual([]);
  watched.expectLocalModels();
  await dialog
    .getByRole("button", { name: "Apply to this clip", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const project = await backup(page);
  const points = project.clips[0].appearance!.cropKeyframes!;
  // A crop of 9:16 is 303.75 pixels wide here, and can move by the rest.
  const middle = (time: number) => {
    const { x } = points.findLast((point) => point.time <= time) ?? points[0];
    return 303.75 / 2 + (x / 100) * (960 - 303.75);
  };
  expect(Math.abs(middle(1) - LEFT)).toBeLessThan(40);
  expect(Math.abs(middle(5) - RIGHT)).toBeLessThan(40);
  const turn = points.find(({ x }) => x > 50)!.time;
  expect(Math.abs(turn - 3)).toBeLessThan(0.5);
});
