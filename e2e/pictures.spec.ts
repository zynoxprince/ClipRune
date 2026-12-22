import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Project } from "../src/lib/types";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name })
    .click();
const toast = (page: Page) => page.locator(".toast");
const list = (page: Page) =>
  page.getByRole("list", { name: "B-roll in this clip" });
/** The same pictures as blocks on the timeline. */
const block = (page: Page, name: string) =>
  page.getByTitle(`${name}: drag to move, click to change`);

const drawing = (name: string, size: [number, number], shapes: string) => ({
  name: `${name}.svg`,
  mimeType: "image/svg+xml",
  buffer: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}">${shapes}</svg>`,
  ),
});
const BANNER = drawing(
  "banner",
  [1600, 900],
  '<rect width="800" height="900" fill="#e00000"/><rect x="800" width="800" height="900" fill="#0000e0"/>',
);
/** Most of this logo is empty. */
const LOGO = drawing(
  "logo",
  [400, 400],
  '<rect x="150" y="150" width="100" height="100" fill="#ffff00"/>',
);
const leaf = () => ({
  name: "leaf.png",
  mimeType: "image/png",
  buffer: execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i", "color=0x00b000:s=900x900"],
    ...["-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-"],
  ]),
});
/** Eight gray seconds, so that every color is one of the pictures. */
const grayVideo = () => {
  const file = test.info().outputPath("gray.mp4");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i", "color=gray:s=640x360:r=30:d=8"],
    ...["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:d=8"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file],
  ]);
  return file;
};
function grayProject(changes: Partial<Project> = {}): Project {
  const project = createProject("Pictures", 8, "gray.mp4", 640, 360);
  return {
    ...project,
    captionStyle: "none",
    clips: [{ id: "one", title: "Clip 1", start: 0, end: 8 }],
    ...changes,
  };
}

async function open(page: Page, project: Project, video?: string) {
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  if (video)
    await page
      .getByLabel("Reattach source video", { exact: true })
      .setInputFiles(video);
}

const colorOf = ([r, g, b]: number[]) =>
  r > 180 && g < 70 && b < 70
    ? "red"
    : b > 180 && r < 70 && g < 70
      ? "blue"
      : g > 130 && r < 70 && b < 70
        ? "green"
        : r > 200 && g > 200 && b < 90
          ? "yellow"
          : Math.max(r, g, b) - Math.min(r, g, b) < 16
            ? "gray"
            : `rgb(${r}, ${g}, ${b})`;
/** The color at some places of the preview, given as shares of the frame. */
const shown = async (page: Page, ...places: [number, number][]) =>
  (
    await page
      .locator(".preview-canvas")
      .evaluate(
        (canvas: HTMLCanvasElement, places) =>
          places.map(([x, y]) => [
            ...canvas
              .getContext("2d")!
              .getImageData(
                Math.round(canvas.width * x),
                Math.round(canvas.height * y),
                1,
                1,
              ).data,
          ]),
        places,
      )
  ).map(colorOf);

async function drag(page: Page, from: [number, number], by: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + by[0] / 2, from[1] + by[1] / 2);
  await page.mouse.move(from[0] + by[0], from[1] + by[1]);
  await page.mouse.up();
}

