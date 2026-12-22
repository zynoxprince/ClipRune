import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { createProject, type Project } from "../src/lib/types";
import {
  asked,
  fakeFaceWorkers,
  faceWorkers,
  letGo,
  showPeople,
  tell,
  type Somebody,
} from "./helpers/face-worker";

type RevokedWindow = Window & { __faceRevokedUrls: string[] };

/** Walks from the red third of the picture through green into blue. */
const WALKER: Somebody = {
  path: [
    [1, 160],
    [3, 800],
  ],
};

async function installHarness(page: Page) {
  await fakeFaceWorkers(page);
  await page.addInitScript(() => {
    const state = window as unknown as RevokedWindow;
    state.__faceRevokedUrls = [];
    const nativeRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = function (url) {
      state.__faceRevokedUrls.push(url);
      nativeRevoke.call(this, url);
    };
  });
}

async function setup(page: Page, testInfo: TestInfo) {
  await installHarness(page);
  const source = testInfo.outputPath("face-colors.mp4");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=0xff0000:size=960x540:rate=30:duration=4",
    "-vf",
    "drawbox=x=320:y=0:w=320:h=540:color=0x00ff00:t=fill,drawbox=x=640:y=0:w=320:h=540:color=0x0000ff:t=fill",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    source,
  ]);
  const project: Project = {
    ...createProject("Face framing ownership", 4, "face-colors.mp4", 960, 540),
    captionStyle: "none",
    cropKeyframes: [
      { time: 0, x: 50, y: 50 },
      { time: 4, x: 50, y: 50 },
    ],
    cues: [
      {
        id: "caption",
        start: 0,
        end: 4,
        text: "Keep the existing transcript.",
      },
    ],
    clips: [
      {
        id: "selected",
        title: "Selected face clip",
        start: 1,
        end: 3,
        appearance: {
          accent: "#ccddff",
          cropKeyframes: [
            { time: 1, x: 0, y: 50 },
            { time: 3, x: 0, y: 50 },
          ],
        },
      },
      {
        id: "other",
        title: "Other clip keeps its framing",
        start: 0,
        end: 2,
        appearance: { cropX: 75, cropKeyframes: [] },
      },
    ],
  };
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file", { exact: true }).setInputFiles({
    name: "faces.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(source);
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Suggest face framing", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Video playhead", { exact: true }).fill("2.4");
  await expect
    .poll(() =>
      page
        .locator(".source-video")
        .evaluate((element) => (element as HTMLVideoElement).currentTime),
    )
    .toBeCloseTo(2.4, 4);
  return { source, project };
}

async function backup(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".cliprune.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(await fs.readFile((await (await waiting).path())!, "utf8"));
}

async function open(page: Page) {
  await page
    .getByRole("button", { name: "Suggest face framing", exact: true })
    .click();
  return page.getByRole("dialog", {
    name: "Suggest face framing",
    exact: true,
  });
}

/** Opens the dialog, which has to look at the clip from 1 to 3 seconds. */
async function start(page: Page, index: number, last = 15) {
  const dialog = await open(page);
  expect(await asked(page, index)).toEqual([{ first: 5, last }]);
  return dialog;
}

const revoked = (page: Page, url: string | null) =>
  page.evaluate(
    (url) =>
      (window as unknown as RevokedWindow).__faceRevokedUrls.includes(url!),
    url,
  );

async function color(canvas: Locator) {
  return canvas.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const pixel = Array.from(
      canvas
        .getContext("2d")!
        .getImageData(canvas.width / 2, canvas.height / 3, 1, 1).data,
    ).slice(0, 3);
    const greatest = Math.max(...pixel),
      index = pixel.indexOf(greatest);
    return greatest > 200 &&
      pixel.every((value, channel) => channel === index || value < 40)
      ? index
      : -1;
  });
}

