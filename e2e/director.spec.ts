import { expect, test, type Page } from "@playwright/test";
import type { Clip, Project, SplitScene } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import {
  asked,
  faceWorkers,
  showPeople,
  type Somebody,
} from "./helpers/face-worker";
import { colors, type Point } from "./helpers/preview-colors";
import { backup, openTalk, type Film } from "./helpers/talk";

const SECONDS = 32;
/** A red screen on which somebody writes something green, and a blue camera. */
const LESSON: Film = {
  ...{ width: 2_340, height: 900, seconds: SECONDS, rate: 10 },
  boxes: [
    "x=1440:y=0:w=900:h=900:color=0x0000ff",
    ...Array.from(
      { length: 20 },
      (_, letter) =>
        `x=${200 + 24 * letter}:y=300:w=24:h=40:color=0x00ff00:enable='gte(t,${10 + letter / 4})'`,
    ),
  ],
};
/** They sit in front of the camera and talk all the time. */
const TEACHER: Somebody = {
  path: [
    [0, 1_890],
    [SECONDS, 1_890],
  ],
  talks: [[0, SECONDS]],
};
const lesson = (changes: Partial<Project> = {}): Partial<Project> => ({
  name: "A lesson",
  clips: [{ id: "one", title: "Everything", start: 0, end: SECONDS }],
  ...{ cameraAt: 1_440 / 2_340, frameMode: "split", splitShape: 1.6 },
  ...{ splitX: 25, splitX2: 75, splitY2: 30 },
  ...changes,
});
const SCREEN = 0;
const CAMERA = 1;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const playhead = (page: Page) =>
  page.getByRole("slider", { name: "Video playhead", exact: true });
/** All that is seen when, as the panel lists it. */
const list = (page: Page) =>
  page.getByRole("list", { name: "What is seen when" });
const scenesOf = async (page: Page) =>
  (await backup(page)).clips.map(({ appearance }) => appearance?.splitScenes);
/** The middle of the view above, and the lower part of the frame. */
const PLACES: Point[] = [
  [0.5, 0.17],
  [0.5, 0.75],
];
const looks = async (page: Page, time: number, ...expected: string[]) => {
  await playhead(page).fill(String(time));
  await expect.poll(() => colors(page, ...PLACES)).toEqual(expected);
};

/** Whoever watches the screen cannot tell what they saw before this is called. */
async function holdWatching(page: Page) {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const held: (() => void)[] = [];
    let open = false;
    Object.assign(window, {
      __watch: () => {
        open = true;
        held.splice(0).forEach((tell) => tell());
      },
    });
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      const worker = new NativeWorker(url, options);
      if (options?.name !== "cliprune-screen-changes") return worker;
      let hear: ((event: MessageEvent) => void) | null = null;
      worker.addEventListener("message", (event) => {
        const isNews = event.data.type === "seen" || event.data.type === "done";
        if (open || !isNews) hear?.(event);
        else held.push(() => hear?.(event));
      });
      Object.defineProperty(worker, "onmessage", {
        set: (next: typeof hear) => void (hear = next),
      });
      return worker;
    } as unknown as typeof Worker;
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { __watch: () => void }).__watch(),
    );
}
/** The film is really watched, which takes long on a busy machine. */
const WATCHED = { timeout: 30_000 };
const says = (page: Page, message: string) =>
  expect(page.getByText(message)).toBeVisible(WATCHED);
/** The list of clips tells what is going on, and on wide screens the panel. */
const watching = (page: Page) =>
  page
    .getByText(/^Watching the screen… \d+%$/)
    .filter({ visible: true })
    .last();
const stop = (page: Page, what: string) =>
  button(page, `Stop ${what}`).filter({ visible: true }).last();

