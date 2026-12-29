import { expect, test, type Page } from "@playwright/test";
import type { Clip, Project, Scene } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { faceWorkers } from "./helpers/face-worker";
import { colors, type Point } from "./helpers/preview-colors";
import { backup, makeFilm, openTalk, type Film } from "./helpers/talk";
import {
  holdWatching,
  says,
  stop,
  WATCHED,
  watching,
} from "./helpers/watching";
import { unfold } from "./helpers/menu";

const SECONDS = 32;
/** A red screen on which somebody writes something green. */
const SCREEN: Film = {
  ...{ width: 1_440, height: 900, seconds: SECONDS, rate: 10 },
  boxes: Array.from(
    { length: 20 },
    (_, letter) =>
      `x=${200 + 24 * letter}:y=300:w=24:h=40:color=0x00ff00:enable='gte(t,${10 + letter / 4})'`,
  ),
};
const ALL: Clip = { id: "one", title: "Everything", start: 0, end: SECONDS };
/** All of the screen is seen, with something blue above and below it. */
const recorded = (changes: Partial<Project> = {}): Partial<Project> => ({
  ...{ name: "How to write", clips: [ALL], screenOnly: true },
  ...{ frameMode: "fit", frameBackground: "solid", backgroundColor: "#0000ff" },
  ...changes,
});

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const question = (page: Page) => page.getByText("Is this a recorded screen?");
/** All of the screen is seen, except while somebody writes something. */
const CLOSER = [
  /00:00\.0\s*All of it/,
  /00:0[89]\.\d\s*Closer/,
  /00:1\d\.\d\s*All of it/,
];
/** All that is seen when, as the panel lists it. */
const list = (page: Page) =>
  page.getByRole("list", { name: "What is seen when" });
const scenesOf = async (page: Page) =>
  (await backup(page)).clips.map(({ appearance }) => appearance?.cropScenes);
/** Above the screen, unless it is closer, and where the writing is then. */
const PLACES: Point[] = [
  [0.5, 0.17],
  [0.5, 0.393],
];
const looks = async (page: Page, time: number, ...expected: string[]) => {
  await page
    .getByRole("slider", { name: "Video playhead", exact: true })
    .fill(String(time));
  await expect.poll(() => colors(page, ...PLACES)).toEqual(expected);
};
const command = async (page: Page, words: string) => {
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search commands, clips and captions").fill(words);
  await page.keyboard.press("Enter");
};

test("a recorded screen gets closer where something happens", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, recorded(), SCREEN);
  await looks(page, 15.5, "blue", "red");
  await button(page, "Layout").click();
  const director = button(page, "Zoom in for me");
  await director.click();
  await says(page, "One clip zooms in where something happens now.");
  // Nobody has to look for faces on a screen.
  expect(await faceWorkers(page)).toHaveLength(0);
  await expect(list(page).getByRole("listitem")).toHaveText(CLOSER);
  await looks(page, 3, "blue", "red");
  await looks(page, 15.5, "red", "green");
  await looks(page, 25, "blue", "red");

  // All of it is one step, and can be changed like anything done by hand.
  await button(page, "Undo").click();
  await expect(list(page)).toHaveCount(0);
  await looks(page, 15.5, "blue", "red");
  await expect(button(page, "Undo")).toBeDisabled();
  await button(page, "Redo").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await director.click();
  await says(page, "This clip zooms in where something happens already.");
  const [upright] = await scenesOf(page);
  // The shape of the frame decides how much of the screen can be seen.
  await button(page, "16:9 YouTube").click();
  await expect
    .poll(async () => (await scenesOf(page))[0]?.[0])
    .not.toEqual(upright![0]);
  await list(page)
    .getByRole("button", { name: /Closer/ })
    .click();
  await page.keyboard.press("4");
  await expect(list(page).getByText("Closer")).toHaveCount(0);
});

test("any other video can turn out to be a recorded screen", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips: [ALL] }, SCREEN);
  await button(page, "Layout").click();
  await expect(question(page)).toBeVisible();
  await expect(button(page, "Zoom in for me")).toHaveCount(0);
  const whole = button(page, "Fit whole video");
  await expect(whole).toHaveAttribute("aria-pressed", "false");
  await button(page, "zoom in where something happens").click();
  await says(page, "One clip zooms in where something happens now.");
  // The rest of the time, all of it is seen now.
  await expect(whole).toHaveAttribute("aria-pressed", "true");
  await expect(list(page).getByRole("listitem")).toHaveText(CLOSER);
  await expect(question(page)).toHaveCount(0);
  await expect(button(page, "Zoom in for me")).toBeEnabled();
  expect(await backup(page)).toMatchObject({ screenOnly: true });
  await button(page, "Keep it as it was").click();
  await expect(question(page)).toBeVisible();
  await expect(whole).toHaveAttribute("aria-pressed", "false");
  const { screenOnly, clips } = await backup(page);
  expect({ screenOnly, clips }).toEqual({ clips: [ALL] });
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a picture that never stands still is no recorded screen", async ({
  page,
}, testInfo) => {
  /** With every frame, something green goes to another place far away. */
  const boxes = Array.from(
    { length: 7 },
    (_, place) =>
      `x=${40 + 130 * place}:y=${60 + 190 * (place % 3)}:w=90:h=60:color=0x00ff00:enable='eq(mod(n,7),${place})'`,
  );
  await openTalk(
    page,
    testInfo,
    { clips: [{ ...ALL, end: 16 }] },
    { ...{ width: 960, height: 540, seconds: 16, rate: 10 }, boxes },
  );
  await button(page, "Layout").click();
  await button(page, "zoom in where something happens").click();
  await says(
    page,
    "This picture never stands still, like that of a camera. Zooming in by itself is for recorded screens.",
  );
  await expect(list(page)).toHaveCount(0);
  await expect(question(page)).toBeVisible();
  await expect(button(page, "Undo")).toBeDisabled();
});

