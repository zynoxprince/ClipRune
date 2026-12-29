import { expect, test, type Page } from "@playwright/test";
import { SECTIONS_KEY } from "../src/lib/open-sections";
import { expectAccessible, showColors } from "./helpers/accessible";
import { clipTitle } from "./helpers/clips";
import { haveCores } from "./helpers/cores";
import { keepsWhatIsHeard } from "./helpers/kept-sound";
import { fromMenu, inMenu } from "./helpers/menu";
import { numberedFilm } from "./helpers/numbered-film";
import { fakeSpeech } from "./helpers/speech";
import { openTalk } from "./helpers/talk";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const tools = (page: Page) => page.getByRole("group", { name: "Clip tools" });
const toast = (page: Page) => page.locator(".toast");
/** The line of a tool that opens a part of it. */
const part = (page: Page, name: string) =>
  page
    .locator(".inspector-body")
    .getByRole("button", { name: new RegExp(`^${name}`), expanded: undefined })
    .and(page.locator("[aria-expanded]"));
const opened = (page: Page) =>
  page.locator(".inspector-body h3 [aria-expanded=true] span").allInnerTexts();
/** Other tests begin with everything open. Here, nobody has been before. */
const firstVisit = (page: Page) =>
  page.addInitScript((key) => {
    if (sessionStorage.getItem("been here")) return;
    sessionStorage.setItem("been here", "yes");
    localStorage.removeItem(key);
  }, SECTIONS_KEY);
const LINES = [
  "Nobody tells you this about coffee.",
  "It is the water that matters most.",
  "So use a filter, and wait a minute.",
  "Then it tastes the way it should.",
];
const cues = LINES.map((text, line) => ({
  ...{ id: `cue-${line}`, text },
  ...{ start: 3 * line, end: 3 * line + 2.8 },
}));
const clips = [
  { id: "water", title: "The water", start: 0, end: 6 },
  { id: "wait", title: "The wait", start: 6, end: 12 },
];

test("tools begin as short lists that say what is chosen, and stay as somebody leaves them", async ({
  page,
}) => {
  await firstVisit(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Sound").click();
  expect(await opened(page)).toEqual(["Voices"]);
  await part(page, "Voices").click();
  // Everything that this tool can do has a name in the smallest window.
  for (const [name, state] of [
    ["Voices", "As recorded"],
    ["Music", "None"],
    ["Sound effects", "None"],
    ["Voice-over", ""],
    ["Bleep words", "None"],
    ["Separate recording", ""],
    ["Fades", "Off"],
  ]) {
    await expect(part(page, name)).toBeInViewport({ ratio: 1 });
    await expect(part(page, name)).toHaveText(`${name}${state}`);
  }
  await part(page, "Fades").click();
  await page.getByLabel("Fade out").fill("1.5");
  await part(page, "Fades").click();
  await expect(page.getByLabel("Fade out")).toHaveCount(0);
  await expect(part(page, "Fades")).toHaveText("Fades1.5 s out");
  await part(page, "Music").click();
  await expect(button(page, "Add music")).toBeVisible();

  await button(page, "Effects").click();
  expect(await opened(page)).toEqual(["Color look"]);
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.reload();
  await button(page, "Sound").click();
  await expect(part(page, "Fades")).toHaveText("Fades1.5 s out");
  expect(await opened(page)).toEqual(["Music"]);
});

test("whoever asks for something gets to it, however deep it is", async ({
  page,
}, testInfo) => {
  await firstVisit(page);
  await openTalk(page, testInfo, { clips, cues, bleepList: ["coffee"] });
  const find = async (words: string) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type(words);
    await page.keyboard.press("Enter");
  };
  for (const [words, name, control] of [
    ["fade", "Fades", "Fade in"],
    ["watermark", "Your name and logo", "Your name or @handle"],
    ["vignette", "Brightness and color", "Dark edges"],
    ["uppercase", "Font, animation and more", "Words on screen"],
    ["thumbnail", "Cover image", "Title on the cover"],
  ]) {
    await find(words);
    await expect(part(page, name)).toBeFocused();
    await expect(page.getByLabel(control)).toBeVisible();
  }
  // The same goes for what somebody clicks on the timeline.
  await button(page, "Captions").click();
  const timeline = page.getByRole("region", { name: "Timeline" });
  await timeline.getByText("coffee", { exact: true }).click();
  await expect(
    page
      .getByRole("list", { name: "Bleeped in this clip" })
      .getByRole("button", { expanded: true }),
  ).toContainText("coffee");
  await expect(part(page, "Bleep words")).toHaveText(
    "Bleep words1 in this clip",
  );
});