test("a screen and a camera take turns by themselves", async ({
  page,
}, testInfo) => {
  const watch = await holdWatching(page);
  await openTalk(page, testInfo, lesson(), LESSON);
  await looks(page, 3, "red", "blue");
  await button(page, "Layout").click();
  const director = button(page, "Switch views for me");
  await director.click();
  await asked(page, 0);
  await expect(stop(page, "looking for faces")).toBeVisible();
  await expect(director).toHaveCount(0);
  await showPeople(page, 0, [TEACHER]);
  await expect(watching(page)).toBeVisible();
  await expect(page).toHaveTitle(/Watching the screen · ClipRune$/);

  // Whoever changes their mind has everything as it was.
  await stop(page, "watching the screen").click();
  await expect(director).toBeEnabled();
  await expect(list(page)).toHaveCount(0);
  await expect(button(page, "Undo")).toBeDisabled();

  await watch();
  await director.click();
  await says(page, "One clip switches between its views now.");
  // Nobody has to look for the same faces again.
  expect(await faceWorkers(page)).toHaveLength(1);
  await expect(list(page).getByRole("listitem")).toHaveText([
    /00:00\.0\s*Camera/,
    /00:0[89]\.\d\s*Both, closer/,
    /00:1\d\.\d\s*Camera/,
  ]);
  await looks(page, 3, "blue", "blue");
  // What was written is in the middle, and next to it the screen is red.
  await looks(page, 15.5, "green", "blue");
  await expect
    .poll(() => colors(page, [0.03, 0.17], [0.5, 0.05]))
    .toEqual(["red", "red"]);
  await looks(page, 25, "blue", "blue");

  // All of it is one step, and can be changed like anything done by hand.
  await button(page, "Undo").click();
  await expect(list(page)).toHaveCount(0);
  await looks(page, 3, "red", "blue");
  await expect(button(page, "Undo")).toBeDisabled();
  await button(page, "Redo").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await director.click();
  await expect(
    page.getByText("This clip switches between its views like that already."),
  ).toBeVisible();
  await list(page)
    .getByRole("button", { name: /Both, closer/ })
    .click();
  await page.keyboard.press("2");
  const [scenes] = await scenesOf(page);
  expect(scenes).toMatchObject([
    { time: 0, only: CAMERA },
    { only: SCREEN },
    { only: CAMERA },
  ]);
});