test("many clips zoom in, except where somebody has done it", async ({
  page,
}, testInfo) => {
  const own: Scene[] = [{ time: 12, only: 0, zoom: 200 }];
  const clips: Clip[] = [
    ALL,
    { id: "two", title: "Only the writing", start: 4, end: 22 },
    {
      ...{ id: "three", title: "Mine", start: 2, end: 30 },
      appearance: { cropScenes: own },
    },
  ];
  await openTalk(page, testInfo, recorded({ clips }), SCREEN);
  await command(page, "zoom in for me in all clips");
  await says(page, "2 clips zoom in where something happens now.");
  // They look closer, and back at all of it.
  const [first, second, third] = await scenesOf(page);
  expect(first).toHaveLength(2);
  expect(second).toHaveLength(2);
  expect(third).toEqual(own);
  await button(page, "Undo").click();
  expect(await scenesOf(page)).toEqual([undefined, undefined, own]);
  // Whoever has done it by hand can still let ClipRune try.
  await page.getByRole("button", { name: /CLIP 03/ }).click();
  await button(page, "Layout").click();
  await button(page, "Zoom in for me").click();
  await says(page, "One clip zooms in where something happens now.");
  expect((await scenesOf(page))[2]).toHaveLength(2);
});

test("captions that come later hide nothing of what happens", async ({
  page,
}, testInfo) => {
  // They would be right in front of the writing.
  const look = { captionStyle: "clean", captionPosition: 37 } as const;
  await openTalk(page, testInfo, recorded(look), SCREEN);
  await button(page, "Layout").click();
  await button(page, "Zoom in for me").click();
  await says(page, "One clip zooms in where something happens now.");
  const before = await scenesOf(page);
  await looks(page, 15.5, "red", "green");

  const caption = page.getByLabel("Caption 1", { exact: true });
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  await page
    .getByLabel("Or paste a transcript")
    .fill("1\n00:00:09,000 --> 00:00:17,000\nNow I write something\n");
  await button(page, "Use transcript").click();
  await expect(caption).toBeVisible();
  const after = await scenesOf(page);
  expect(after).not.toEqual(before);
  expect(after[0]!.length).toBeGreaterThan(1);
  // Both of it is one step, because one comes from the other.
  await button(page, "Undo").click();
  await expect(caption).toHaveCount(0);
  expect(await scenesOf(page)).toEqual(before);
});

test("a file that is called like a recorded screen is shown as a whole", async ({
  page,
}, testInfo) => {
  const name = "Screen Recording 2026-12-20 at 10.15.42";
  const film = makeFilm(testInfo, SCREEN, `${name}.mp4`);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(film);
  await expect(page.getByLabel("Project name")).toHaveValue(name);
  await button(page, "Layout").click();
  await expect(button(page, "Fit whole video")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Clips 0").click();
  await button(page, "Or use all of it as one clip").click();
  await button(page, "Zoom in for me").click();
  await says(page, "One clip zooms in where something happens now.");
});

test("new clips of a recorded screen zoom in if somebody wants that", async ({
  page,
}, testInfo) => {
  const lines = [
    "Nobody tells you this about a good price tag.",
    "You only need one line, and it takes a minute.",
    "So I write the new price right here, on top.",
    "Look how much easier it is to read already!",
    "That is the whole trick, and it works every time.",
  ];
  const cues = lines.map((text, line) => ({
    ...{ id: `cue-${line}`, text },
    ...{ start: 1 + 6 * line, end: 6 + 6 * line },
  }));
  await openTalk(page, testInfo, recorded({ clips: [], cues }), SCREEN);
  const wish = page.getByRole("checkbox", {
    name: /^Zoom in where something happens/,
  });
  await button(page, "Clips 0").click();
  await button(page, "Find clips").click();
  await unfold(page, "Ready to post");
  await expect(wish).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /^Keep people in the picture/ }),
  ).toHaveCount(0);
  await expectAccessible(page, ".dialog");
  await button(page, "Find my clips").click();
  await says(page, "One clip zooms in where something happens now.");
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
    await openTalk(
      page,
      testInfo,
      recorded({ screenOnly: undefined, clips: [ALL, { ...ALL, id: "two" }] }),
      SCREEN,
    );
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
    await question(page).scrollIntoViewIfNeeded();
    await check();
    await button(page, "zoom in where something happens").click();
    await expect(watching(page)).toBeVisible();
    // The clips say it, too, if there is room for both.
    await expect(
      page.getByText(/^Watching the screen… \d+%$/).filter({ visible: true }),
    ).toHaveCount(viewport.width < 760 ? 1 : 2);
    await check();
    // Whoever changes their mind has everything as it was.
    await stop(page, "watching the screen").click();
    await expect(question(page)).toBeVisible();
    await expect(button(page, "Undo")).toBeDisabled();
    await watch();
    await button(page, "zoom in where something happens").click();
    await expect(list(page)).toBeVisible(WATCHED);
    await button(page, "Zoom in for me").scrollIntoViewIfNeeded();
    await expect(button(page, "Do this in all clips")).toBeVisible();
    await check();
  });
