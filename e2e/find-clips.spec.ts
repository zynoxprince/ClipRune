import AxeBuilder from "@axe-core/playwright";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Cue, Word } from "../src/lib/types";
import { openTalk } from "./helpers/talk";
import { unfold } from "./helpers/menu";
import { clipTitle } from "./helpers/clips";
import { captionCount } from "./helpers/captions";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Find the moments that matter" });

/** A speech worker that waits for its cue, then returns a ready transcript. */
async function stubSpeech(page: Page) {
  await page.addInitScript(() => {
    const chunks = [
      [0.5, 3, " How did you get your first ten customers?"],
      [3.2, 6.6, " I walked into forty shops in one week."],
      [7.4, 8, " Um, okay."],
      [8.4, 10.8, " It was a bit of an adventure."],
    ].map(([start, end, text]) => ({ text, timestamp: [start, end] }));
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-transcription")
        return new NativeWorker(url, options);
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        postMessage({ jobId, model }: { jobId: string; model: string }) {
          Object.assign(window, {
            __speechModel: model,
            __finishSpeech: () =>
              worker.onmessage?.({
                data: { type: "complete", jobId, output: { text: "", chunks } },
              }),
          });
        },
        terminate() {},
      };
      return worker;
    } as unknown as typeof Worker;
  });
}

test("clips are found on the device, styled, and remembered for next time", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (/analyze|openrouter/.test(request.url())) asked.push(request.url());
  });
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Find clips").click();
  // What is chosen can be read without opening anything.
  await expect(dialog(page)).toContainText("On this device · up to 5");
  await expect(button(page, "On this device")).toBeHidden();
  await unfold(dialog(page), "Where and how many");
  await unfold(dialog(page), "Ready to post");
  await expect(button(page, "On this device")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .include("dialog")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await button(page, "10–30 s").click();
  await page.getByLabel("Give them a look").selectOption("podcast");
  await page.getByLabel("Show the title on screen").check();
  await page.getByLabel("Draft a post").check();
  await button(page, "Find my clips").click();

  await expect(page.locator(".toast")).toContainText("on your device");
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Clips 3")).toHaveCount(0);
  await expect(page.getByText("CUSTOM").first()).toBeVisible();
  // The new clip is ready: selected, with its title on the picture.
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Text" })
    .click();
  await expect(page.getByLabel("On-screen title")).not.toHaveValue("");
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Post" })
    .click();
  await expect(page.getByLabel("Post title")).not.toHaveValue("");
  await page.getByRole("button", { name: /^Remove (it|them)$/ }).click();
  await expect(button(page, "Clips 3")).toBeVisible();
  expect(asked).toEqual([]);

  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await button(page, "Find clips").click();
  await expect(button(page, "10–30 s")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Give them a look")).toHaveValue("podcast");
});

test("one click takes a video without captions all the way to clips", async ({
  page,
}) => {
  await stubSpeech(page);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(
      path.join(process.cwd(), "e2e/fixtures/three-tone-video.mp4"),
    );
  // One that is so short is offered as a clip, but others may be in it.
  await button(page, "Or find clips in it").click();
  // Fifteen seconds are not possible in a video of twelve.
  const go = button(page, "Transcribe and find my clips");
  await expect(dialog(page)).toContainText("only 12 seconds long");
  await expect(go).toBeDisabled();
  await button(page, "Custom").click();
  await page.getByLabel("Minimum length (seconds)").fill("5");
  await page.getByLabel("Maximum length (seconds)").fill("11");
  await page.getByLabel("Speech model", { exact: true }).selectOption("base");
  await go.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("Then ClipRune picks your clips.")).toBeVisible();

  await page.waitForFunction("window.__finishSpeech");
  expect(await page.evaluate("window.__speechModel")).toBe("base");
  await page.evaluate("window.__finishSpeech()");
  await expect(button(page, "Clips 1")).toBeVisible();
  await expect(clipTitle(page)).toHaveText(
    "How did you get your first ten customers?",
  );
  await expect(page.getByLabel("Clip end seconds")).toHaveValue("6.9");
  // Captions and clips are two steps, so the captions survive an undo.
  await button(page, "Undo").click();
  await expect(button(page, "Clips 0")).toBeVisible();
  await button(page, "Transcript").click();
  await expect(captionCount(page, 7)).toBeVisible();
});

test("nothing new to find is explained, and nothing is added", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Find clips").click();
  await button(page, "Custom").click();
  await page.getByLabel("Minimum length (seconds)").fill("71");
  await page.getByLabel("Maximum length (seconds)").fill("72");
  // Something that long would mostly repeat the clips of the sample.
  await button(page, "Find my clips").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Nothing new stands out",
  );
  await button(page, "Close dialog").click();
  await expect(button(page, "Clips 3")).toBeVisible();
});