test("the views of many clips change, except where somebody chose them", async ({
  page,
}, testInfo) => {
  const own: SplitScene[] = [{ time: 12, only: SCREEN }];
  const clips: Clip[] = [
    { id: "one", title: "Everything", start: 0, end: SECONDS },
    { id: "two", title: "Only the writing", start: 4, end: 22 },
    {
      ...{ id: "three", title: "Mine", start: 2, end: 30 },
      appearance: { splitScenes: own },
    },
  ];
  await openTalk(page, testInfo, lesson({ clips }), LESSON);
  await button(page, "Layout").click();
  await button(page, "Do this in all clips").click();
  await asked(page, 0);
  await showPeople(page, 0, [TEACHER]);
  await says(page, "2 clips switch between their views now.");
  const [first, second, third] = await scenesOf(page);
  expect(first).toHaveLength(3);
  expect(second!.map(({ only, closer }) => ({ only, closer }))).toEqual([
    { only: CAMERA, closer: undefined },
    { only: undefined, closer: SCREEN },
    { only: CAMERA, closer: undefined },
  ]);
  expect(third).toEqual(own);
  // The shape of the frame decides how much of the screen can be seen.
  await button(page, "16:9 YouTube").click();
  await expect
    .poll(async () => (await scenesOf(page))[0]?.[1])
    .not.toEqual(first![1]);
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  expect(await scenesOf(page)).toEqual([undefined, undefined, own]);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("whoever talks for long is seen alone", async ({ page }, testInfo) => {
  /** Two people, of whom each one says a lot before they talk to each other. */
  const at = (
    x: number,
    ...talks: (readonly [number, number])[]
  ): Somebody => ({
    path: [
      [0, x],
      [36, x],
    ],
    talks,
  });
  const exchange = (first: number) =>
    [first, first + 4, first + 8].map((from) => [from, from + 2] as const);
  await openTalk(
    page,
    testInfo,
    {
      clips: [{ id: "one", title: "Everything", start: 0, end: 36 }],
      frameMode: "split",
    },
    {
      ...{ width: 960, height: 540, seconds: 36, rate: 10 },
      boxes: ["x=480:y=0:w=480:h=540:color=0x0000ff"],
    },
  );
  await page.keyboard.press("Control+k");
  await page
    .getByLabel("Search commands, clips and captions")
    .fill("switch views");
  await page.keyboard.press("Enter");
  await asked(page, 0);
  await showPeople(page, 0, [
    at(160, [0, 12], ...exchange(24)),
    at(800, [12, 24], ...exchange(26)),
  ]);
  await expect(
    page.getByText("One clip switches between its views now."),
  ).toBeVisible();
  await looks(page, 6, "red", "red");
  await looks(page, 18, "blue", "blue");
  await looks(page, 30, "red", "blue");
  await button(page, "Keep it as it was").click();
  await looks(page, 6, "red", "blue");
});

test("new clips switch their views if somebody wants that", async ({
  page,
}, testInfo) => {
  const lines = [
    "Nobody tells you this about a good price tag.",
    "You only need one line, and it takes a minute.",
    "So I write the new price right here, on top.",
    "Look how much easier it is to read already!",
    "That is the whole trick, and it works every time.",
  ];
  await openTalk(
    page,
    testInfo,
    lesson({
      clips: [],
      cues: lines.map((text, line) => ({
        ...{ id: `cue-${line}`, text },
        ...{ start: 1 + 6 * line, end: 6 + 6 * line },
      })),
    }),
    LESSON,
  );
  const wish = page.getByRole("checkbox", {
    name: /^Switch between both views/,
  });
  const find = async (views: boolean) => {
    await button(page, "Clips 0").click();
    await button(page, "Find clips").click();
    // What somebody wants is remembered for the next video.
    if (!views) await expect(wish).toBeChecked();
    else await expect(wish).not.toBeChecked();
    await wish.setChecked(views);
    await button(page, "Find my clips").click();
  };
  await find(false);
  await asked(page, 0);
  await showPeople(page, 0, [TEACHER]);
  await expect(
    page.getByText("One clip keeps people in the picture now."),
  ).toBeVisible();
  expect(await scenesOf(page)).toEqual([undefined]);
  await button(page, "Undo").click();
  await button(page, "Undo").click();

  await find(true);
  await says(
    page,
    "One clip keeps people in the picture and switches between its views now.",
  );
  expect((await scenesOf(page))[0]!.length).toBeGreaterThan(1);
});

for (const [device, viewport] of [
  ["a phone", { width: 390, height: 844 }],
  ["a desk", { width: 1_280, height: 720 }],
] as const)
  test(`everything about it fits and can be read on ${device}`, async ({
    page,
  }, testInfo) => {
    const watch = await holdWatching(page);
    await page.setViewportSize(viewport);
    await openTalk(page, testInfo, lesson(), LESSON);
    if (viewport.width < 760)
      await page
        .getByRole("navigation", { name: "Editor sections" })
        .getByRole("button", { name: "Style" })
        .click();
    await button(page, "Layout").click();
    const check = async () => {
      for (const theme of ["dark", "light"] as const) {
        await showColors(page, theme);
        await expectAccessible(page, ".editor");
      }
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(wide).toBeLessThanOrEqual(0);
    };
    await check();
    await button(page, "Switch views for me").click();
    await asked(page, 0);
    await showPeople(page, 0, [TEACHER]);
    await expect(watching(page)).toBeVisible();
    await check();
    await watch();
    await expect(list(page)).toBeVisible(WATCHED);
    await list(page).scrollIntoViewIfNeeded();
    await check();
  });