test("a menu needs no mouse, and keeps its keys to itself", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await expect(page.getByLabel("Project name")).toBeVisible();
  const menu = button(page, "Menu");
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  const focused = page.locator(":focus");
  await expect(focused).toHaveText(/^Download a backup/);
  await page.keyboard.press("ArrowUp");
  await expect(focused).toHaveText("Source code on GitHub");
  // These are shortcuts for a new clip and to split one, but not in here.
  for (const key of ["n", "s"]) await page.keyboard.press(key);
  await expect(button(page, "Clips 3")).toBeVisible();
  await page.keyboard.press("k");
  await expect(focused).toHaveText(/^Keyboard shortcuts/);
  // Closed and opened again in one go, it begins at the top.
  await page.getByRole("menu").evaluate((list: HTMLElement) => {
    list.hidePopover();
    list.showPopover();
  });
  await expect(focused).toHaveText(/^Download a backup/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(menu).toBeFocused();

  // A dialog gives the focus back to where it came from.
  await page.keyboard.press("Enter");
  await expect(focused).toHaveText(/^Download a backup/);
  await page.keyboard.press("k");
  await expect(focused).toHaveText(/^Keyboard shortcuts/);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Keyboard shortcuts" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  // Whoever clicks wants to play with the space bar, and not to open it again.
  await fromMenu(page, "Keyboard shortcuts");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(button(page, "Pause")).toBeVisible();
  await page.keyboard.press("Space");
  // A click somewhere else closes it, and does nothing besides.
  await menu.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.mouse.click(700, 500);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("the help says what to press, and leads to everything else", async ({
  page,
}, testInfo) => {
  await firstVisit(page);
  await openTalk(page, testInfo, { clips, cues });
  await fromMenu(page, "How ClipRune works");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Press Transcribe and find clips");
  await expect(dialog).toContainText("Press Export clip");
  await button(page, "Search commands").last().click();
  await page.keyboard.type("logo");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(part(page, "Your name and logo")).toBeFocused();
});

test("a short video only needs captions to be ready", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(
    page,
    cues.map(({ start, end, text }) => [start, end, text]),
  );
  await openTalk(page, testInfo, { clips: [], cues: [] });
  await expect(button(page, "Export clip")).toBeDisabled();
  await button(page, "Add captions").click();
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const first = page.getByLabel("Caption 1", { exact: true });
  await expect(first).toHaveValue(/^Nobody tells you/);
  await expect(button(page, "Clips 1")).toBeVisible();
  await expect(page.getByLabel("Clip end seconds")).toHaveValue("12");
  await expect(button(page, "Export clip")).toBeEnabled();
  // It is one step, so there is only one to take back.
  await button(page, "Undo").click();
  await expect(button(page, "Clips 0")).toBeVisible();
  await expect(button(page, "Add captions")).toBeVisible();

  // Captions of somebody's own lead to the same.
  await button(page, "Add transcript").click();
  await page.getByLabel("Or paste a transcript").fill(LINES.join("\n"));
  await button(page, "Use transcript").click();
  await expect(button(page, "Export clip")).toBeDisabled();
  await button(page, "Use all of it as one clip").click();
  await expect(button(page, "Clips 1")).toBeVisible();
  await expect(button(page, "Export clip")).toBeEnabled();
});

test("clips are looked for in longer videos, and only captions with clips", async ({
  page,
}, testInfo) => {
  const film = { width: 160, height: 90, seconds: 190, rate: 5 };
  await openTalk(page, testInfo, { clips: [], cues: [] }, film);
  await expect(button(page, "Transcribe and find clips")).toBeVisible();
  await expect(button(page, "Add captions")).toHaveCount(0);
  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
  await button(page, "Transcript").click();
  await expect(button(page, "Add captions")).toBeVisible();
  await expect(button(page, "Transcribe and find clips")).toHaveCount(0);
});

test("whoever waits can read what is heard, and what comes next", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(
    page,
    LINES.map((text, line) => [8 * line, 8 * line + 7, text]),
  );
  const film = { width: 160, height: 90, seconds: 190, rate: 5 };
  await openTalk(page, testInfo, { clips: [], cues: [] }, film);
  const ask = button(page, "Transcribe and find clips");
  await ask.click();
  await button(page, "Transcribe and find my clips").click();
  // Nobody is asked for what is going on already.
  await expect(
    page.getByRole("heading", { name: "Getting ready to listen…" }),
  ).toBeVisible();
  await expect(ask).toHaveCount(0);
  await expect(page.getByText(/^Captions and clips show up/)).toBeVisible();
  await speech.part();
  const heading = page.getByRole("heading", { name: /^Listening to your/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText(/tastes the way it should\.$/)).toBeVisible();
  for (const colors of ["light", "dark"] as const) {
    await showColors(page, colors);
    await expectAccessible(page, "body");
  }
  // Whoever has one after all does not have to stop this first.
  await button(page, "Use a transcript instead").click();
  await expect(page.getByLabel("Or paste a transcript")).toBeVisible();
  await button(page, "Close dialog").click();
  await button(page, "Clips 0").click();
  await expect(page.getByText(/Its clips show up here/)).toBeVisible();
  await button(page, "Find clips").click();
  await expect(button(page, "Still listening to your video…")).toBeDisabled();
  await button(page, "Close dialog").click();
  await expect(page.getByText("Then ClipRune picks your clips.")).toBeVisible();
  await speech.finish();
  await expect(toast(page)).toContainText("Found one moment");
  await expect(button(page, "Clips 1")).toBeVisible();
  await button(page, "Transcript").click();
  await expect(heading).toHaveCount(0);
  await expect(page.getByLabel("Caption 1", { exact: true })).toBeVisible();
});

test("a project without clips opens at what there is to do", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips: [], cues: [] });
  const next = button(page, "Add captions");
  await expect(next).toBeVisible();
  await expect(page.getByText("Saved on this device")).toBeVisible();
  // It is the same after a reload, from the list, and on a phone.
  await page.reload();
  await expect(next).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(next).toBeInViewport();
  await button(page, "Back to projects").click();
  await page.getByRole("button", { name: /^Open / }).click();
  await expect(next).toBeInViewport();
});