test("AI suggestions get the same finishing touches, which can be undone", async ({
  page,
}) => {
  await page.route("**/api/analyze", (route) =>
    route.fulfill({
      json: {
        clips: [
          {
            title: "A new AI clip",
            start: 0,
            end: 23,
            score: 90,
            reason: "Complete thought.",
            hook: "Start here.",
          },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips" })
    .click();
  await button(page, "Find clips").click();
  await unfold(dialog(page), "Where and how many");
  await button(page, "With AI").click();
  expect(
    await dialog(page).evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).toBe(true);
  await button(page, "Add your key").click();
  await page.getByLabel("OpenRouter API key").fill("test-key");
  await button(page, "Save settings").click();

  await button(page, "Find clips").click();
  await expect(dialog(page)).toContainText("With AI · up to 5");
  // What leaves the device is said without opening anything.
  await expect(
    dialog(page).getByText(
      "Your transcript is sent to OpenRouter and billed to your key.",
    ),
  ).toBeVisible();
  await unfold(dialog(page), "Ready to post");
  await page.getByLabel("Show the title on screen").check();
  await button(page, "Find my clips").click();
  await expect(button(page, "Clips 4")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style" })
    .click();
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Text" })
    .click();
  await expect(page.getByLabel("On-screen title")).toHaveValue("A new AI clip");
  await button(page, "Undo").click();
  await expect(page.getByLabel("On-screen title")).toHaveValue("");
});

/** Somebody talks alone, 0.4 seconds for each word. */
async function openSpeech(page: Page, testInfo: TestInfo, text: string) {
  const words: Word[] = [];
  const cues: Cue[] = [];
  let time = 0;
  for (const sentence of text.split(/(?<=[.?!])\s+/u)) {
    const said = sentence.split(/\s+/u).map((text) => {
      const start = time;
      time = Math.round((time + 0.4) * 10) / 10;
      return { text, start, end: time };
    });
    words.push(...said);
    for (let at = 0; at < said.length; at += 6) {
      const some = said.slice(at, at + 6);
      cues.push({
        id: `caption ${cues.length}`,
        start: some[0].start,
        end: some.at(-1)!.end,
        text: some.map(({ text }) => text).join(" "),
      });
    }
    time = Math.round((time + 0.3) * 10) / 10;
  }
  const film = { width: 320, height: 180, seconds: Math.ceil(time) };
  await openTalk(page, testInfo, { cues, words }, film);
}

test("a video in German gets clips by what is said in German", async ({
  page,
}, testInfo) => {
  await openSpeech(
    page,
    testInfo,
    `Hallo zusammen und herzlich willkommen auf meinem Kanal. Ähm, fast alle
    machen beim Brot denselben Fehler. Du brauchst nur Mehl, Wasser und Salz.
    Um acht Uhr abends stelle ich den Teig in den Kühlschrank, und da bleibt er
    bis zum Morgen. Warum kneten so viele Leute ihren Teig zehn Minuten lang?
    Das ist gar nicht nötig. Die Zeit macht die Arbeit, nicht deine Hände. Und
    nach zwanzig Minuten ist die Kruste richtig knusprig. Vergesst nicht, den
    Kanal zu abonnieren. Bis zum nächsten Mal, tschüss.`,
  );
  // The transcript says what comes next, for as long as there is no clip.
  await button(page, "Or find clips in it").click();
  await expect(dialog(page)).toContainText("in Dutch, English, French, German");
  await button(page, "10–30 s").click();
  await unfold(dialog(page), "Ready to post");
  await page.getByLabel("Cut filler words and long pauses").check();
  await page.getByLabel("Draft a post").check();
  await button(page, "Find my clips").click();
  await expect(button(page, "Clips 2")).toBeVisible();
  await button(page, "Transcript").click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toBeVisible();
  await expect(button(page, "Or find clips in it")).toHaveCount(0);
  await button(page, "Clips 2").click();

  // Nobody is greeted by a clip.
  const [question, claim] = [
    "Warum kneten so viele Leute ihren Teig zehn Minuten lang?",
    "Fast alle machen beim Brot denselben Fehler",
  ];
  const tool = (name: string) =>
    page
      .getByRole("group", { name: "Clip tools" })
      .getByRole("button", { name });
  await tool("Post").click();
  await expect(page.getByLabel("Post title")).toHaveValue(question);
  await expect(page.getByLabel("Hashtags")).toHaveValue(/#Teig/);
  await expect(page.getByLabel("Hashtags")).not.toHaveValue(/Leute|Minuten/);

  await page.getByRole("button", { name: claim }).first().click();
  await expect(page.getByLabel("Post title")).toHaveValue(claim);
  await tool("Tighten").click();
  await expect(
    page.getByRole("checkbox", { name: /^Remove filler words \(äh, ähm\)/ }),
  ).toBeChecked();
  await expect(page.getByText("1 found in this clip")).toBeVisible();
  // "Um acht Uhr" is no "um".
  const words = page.getByRole("group", { name: "Words in this clip" });
  await expect(words.getByRole("button", { pressed: true })).toHaveText([
    "Ähm,",
  ]);
  await expect(
    words.getByRole("button", { name: "Um", exact: true }),
  ).toBeVisible();
});

test("the finder says when it does not know a language", async ({
  page,
}, testInfo) => {
  await openSpeech(
    page,
    testInfo,
    `Привет всем, это мой новый канал. Почему так много людей делают одну и ту
    же ошибку? Я не знаю, но это было очень дорого. Нам нужно только десять
    минут, и всё будет хорошо. Что вы об этом думаете?`,
  );
  await button(page, "Clips 0").click();
  await button(page, "Find clips").click();
  await expect(dialog(page)).toContainText(
    "ClipRune does not know this language, so it goes by questions, numbers and pauses.",
  );
  await unfold(dialog(page), "Where and how many");
  await button(page, "With AI").click();
  await expect(dialog(page)).not.toContainText("does not know this language");
  await button(page, "On this device").click();
  await button(page, "10–30 s").click();
  await button(page, "Find my clips").click();
  await expect(clipTitle(page)).toHaveText(
    "Почему так много людей делают одну и ту же ошибку?",
  );
});