test("own pictures and a logo look the same in the editor and in the file", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, grayProject(), grayVideo());
  await openTool(page, "B-roll");
  await page.getByLabel("Picture files").setInputFiles([BANNER, leaf()]);
  await expect(toast(page)).toContainText("Added 2 pictures.");
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  const banner = list(page).getByRole("button", { name: /banner/ });
  await expect(banner).toHaveAttribute("aria-expanded", "true");
  await expect(banner).toContainText("00:00.0 · 3.0 s");
  const sides: [number, number][] = [
    [0.2, 0.5],
    [0.8, 0.5],
  ];
  await expect.poll(() => shown(page, ...sides)).toEqual(["red", "blue"]);

  // What was grabbed stays under the pointer, and one undo takes it back.
  const preview = (await page.locator(".preview-canvas").boundingBox())!;
  const middle = preview.y + preview.height / 2;
  await drag(
    page,
    [preview.x + preview.width * 0.3, middle],
    [preview.width * 0.6, 0],
  );
  await expect.poll(() => shown(page, ...sides)).toEqual(["red", "red"]);
  await button(page, "Undo").click();
  await expect.poll(() => shown(page, ...sides)).toEqual(["red", "blue"]);
  await page.getByLabel("Visible part").fill("100");
  await expect.poll(() => shown(page, ...sides)).toEqual(["blue", "blue"]);

  // The second one moves on the timeline, and leaves as soon as it is told to.
  const size = (await block(page, "leaf").boundingBox())!;
  const second = size.width / 3;
  const row = size.y + size.height / 2;
  await drag(page, [size.x + size.width / 2, row], [second, 0]);
  const green = list(page).getByRole("button", { name: /leaf/ });
  await expect(green).toContainText("00:04.0 · 3.0 s");
  await drag(page, [size.x + size.width + second - 3, row], [-second, 0]);
  await expect(green).toContainText("00:04.0 · 2.0 s");
  await block(page, "leaf").click();
  await expect(green).toHaveAttribute("aria-expanded", "true");
  await expect(banner).toHaveAttribute("aria-expanded", "false");
  await button(page, "Half").click();
  const halves: [number, number][] = [
    [0.5, 0.25],
    [0.5, 0.75],
  ];
  await expect.poll(() => shown(page, ...halves)).toEqual(["green", "gray"]);

  await openTool(page, "Effects");
  await page.getByLabel("Logo file").setInputFiles(LOGO);
  const corner: [number, number] = [0.875, 0.07];
  await expect.poll(() => shown(page, corner)).toEqual(["yellow"]);
  await page.getByLabel("Logo position").selectOption("bottom-left");
  await expect
    .poll(() => shown(page, corner, [0.12, 0.93]))
    .toEqual(["green", "yellow"]);
  await page.getByLabel("Logo position").selectOption("top-right");

  await button(page, "Export clip").click();
  await expect(page.getByText(/missing on this device/)).toHaveCount(0);
  await page.getByLabel("Video format").selectOption("webm");
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  const [width, height] = [36, 64];
  const pixels = execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", file, "-f", "rawvideo"],
      ...["-vf", `scale=${width}:${height}:flags=area,format=rgb24`, "-"],
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const bytes = width * height * 3;
  expect(pixels.length / bytes).toBe(240);
  const exported = (time: number, ...places: [number, number][]) =>
    places.map(([x, y]) => {
      const at =
        Math.round(time * 30) * bytes +
        (Math.floor(y * height) * width + Math.floor(x * width)) * 3;
      return colorOf([...pixels.subarray(at, at + 3)]);
    });
  expect(exported(1.5, ...sides, corner)).toEqual(["blue", "blue", "yellow"]);
  expect(exported(3.5, ...halves, corner)).toEqual(["gray", "gray", "yellow"]);
  // Half of the frame has no fades, so its first and last frames count.
  for (const time of [4.05, 5, 5.9])
    expect(exported(time, ...halves)).toEqual(["green", "gray"]);
  expect(exported(6.1, ...halves, corner)).toEqual(["gray", "gray", "yellow"]);
});

test("pictures can be dropped or pasted, and are there after a reload", async ({
  page,
}) => {
  await open(page, grayProject(), grayVideo());
  const give = async (how: "drop" | "paste", files: (typeof LOGO)[]) =>
    page.evaluate(
      ({ how, files }) => {
        const transfer = new DataTransfer();
        for (const { name, type, bytes } of files)
          transfer.items.add(
            new File(
              [Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))],
              name,
              { type },
            ),
          );
        document.body.dispatchEvent(
          how === "drop"
            ? new DragEvent("drop", { dataTransfer: transfer, bubbles: true })
            : new ClipboardEvent("paste", {
                clipboardData: transfer,
                bubbles: true,
              }),
        );
      },
      {
        how,
        files: files.map(({ name, mimeType, buffer }) => ({
          name,
          type: mimeType,
          bytes: buffer.toString("base64"),
        })),
      },
    );
  await give("drop", [leaf(), BANNER]);
  await expect(toast(page)).toContainText("Added 2 pictures.");
  // The tool for them is open right away.
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await give("paste", [leaf()]);
  await expect(toast(page)).toContainText("Added your picture.");
  await expect(
    list(page).getByRole("button", { name: /Pasted picture/ }),
  ).toContainText("00:06.0 · 2.0 s");
  await give("paste", [leaf()]);
  await expect(toast(page)).toContainText(
    "There is no room for another picture in this clip.",
  );
  await give("drop", [
    { ...LOGO, name: "broken.png", buffer: Buffer.from("not a picture") },
  ]);
  await expect(toast(page)).toContainText("There is no room");

  // The newest one is open, ready for changes.
  await list(page).getByRole("button", { name: "Remove" }).click();
  await expect(toast(page)).toContainText("Removed the picture.");
  await give("drop", [
    { ...LOGO, name: "broken.png", buffer: Buffer.from("not a picture") },
  ]);
  await expect(toast(page)).toContainText("This picture cannot be read.");
  await toast(page).getByRole("button", { name: "Dismiss" }).click();
  await button(page, "Undo").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await button(page, "Redo").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);

  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.reload();
  await expect(block(page, "leaf")).toBeVisible();
  await block(page, "leaf").click();
  await expect(page.getByLabel("Stays for")).toBeVisible();
  await expect.poll(() => shown(page, [0.5, 0.5])).toEqual(["green"]);
  await openTool(page, "B-roll");
  // The list shows its pictures as well.
  await expect
    .poll(() =>
      list(page)
        .locator("canvas")
        .evaluateAll((all) =>
          (all as HTMLCanvasElement[]).map((canvas) => [
            ...canvas.getContext("2d")!.getImageData(20, 48, 1, 1).data,
          ]),
        )
        .then((colors) => colors.map(colorOf)),
    )
    .toEqual(["green", "red"]);
});

