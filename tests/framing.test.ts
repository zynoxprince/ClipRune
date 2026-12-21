import { expect, it, vi } from "vitest";
import { frameRect, splitPanels, zoomFrameRect } from "../src/lib/framing";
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
it("zooms into the crop without ever leaving the source", () => {
  const plain = frameRect(1920, 1080, 720, 1280, "fill", 50, 50);
  expect(frameRect(1920, 1080, 720, 1280, "fill", 50, 50, 1)).toEqual(plain);
  for (const [x, y] of [
    [0, 0],
    [50, 50],
    [100, 100],
  ]) {
    const r = frameRect(1920, 1080, 720, 1280, "fill", x, y, 2.5);
    expect(r.sw).toBeCloseTo(plain.sw / 2.5);
    expect(r.sh).toBeCloseTo(plain.sh / 2.5);
    expect(r.sx).toBeGreaterThanOrEqual(0);
    expect(r.sy).toBeGreaterThanOrEqual(0);
    expect(r.sx + r.sw).toBeLessThanOrEqual(1920 + 1e-9);
    expect(r.sy + r.sh).toBeLessThanOrEqual(1080 + 1e-9);
  }
  const pushed = zoomFrameRect(plain, 1.12);
  expect(pushed.sx + pushed.sw / 2).toBeCloseTo(plain.sx + plain.sw / 2);
  expect(pushed.sy + pushed.sh / 2).toBeCloseTo(plain.sy + plain.sh / 2);
  expect(zoomFrameRect(plain, 1)).toBe(plain);
});
it("splits every output shape into two panels without a gap", () => {
  for (const [width, height] of [
    [720, 1280],
    [1280, 1280],
    [1024, 1280],
    [2276, 1280],
    [721, 1281],
  ]) {
    const [first, second] = splitPanels(width, height);
    expect(first.width * first.height + second.width * second.height).toBe(
      width * height,
    );
    if (width > height) expect(second.x).toBe(first.width);
    else expect(second.y).toBe(first.height);
  }
});
it("draws each split-screen panel from its own part of the video", () => {
  const drawImage = vi.fn();
  const context = { fillRect: vi.fn(), drawImage, canvas: {} };
  drawFrame(
    context as unknown as CanvasRenderingContext2D,
    { width: 1920, height: 1080 } as HTMLCanvasElement,
    {
      ...demoProject(),
      captionStyle: "none",
      frameMode: "split",
      splitX: 0,
      splitX2: 100,
    },
    1,
    720,
    1280,
  );
  expect(drawImage).toHaveBeenCalledTimes(2);
  const [top, bottom] = drawImage.mock.calls.map((call) => call.slice(1));
  // [sx, sy, sw, sh, dx, dy, dw, dh]: a 720 × 640 panel shows a 1215 px strip.
  expect(top).toEqual([0, 0, 1215, 1080, 0, 0, 720, 640]);
  expect(bottom).toEqual([705, 0, 1215, 1080, 0, 640, 720, 640]);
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