test("face analysis progress can be cancelled by every close control and late results stay ignored", async ({
  page,
}, testInfo) => {
  const modelRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/face-framing/"))
      modelRequests.push(request.url());
  });
  const { project } = await setup(page, testInfo);
  for (const [index, close] of ["button", "escape", "close"].entries()) {
    const dialog = await start(page, index);
    await expect(
      dialog.getByRole("button", { name: "Apply to this clip" }),
    ).toBeDisabled();
    await expect(dialog.getByRole("status")).toContainText(
      "Loading the face model",
    );
    await tell(
      page,
      index,
      { type: "ready" },
      { type: "looked" },
      { type: "looked" },
    );
    await expect(dialog.getByRole("progressbar")).toHaveAttribute("value", "2");
    await expect(dialog.getByRole("status")).toContainText(
      "Looking for faces… 18%",
    );
    await expect(
      dialog.getByRole("button", { name: "Play preview" }),
    ).toBeEnabled();
    const privateUrl = await dialog.locator("video").getAttribute("src");
    expect(privateUrl).not.toBe(
      await page.locator(".source-video").getAttribute("src"),
    );
    if (close === "escape") await page.keyboard.press("Escape");
    else
      await dialog
        .getByRole("button", {
          name: close === "button" ? "Cancel analysis" : "Close dialog",
          exact: true,
        })
        .click();
    await expect(dialog).toHaveCount(0);
    await letGo(page, index);
    expect((await faceWorkers(page))[index].commands).toEqual(["look", "stop"]);
    expect(await revoked(page, privateUrl)).toBe(true);
    await showPeople(page, index, [WALKER]);
    await tell(page, index, {
      type: "failed",
      message: "Old failure must not reopen the dialog.",
    });
    await expect(dialog).toHaveCount(0);
    expect((await backup(page)).clips).toEqual(project.clips);
  }
  expect(modelRequests).toEqual([]);
});

