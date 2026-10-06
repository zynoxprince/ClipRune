import { expect, it, vi } from "vitest";
import { frameRect } from "../src/lib/framing";
import { captionDirection, wrapCaption } from "../src/lib/caption-layout";
import { drawFrame } from "../src/lib/render";
import { demoProject } from "../src/lib/demo";
it("fits the entire source and uses the correct axis when cropping", () => {
  expect(frameRect(1920, 1080, 720, 1280, "fit")).toEqual({
    sx: 0,
    sy: 0,
    sw: 1920,
    sh: 1080,
    dx: 0,
    dy: 437.5,
    dw: 720,
    dh: 405,
  });
  const left = frameRect(1920, 1080, 720, 1280, "fill", 0),
    right = frameRect(1920, 1080, 720, 1280, "fill", 100);
  expect(left.sx).toBe(0);
  expect(right.sx + right.sw).toBe(1920);
  const bottom = frameRect(1080, 1920, 1920, 1080, "fill", 50, 100);
  expect(bottom.sy + bottom.sh).toBe(1920);
  expect(bottom.sw).toBe(1080);
});
it("detects the first strong text direction while ignoring punctuation and numbers", () => {
  expect(captionDirection("123 — مرحباً بالعالم")).toBe("rtl");
  expect(captionDirection("שלום עולם")).toBe("rtl");
  expect(captionDirection("Hello مرحباً")).toBe("ltr");
  expect(captionDirection("你好世界")).toBe("ltr");
});
it("never splits emoji families or combining accents across caption lines", () => {
  const result = wrapCaption(
    "👨‍👩‍👧‍👦👨‍👩‍👧‍👦",
    1,
    (text) =>
      Array.from(
        new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
          text,
        ),
      ).length,
  );
  expect(result.map((line) => line.text)).toEqual(["👨‍👩‍👧‍👦", "👨‍👩‍👧‍👦"]);
  expect(
    wrapCaption("e\u0301e\u0301", 2, (t) => t.length).map((line) => line.text),
  ).toEqual(["e\u0301", "e\u0301"]);
});
it("renders complete Arabic lines before applying estimated word highlighting", () => {
  const project = demoProject();
  project.demo = false;
  project.captionStyle = "karaoke";
  project.cues = [{ id: "rtl", start: 0, end: 2, text: "مرحباً بالعالم" }];
  const context = {
    fillRect: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 10 }),
    strokeText: vi.fn(),
    fillText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    direction: "ltr",
  };
  drawFrame(
    context as unknown as CanvasRenderingContext2D,
    null,
    project,
    0.1,
    720,
    1280,
  );
  expect(context.direction).toBe("rtl");
  expect(context.strokeText).toHaveBeenCalledTimes(1);
  expect(context.strokeText.mock.calls[0][0]).toBe("مرحباً بالعالم");
  expect(
    context.fillText.mock.calls.every((call) => call[0] === "مرحباً بالعالم"),
  ).toBe(true);
  expect(context.clip).toHaveBeenCalledOnce();
});