test("a clip is called something else right where it is listed", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  const field = page.getByLabel("Clip title", { exact: true });
  const title = clipTitle(page);
  await expect(title).toHaveText("The water");
  // A card that is only clicked keeps its title, whatever is typed then.
  await title.click();
  await expect(field).toHaveCount(0);
  await button(page, "Rename").click();
  await expect(field).toBeFocused();
  await page.keyboard.type(
    "Why coffee is mostly water, and what follows from that",
  );
  // All of it is seen, in as many rows as it takes.
  expect(
    await field.evaluate(
      ({ scrollHeight, clientHeight }) => scrollHeight - clientHeight,
    ),
  ).toBeLessThanOrEqual(1);
  // It gives the keyboard back, and no second row begins.
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(button(page, "Rename")).toBeFocused();
  await expect(title).toHaveText(
    "Why coffee is mostly water, and what follows from that",
  );
  await expect(page.getByRole("region", { name: "Timeline" })).toContainText(
    "Why coffee is mostly water",
  );
  // All that was typed is one step.
  await button(page, "Undo").click();
  await expect(title).toHaveText("The water");
  await expect(button(page, "Undo")).toBeDisabled();

  // Somebody can change their mind, and nothing is called nothing.
  await page.getByRole("button", { name: /CLIP 02/ }).dblclick();
  await expect(field).toHaveValue("The wait");
  await page.keyboard.type("Something else");
  await page.keyboard.press("Escape");
  await expect(title).toHaveText("The wait");
  await button(page, "Rename").click();
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(title).toHaveText("The wait");
  await expect(field).toHaveCount(0);
});