test("a project from another device says which pictures it needs", async ({
  page,
}) => {
  const project = grayProject({
    broll: [
      { id: "far", start: 1, end: 4, prompt: "slide", own: true, fit: "half" },
      { id: "cut", start: 6, end: 7, prompt: "not in this clip", own: true },
    ],
    clips: [{ id: "one", title: "Clip 1", start: 0, end: 5 }],
  });
  await open(page, project, grayVideo());
  await button(page, "Export clip").click();
  await expect(
    page.getByText("One B-roll picture is missing on this device."),
  ).toBeVisible();
  await button(page, "Close dialog").click();
  await openTool(page, "B-roll");
  const slide = list(page).getByRole("button", { name: /slide/ });
  await expect(slide).toContainText("no picture");
  await slide.click();
  await expect(
    page.getByText("This picture is not on this device."),
  ).toBeVisible();
  // Without it, the video has the whole frame.
  await expect.poll(() => shown(page, [0.5, 0.25])).toEqual(["gray"]);
  const choosing = page.waitForEvent("filechooser");
  await button(page, "Choose the file again").click();
  await (await choosing).setFiles(leaf());
  await expect.poll(() => shown(page, [0.5, 0.25])).toEqual(["green"]);
  // It keeps its place and how it is shown.
  await expect(list(page).getByRole("button", { name: /leaf/ })).toContainText(
    "00:01.0 · 3.0 s",
  );
  await expect(button(page, "Half")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Export clip").click();
  await expect(page.getByLabel("Video format")).toBeVisible();
  await expect(page.getByText(/missing on this device/)).toHaveCount(0);
});

test("a model draws pictures while somebody goes on working", async ({
  page,
}) => {
  await open(
    page,
    grayProject({
      cues: [{ id: "a", start: 0, end: 8, text: "A lighthouse at night." }],
      broll: [{ id: "mine", start: 0, end: 1, prompt: "mine", own: true }],
    }),
    grayVideo(),
  );
  await button(page, "AI settings").click();
  await page.getByLabel("OpenRouter API key").fill("test-key");
  await button(page, "Save settings").click();
  await page.route("https://openrouter.ai/api/v1/chat/completions", (route) =>
    route.fulfill({
      json: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                moments: [
                  { start: 0.5, end: 2, prompt: "Too close to the other one" },
                  { start: 3, end: 5, prompt: "A lighthouse in a storm" },
                ],
              }),
            },
          },
        ],
      },
    }),
  );
  let finish = () => {};
  const waiting = new Promise<void>((resolve) => (finish = resolve));
  await page.route("https://openrouter.ai/api/v1/images", async (route) => {
    await waiting;
    await route.fulfill({
      json: {
        data: [
          {
            b64_json: leaf().buffer.toString("base64"),
            media_type: "image/png",
          },
        ],
      },
    });
  });
  await openTool(page, "B-roll");
  await button(page, "Plan with AI").click();
  await expect(page.getByText("Generating image 1 of 1…")).toBeVisible();
  await openTool(page, "Effects");
  finish();
  await expect(toast(page)).toContainText("Added 1 B-roll cutaways.");
  await openTool(page, "B-roll");
  // The own picture is still there.
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await list(page)
    .getByRole("button", { name: /lighthouse/ })
    .click();
  await expect.poll(() => shown(page, [0.5, 0.5])).toEqual(["green"]);
  await expect(page.getByLabel("Prompt for B-roll at 00:03")).toHaveValue(
    "A lighthouse in a storm",
  );
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`the tools for pictures fit ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Explore a sample" }).click();
    if (viewport.width < 760) await button(page, "Style").click();
    await openTool(page, "B-roll");
    await page.getByLabel("Picture files").setInputFiles([BANNER, leaf()]);
    await expect(list(page).getByRole("listitem")).toHaveCount(2);
    const check = async (part: string) => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        // Colors that are still changing cannot be judged.
        await expect
          .poll(() => page.evaluate(() => document.getAnimations().length))
          .toBe(0);
        const { violations } = await new AxeBuilder({ page })
          .include(part)
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(violations).toEqual([]);
      }
    };
    await check(".inspector");
    await openTool(page, "Effects");
    await page.getByLabel("Logo file").setInputFiles(LOGO);
    await expect(page.getByLabel("Logo size")).toBeVisible();
    await check(".inspector");
  });