test("face proposals preview independently and apply only to the selected clip through undo, backup and reload", async ({
  page,
}, testInfo) => {
  const { project } = await setup(page, testInfo);
  const dialog = await start(page, 0);
  await showPeople(page, 0, [WALKER]);
  await letGo(page, 0);
  await expect(dialog.getByRole("status")).toHaveText(
    /^\d+ suggested focus points ready to review\.$/,
  );
  await expect(
    dialog
      .getByRole("list", { name: "Framing review notes" })
      .getByRole("listitem"),
  ).toHaveText(["The crop stays with whoever is there, and follows along."]);
  const scrub = dialog.getByLabel("Preview position in source video");
  await expect(scrub).toHaveAttribute("min", "1");
  await expect(scrub).toHaveAttribute("max", "3");
  await expect(scrub).toBeEnabled();
  await scrub.fill("2");
  const canvas = dialog.locator(".preview-canvas");
  await expect.poll(() => color(canvas)).toBe(1);
  const original = dialog.getByRole("button", {
    name: "Original",
    exact: true,
  });
  await original.focus();
  await page.keyboard.press("Enter");
  await expect(original).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => color(canvas)).toBe(0);
  await dialog.getByRole("button", { name: "Suggested", exact: true }).click();
  await expect.poll(() => color(canvas)).toBe(1);
  await scrub.focus();
  await page.keyboard.press("Home");
  await expect(scrub).toHaveValue("1");
  await expect.poll(() => color(canvas)).toBe(0);
  await page.keyboard.press("End");
  await expect(scrub).toHaveValue("3");
  await expect.poll(() => color(canvas)).toBe(2);
  await scrub.fill("1.5");
  await dialog
    .getByRole("button", { name: "Play preview", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Pause preview", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      dialog.locator("video").evaluate((element) => {
        const video = element as HTMLVideoElement;
        return video.paused && Math.abs(video.currentTime - 3) < 0.001;
      }),
    )
    .toBe(true);
  await expect(scrub).toHaveValue("3");
  expect(
    await page
      .locator(".source-video")
      .evaluate((element) => (element as HTMLVideoElement).currentTime),
  ).toBeCloseTo(2.4, 4);
  await expect(page.getByLabel("Video playhead", { exact: true })).toHaveValue(
    "2.4",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const apply = dialog.getByRole("button", {
    name: "Apply to this clip",
    exact: true,
  });
  // The result and its picture can be seen together with what to do about
  // them, and nothing ends up underneath the sticky actions.
  const actionsTop = async () => (await apply.locator("..").boundingBox())!.y;
  const bottomOf = async (part: Locator) => {
    const box = (await part.boundingBox())!;
    return box.y + box.height;
  };
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
  });
  for (const part of [
    dialog.getByRole("region", { name: "Analysis results" }),
    canvas,
  ]) {
    await expect(part).toBeInViewport({ ratio: 1 });
    expect(await bottomOf(part)).toBeLessThanOrEqual(await actionsTop());
  }
  await dialog.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const size = dialog.getByText(/about 16 MB of model and engine files/);
  for (const part of [scrub, size]) {
    await expect(part).toBeInViewport({ ratio: 1 });
    expect(await bottomOf(part)).toBeLessThanOrEqual(await actionsTop());
  }
  await expect(apply).toBeInViewport({ ratio: 1 });
  for (const button of [
    apply,
    original,
    dialog.getByRole("button", { name: "Discard", exact: true }),
  ])
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .include("dialog")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("face-framing-mobile.png"),
    fullPage: true,
  });
  const privateUrl = await dialog.locator("video").getAttribute("src");
  await apply.click();
  await expect(dialog).toHaveCount(0);
  expect(await revoked(page, privateUrl)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  const saved = await backup(page);
  expect(saved.cropKeyframes).toEqual(project.cropKeyframes);
  expect(saved.cues).toEqual(project.cues);
  expect(saved.clips[1]).toEqual(project.clips[1]);
  const points = saved.clips[0].appearance!.cropKeyframes!;
  expect(points[0]).toMatchObject({ time: 1, y: 50 });
  expect(points[0].x).toBeLessThan(10);
  expect(points.at(-1)!.time).toBe(3);
  expect(points.at(-1)!.x).toBeGreaterThan(90);
  expect(saved.clips[0]).toEqual({
    ...project.clips[0],
    appearance: { ...project.clips[0].appearance, cropKeyframes: points },
  });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await backup(page)).clips).toEqual(project.clips);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  expect((await backup(page)).clips).toEqual(saved.clips);
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  expect((await backup(page)).clips).toEqual(saved.clips);
  await page.getByLabel("Video playhead", { exact: true }).fill("3");
  await expect.poll(() => color(page.locator(".preview-canvas"))).toBe(2);
});