test("captions are text to read, and show their controls where somebody works", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  await button(page, "Transcript").click();
  const panel = page.getByRole("region", { name: "Clips and transcript" });
  await expect(panel.locator("input[type=number]")).toHaveCount(0);
  await page.getByLabel("Caption 1", { exact: true }).click();
  await expect(page.getByLabel("Caption 1 end seconds")).toHaveValue("2.8");
  // What is above the button goes away with this click, which has to count.
  const box = (await button(page, "Start clip at caption 3").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  const selection = page.getByRole("region", {
    name: "Transcript clip selection",
  });
  await expect(selection).toContainText("Start set at 00:06.0.");
  // Now it is about a clip, and not about single captions.
  await expect(panel.locator("input[type=number]")).toHaveCount(0);
  await button(page, "End clip at caption 4").click();
  await selection.getByRole("button", { name: "Create clip" }).click();
  await expect(button(page, "Clips 3")).toBeVisible();

  // Keyboards get there as well, one caption after the other.
  await button(page, "Transcript").click();
  await page.getByLabel("Search transcript").focus();
  for (let press = 0; press < 6; press++) await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute(
    "aria-label",
    /^(Caption|Start clip at caption|End clip at caption) 1/i,
  );
  await expect(page.getByLabel("Caption 1 end seconds")).toBeVisible();
});

test("what is offered about a project is gone together with it", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Duplicate").click();
  await button(page, "Delete").click();
  await expect(toast(page)).toContainText("Clip deleted.");
  await button(page, "Back to projects").click();
  await expect(
    page.getByRole("heading", { name: "Your projects" }),
  ).toBeVisible();
  // "Bring it back" would have nothing to bring back here.
  await expect(toast(page)).toHaveCount(0);
  // Whoever wants to import something can do so with one click.
  const asked = page.waitForEvent("filechooser");
  await button(page, "Import a video").click();
  expect((await asked).isMultiple()).toBe(true);
});

/** When the project was changed for the last time, and what it has heard. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const id = new URL(location.href).searchParams.get("project")!;
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("cliprune-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const project = await new Promise<{ updatedAt: number; waveform?: object }>(
      (resolve) => {
        const request = database
          .transaction("metadata")
          .objectStore("metadata")
          .get(id);
        request.onsuccess = () => resolve(request.result);
      },
    );
    database.close();
    return { at: project.updatedAt, isHeard: !!project.waveform };
  });

test("a short video shows its sound by itself, and that is no edit", async ({
  page,
  context,
}, testInfo) => {
  await haveCores(page, 4);
  await openTalk(page, testInfo, { clips, cues });
  await expect(page.getByText("Saved on this device")).toBeVisible();
  const before = await stored(page);
  const peaks = page.locator(".audio-peaks");
  await expect(peaks).toHaveCount(1);
  await expect(button(page, "Undo")).toBeDisabled();
  // Long enough for a project that has changed to be saved.
  await page.waitForTimeout(900);
  expect(await stored(page)).toEqual({ ...before, isHeard: false });

  // So two tabs that only look at a project never get in each other's way.
  const other = await context.newPage();
  await haveCores(other, 4);
  await other.goto(page.url());
  await expect(other.locator(".audio-peaks")).toHaveCount(1);
  await page.getByLabel("Project name").fill("Coffee");
  await expect.poll(async () => (await stored(page)).isHeard).toBe(true);
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await expect(page.getByText(/changed in another tab/i)).toHaveCount(0);
  // It is there right away the next time.
  await page.reload();
  await expect(peaks).toHaveCount(1);
  await other.close();
});

test("a part that is closed says so if something in it does not work", async ({
  page,
}, testInfo) => {
  await firstVisit(page);
  const [first, ...others] = cues;
  await openTalk(page, testInfo, {
    clips,
    cues: [
      { ...first, translated: { Spanish: "Nadie te lo dice." } },
      ...others,
    ],
    captionStyle: "clean",
    captionLanguage: "Spanish",
    music: { id: "gone", name: "Our song" },
  });
  await button(page, "Captions").click();
  await expect(part(page, "Languages")).toHaveText("Languages3 not translated");
  await button(page, "Sound").click();
  await expect(part(page, "Music")).toHaveText("MusicFile is missing");
});

test("a video without sound is nothing to complain about", async ({
  page,
}, testInfo) => {
  await haveCores(page, 4);
  await page.goto("/");
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(numberedFilm(testInfo, "waves.mp4", { silent: true }));
  await expect(page.getByLabel("Project name")).toHaveValue("waves");
  // It has been listened to once there is a button for that.
  const show = button(page, "Show audio waveform");
  await expect(show).toBeVisible();
  const reason = page.getByText("This video has no sound.");
  await expect(reason).toHaveCount(0);
  await button(page, "Tighten").click();
  await expect(reason).toHaveCount(0);
  await show.click();
  await expect(reason.first()).toBeVisible();
  await expect(button(page, "Try again")).toHaveCount(0);
});

test("nobody has to wait for what ClipRune hears by itself", async ({
  page,
}, testInfo) => {
  await haveCores(page, 4);
  await keepsWhatIsHeard(page);
  await openTalk(page, testInfo, { clips: [], cues });
  await button(page, "Clips 0").click();
  await button(page, "Find clips").click();
  await button(page, "Custom").click();
  await page.getByLabel("Minimum length (seconds)").fill("5");
  await page.getByLabel("Maximum length (seconds)").fill("11");
  // By now, it listens.
  await page.waitForTimeout(1_200);
  await expect(button(page, "Find my clips")).toBeEnabled();
});

test("everything about an export is behind the button for it", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  await expect(
    await inMenu(page, "This clip", "More ways to export"),
  ).toBeVisible();
  await expect(page.getByRole("menu")).toContainText(
    "All 2 at once, or some of them",
  );
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  const dialog = page.getByRole("dialog");
  await expect(button(page, "Export selected")).toBeVisible();
  await button(page, "Close dialog").click();
  await fromMenu(page, "Only the sound", "More ways to export");
  await expect(dialog.getByLabel("Sound format")).toBeVisible();
  await button(page, "Close dialog").click();
  await fromMenu(page, "This clip", "More ways to export");
  await expect(dialog.getByLabel("Video format")).toBeVisible();
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`the calm studio is clear in both themes on ${device}`, async ({
    page,
  }, testInfo) => {
    const phone = viewport.width < 500;
    await firstVisit(page);
    await page.setViewportSize(viewport);
    const check = async (where: string) => {
      for (const theme of ["dark", "light"] as const) {
        await showColors(page, theme);
        await expectAccessible(page, where);
      }
      const wider = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(wider).toBeLessThanOrEqual(0);
    };
    await page.goto("/");
    await expect(button(page, "Import a video")).toBeInViewport({ ratio: 1 });
    await check(".main");
    await openTalk(page, testInfo, { cues });
    // The next step is in sight, whatever the window is like.
    await expect(button(page, "Use all of it as one clip")).toBeInViewport({
      ratio: 1,
    });
    await check(".editor");

    await openTalk(page, testInfo, { clips, cues });
    for (const menu of ["Menu", "More ways to export"] as const) {
      await inMenu(page, "Menu", menu);
      const list = page.getByRole("menu", { name: menu, exact: true });
      await expect(list).toBeInViewport({ ratio: 1 });
      for (const item of await list.locator("[role^=menuitem]").all())
        await expect(item.locator("span > span").first()).toBeVisible();
      await check("[role=menu]");
      await page.keyboard.press("Escape");
    }
    if (phone)
      await page
        .getByRole("navigation", { name: "Editor sections" })
        .getByRole("button", { name: "Style" })
        .click();
    for (const tool of await tools(page).getByRole("button").all()) {
      await tool.click();
      await check(".inspector");
    }
    if (!phone) return;
    await fromMenu(page, "Search commands");
    await expect(
      page.getByLabel("Search commands, clips and captions"),
    ).toBeFocused();
  });