test("a clip without faces keeps its framing, and is not looked at twice", async ({
  page,
}, testInfo) => {
  const { project } = await setup(page, testInfo);
  const dialog = await start(page, 0);
  await showPeople(page, 0);
  const nobody = async () => {
    await expect(dialog.getByRole("status")).toHaveText(
      "No faces detected. Your focus points are unchanged.",
    );
    await expect(dialog).toContainText("aim the crop by hand");
    for (const name of ["Apply to this clip", "Suggested"])
      await expect(
        dialog.getByRole("button", { name, exact: true }),
      ).toBeDisabled();
    await dialog.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await nobody();
  await open(page);
  await nobody();
  expect(await faceWorkers(page)).toHaveLength(1);
  expect((await backup(page)).clips).toEqual(project.clips);
});

test("errors preserve manual framing and can be retried or discarded", async ({
  page,
}, testInfo) => {
  const { project } = await setup(page, testInfo);
  const dialog = await start(page, 0);
  const apply = dialog.getByRole("button", { name: "Apply to this clip" });
  await tell(page, 0, {
    type: "failed",
    message: "The selected video frame could not be decoded.",
  });
  await expect(dialog.getByRole("alert")).toHaveText(
    "The selected video frame could not be decoded.",
  );
  await expect(apply).toBeDisabled();
  await dialog.getByRole("button", { name: "Try again", exact: true }).click();
  await asked(page, 1);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await showPeople(page, 0, [WALKER]);
  await expect(apply).toBeDisabled();
  await showPeople(page, 1, [WALKER]);
  await expect(apply).toBeEnabled();
  // Make the isolated native video actually fail after a valid proposal has
  // arrived. A ready analysis must not enable Apply with an unreadable preview.
  const brokenUrl = await dialog.locator("video").evaluate((element) => {
    const url = URL.createObjectURL(
      new Blob(["broken preview"], { type: "video/mp4" }),
    );
    const video = element as HTMLVideoElement;
    video.src = url;
    video.load();
    return url;
  });
  await expect(dialog.getByRole("alert")).toHaveText(
    "Could not preview this video. Try reopening the dialog.",
  );
  await expect(apply).toBeDisabled();
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate((url) => URL.revokeObjectURL(url), brokenUrl);
  expect((await backup(page)).clips).toEqual(project.clips);
  // It is known by now who is there.
  await open(page);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(apply).toBeEnabled();
  expect(await faceWorkers(page)).toHaveLength(2);
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  expect((await backup(page)).clips).toEqual(project.clips);
});

for (const change of ["source", "range", "appearance"] as const) {
  test(`a changed ${change} invalidates face framing and rejects a queued result`, async ({
    page,
  }, testInfo) => {
    const { source, project } = await setup(page, testInfo);
    const dialog = await start(page, 0);
    const apply = dialog.getByRole("button", { name: "Apply to this clip" });
    if (change === "appearance") {
      await showPeople(page, 0, [WALKER]);
      await expect(apply).toBeEnabled();
    } else await tell(page, 0, { type: "ready" }, { type: "looked" });

    // Exercise real editor handlers while a proposal is open. Programmatic
    // control events model asynchronous owner changes despite modal inertness;
    // no React state or hook internals are replaced by the test.
    if (change === "source") {
      await page
        .getByLabel("Reattach source video", { exact: true })
        .setInputFiles({
          name: "replacement.mp4",
          mimeType: "video/mp4",
          buffer: await fs.readFile(source),
        });
    } else if (change === "range") {
      await page
        .getByLabel("Clip end seconds", { exact: true })
        .evaluate((element) => {
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )!.set!.call(element, "2.5");
          element.dispatchEvent(new Event("input", { bubbles: true }));
        });
    } else {
      await page
        .locator(".aspect-grid button")
        .filter({ hasText: "1:1" })
        .evaluate((element) => (element as HTMLButtonElement).click());
    }
    await expect(dialog).toHaveCount(0);
    await letGo(page, 0);
    await showPeople(page, 0, [WALKER]);
    await tell(page, 0, {
      type: "failed",
      message: "Old source failure must stay ignored.",
    });
    await expect(dialog).toHaveCount(0);
    const saved = await backup(page);
    expect(saved.clips[0].appearance?.cropKeyframes).toEqual(
      project.clips[0].appearance?.cropKeyframes,
    );
    expect(saved.clips[1]).toEqual(project.clips[1]);
    if (change === "source") expect(saved.fileName).toBe("replacement.mp4");
    if (change === "range") expect(saved.clips[0].end).toBe(2.5);
    if (change === "appearance") {
      expect(saved.clips[0].appearance?.aspect).toBe("1:1");
      // The same people are there, whatever the shape of the clip is.
      await open(page);
      await expect(apply).toBeEnabled();
      expect(await faceWorkers(page)).toHaveLength(1);
    } else {
      await start(page, 1, change === "range" ? 13 : 15);
      await showPeople(page, 1, [WALKER]);
      await expect(apply).toBeEnabled();
    }
    await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  });
}
