import { describe, expect, it } from "vitest";
import { withSpeed } from "../src/lib/cuts";
import { contrastInk } from "../src/lib/overlay-render";
import {
  drawTexts,
  isSticker,
  standing,
  textsAt,
  turned,
} from "../src/lib/text-render";
import { ASPECTS, type Aspect, type TextOverlay } from "../src/lib/types";

/** Letters half as wide as they are high, and emoji that fill their size. */
function canvas() {
  type Drawn = {
    what: "box" | "outline" | "letters";
    text?: string;
    color: unknown;
    alpha: number;
    scale: number;
    /** Where the middle of it is on the canvas. */
    x: number;
    y: number;
    /** What was visible of it, from its own left edge. */
    until?: number;
  };
  const drawn: Drawn[] = [];
  const first = { x: 0, y: 0, turn: 0, scale: 1, alpha: 1, until: Infinity };
  const states: (typeof first)[] = [];
  let state = { ...first };
  const at = (x: number, y: number) => ({
    x:
      state.x +
      state.scale * (x * Math.cos(state.turn) - y * Math.sin(state.turn)),
    y:
      state.y +
      state.scale * (x * Math.sin(state.turn) + y * Math.cos(state.turn)),
  });
  const size = () => parseFloat(/([\d.]+)px/.exec(context.font)![1]);
  const add = (what: Drawn["what"], x: number, y: number, more: object) =>
    drawn.push({
      what,
      color: what === "outline" ? context.strokeStyle : context.fillStyle,
      alpha: state.alpha,
      scale: state.scale,
      ...at(x, y),
      ...more,
    });
  const letters =
    (what: Drawn["what"]) => (text: string, x: number, y: number) =>
      void add(what, x, y, {
        text,
        ...(state.until < Infinity && { until: state.until }),
      });
  let path = { x: 0, y: 0, width: 0, height: 0 };
  const context = {
    font: "",
    fillStyle: "" as string,
    strokeStyle: "" as string,
    get globalAlpha() {
      return state.alpha;
    },
    set globalAlpha(alpha: number) {
      state.alpha = alpha;
    },
    save: () => void states.push({ ...state }),
    restore: () => void (state = states.pop()!),
    translate: (x: number, y: number) => Object.assign(state, at(x, y)),
    rotate: (turn: number) => void (state.turn += turn),
    scale: (by: number) => void (state.scale *= by),
    measureText: (text: string) => ({
      width: [...text].length * size() * 0.5,
      actualBoundingBoxAscent: size() * 0.6,
      actualBoundingBoxDescent: size() * 0.4,
    }),
    beginPath: () => {},
    rect: (x: number, y: number, width: number, height: number) =>
      void (path = { x, y, width, height }),
    roundRect: (x: number, y: number, width: number, height: number) =>
      void (path = { x, y, width, height }),
    clip: () => void (state.until = path.x + path.width),
    fill: () =>
      void add("box", path.x + path.width / 2, path.y + path.height / 2, {
        width: path.width,
      }),
    fillText: letters("letters"),
    strokeText: letters("outline"),
  };
  return {
    drawn,
    context: context as unknown as CanvasRenderingContext2D,
  };
}

const text = (changes: Partial<TextOverlay> = {}): TextOverlay => ({
  id: "text",
  start: 12,
  end: 15,
  text: "Wait for it",
  x: 50,
  y: 30,
  size: 6,
  style: "box",
  color: "#ffffff",
  animation: "pop",
  ...changes,
});
const clip = { start: 10, end: 20 };
const draw = (
  items: TextOverlay[],
  time: number,
  {
    aspect = "9:16" as Aspect,
    range = clip as Parameters<typeof drawTexts>[3],
    accent = "#d4f77d",
    settings = {} as Partial<Parameters<typeof drawTexts>[1]>,
  } = {},
) => {
  const { context, drawn } = canvas();
  const height = 1000;
  const width = height * ASPECTS[aspect];
  const boxes = drawTexts(
    context,
    { accent, aspect, ...settings },
    items,
    range,
    time,
    width,
    height,
  );
  return { boxes, drawn, width, height };
};

describe("emoji by themselves", () => {
  it("are stickers, whatever they are made of", () => {
    for (const sticker of ["🔥", "❤️", "👍🏽", "👨‍👩‍👧", "🇩🇪", "1️⃣", " 🔥\n😂 "])
      expect(isSticker(sticker), sticker).toBe(true);
    for (const words of ["", "  ", "1", "#", "a🔥", "🔥!", "Your text"])
      expect(isSticker(words), words).toBe(false);
  });
  it("have neither a box nor an outline", () => {
    for (const style of ["box", "outline", "shadow"] as const) {
      const { drawn } = draw([text({ text: "🔥", style })], 13);
      expect(drawn.map(({ what }) => what)).toEqual(["letters"]);
    }
  });
});

describe("when a text is there", () => {
  it("begins and ends with its own time, and never has nothing to say", () => {
    const at = (time: number, item = text()) =>
      textsAt([item], clip, time).length;
    expect([11.99, 12, 14.99, 15].map((time) => at(time))).toEqual([
      0, 1, 1, 0,
    ]);
    expect(at(13, text({ text: " \n " }))).toBe(0);
    expect(textsAt(undefined, clip, 13)).toEqual([]);
  });
  it("is still in the last frame of its clip", () => {
    const last = text({ start: 17, end: 20 });
    expect(textsAt([last], clip, 20)).toEqual([last]);
    // The same moment of a longer clip belongs to what comes next.
    expect(textsAt([last], { start: 10, end: 30 }, 20)).toEqual([]);
  });
  it("comes in, stays, and leaves without a jump", () => {
    const alpha = (time: number, item = text(), range = clip) =>
      draw([item], time, { range }).drawn[0]?.alpha;
    expect(alpha(12.01)).toBeLessThan(0.5);
    expect(alpha(12.5)).toBe(1);
    expect(alpha(14.7)).toBe(1);
    expect(alpha(14.9)).toBeCloseTo(0.5);
    const still = text({ animation: "none" });
    expect([12, 14.99].map((time) => alpha(time, still))).toEqual([1, 1]);
  });
  it("misses nothing in the first and last picture of a clip", () => {
    const opening = text({ start: 10, animation: "fade" });
    expect(draw([opening], 10).drawn.every(({ alpha }) => alpha === 1)).toBe(
      true,
    );
    const closing = text({ start: 17, end: 20 });
    expect(draw([closing], 19.98).drawn[0].alpha).toBe(1);
    // One that began before the clip does not come in again.
    const before = draw([text({ start: 6 })], 10.02).drawn[0];
    expect([before.alpha, before.scale]).toEqual([1, 1]);
  });
  it("takes as long to come and go in a clip that plays faster", () => {
    const range = withSpeed({ ...clip, id: "a", title: "A" }, 2);
    const alpha = (time: number) => draw([text()], time, { range }).drawn[0];
    expect(alpha(14.8).alpha).toBeCloseTo(0.5);
    expect(alpha(14.5).alpha).toBe(1);
    // Of its entrance, only half as much has passed at the same moment.
    expect(alpha(12.05).alpha).toBeCloseTo(
      draw([text()], 12.025).drawn[0].alpha,
    );
  });
  it("is all there in a picture that stands still", () => {
    for (const animation of ["pop", "fade", "rise", "type"] as const) {
      const items = standing([text({ animation })]);
      const { drawn } = draw(items!, 12);
      expect(
        drawn.every(({ alpha, scale }) => alpha === 1 && scale === 1),
      ).toBe(true);
      expect(drawn.at(-1)).toMatchObject({ text: "Wait for it" });
      expect(drawn.at(-1)!.until).toBeUndefined();
    }
    expect(standing(undefined)).toBeUndefined();
  });
});

describe("a text that is typed", () => {
  const typed = text({ animation: "type" });
  const shown = (time: number, item = typed) =>
    draw([item], time).drawn.find(({ what }) => what === "letters")!;
  it("shows one letter after another, each in its own place", () => {
    const times = [12.001, 12.1, 12.2, 12.4];
    const parts = times.map((time) => shown(time));
    expect(new Set(parts.map(({ x }) => x)).size).toBe(1);
    const until = parts.map((part) => part.until ?? Infinity);
    expect(until).toEqual([...until].sort((a, b) => a - b));
    expect(new Set(until).size).toBe(times.length);
    // Eleven letters are written in less than half a second.
    expect(shown(12.5).until).toBeUndefined();
  });
  it("is written in time, however long it is", () => {
    const long = text({
      ...typed,
      text: "word ".repeat(59).trim(),
      size: 3,
    });
    const letters = (time: number) =>
      draw([long], time).drawn.filter(({ what }) => what === "letters");
    expect(letters(12.5).length).toBeLessThan(letters(14).length);
    expect(letters(13.85).every(({ until }) => until === undefined)).toBe(true);
  });
});

describe("where a text is", () => {
  const shapes = Object.keys(ASPECTS) as Aspect[];
  it("has its middle where somebody put it, in every shape", () => {
    for (const aspect of shapes) {
      const { boxes, width, height } = draw([text({ x: 40, y: 30 })], 13, {
        aspect,
      });
      const [{ box }] = boxes;
      expect((box.x + box.width / 2) / width, aspect).toBeCloseTo(0.4);
      expect((box.y + box.height / 2) / height, aspect).toBeCloseTo(0.3);
    }
  });
  it("never leaves the frame, turned or not", () => {
    for (const aspect of shapes)
      for (const angle of [0, -5, 45, 90, 180])
        for (const [x, y] of [
          [0, 0],
          [100, 0],
          [0, 100],
          [100, 100],
        ])
          for (const words of ["Hi", "🔥", "A few more words for this one"]) {
            const { boxes, width, height } = draw(
              [text({ x, y, angle, text: words })],
              13,
              { aspect },
            );
            const [{ box }] = boxes;
            const covered = turned(box, angle);
            const [middle, level] = [
              box.x + box.width / 2,
              box.y + box.height / 2,
            ];
            const what = `${words} at ${x}, ${y}, turned by ${angle}`;
            if (covered.width < width) {
              expect(middle - covered.width / 2, what).toBeGreaterThan(0);
              expect(middle + covered.width / 2, what).toBeLessThan(width);
            } else expect(middle).toBeCloseTo(width / 2);
            expect(level - covered.height / 2, what).toBeGreaterThan(0);
            expect(level + covered.height / 2, what).toBeLessThan(height);
          }
  });
  it("wraps, and gets smaller before it fills the whole frame", () => {
    const { boxes, drawn, width, height } = draw(
      [text({ size: 20, text: "word ".repeat(59).trim() })],
      13,
    );
    expect(boxes[0].box.width).toBeLessThan(width);
    expect(boxes[0].box.height).toBeLessThanOrEqual(height * 0.8);
    const lines = drawn.filter(({ what }) => what === "letters");
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.map((line) => line.text).join(" ")).toBe(
      "word ".repeat(59).trim(),
    );
  });
  it("leaves no word alone on the last line", () => {
    const { drawn } = draw(
      [text({ size: 10, text: "So this is what I do" })],
      13,
    );
    const lines = drawn.filter(({ what }) => what === "letters");
    expect(lines.map((line) => line.text)).toEqual(["So this is", "what I do"]);
  });
  it("keeps the lines that somebody wrote, on the side they chose", () => {
    const lines = (align?: TextOverlay["align"]) =>
      draw([text({ text: "One\nand two", align })], 13).drawn.filter(
        ({ what }) => what === "letters",
      );
    expect(lines().map((line) => line.text)).toEqual(["One", "and two"]);
    const [short, long] = lines("left");
    expect(short.x).toBeLessThan(long.x);
    const [first, second] = lines("right");
    expect(first.x).toBeGreaterThan(second.x);
    expect(lines()[0].x).toBeCloseTo(lines()[1].x);
  });
});

describe("how a text looks", () => {
  it("can be read in front of any color", () => {
    for (const color of ["#ffffff", "#12180f", "#ffd166", "accent"]) {
      const accent = "#7c3aed";
      const { drawn } = draw([text({ color })], 13, { accent });
      const box = color === "accent" ? accent : color;
      expect(drawn.map(({ what }) => what)).toEqual(["box", "letters"]);
      expect(drawn.map(({ color }) => color)).toEqual([box, contrastInk(box)]);
    }
  });
  it("has stars for what a list has", () => {
    const said = (settings: Parameters<typeof draw>[2]) =>
      draw([text({ text: "Holy shit, Anna!" })], 13, settings)
        .drawn.flatMap(({ text }) => text ?? [])
        .join(" ");
    expect(said({})).toBe("Holy shit, Anna!");
    expect(said({ settings: { bleep: "strong", bleepList: ["Anna"] } })).toBe(
      "Holy s***, ****!",
    );
  });
  it("draws every box first, so that none covers a letter", () => {
    const { drawn } = draw([text({ text: "One\ntwo\nthree" })], 13);
    expect(drawn.map(({ what }) => what)).toEqual([
      ...["box", "box", "box"],
      ...["letters", "letters", "letters"],
    ]);
  });
  it("has an outline that its letters stand out from", () => {
    const outline = (color: string) =>
      draw([text({ style: "outline", color })], 13).drawn[0];
    expect(outline("#ffffff")).toMatchObject({
      what: "outline",
      color: "#000000d9",
    });
    expect(outline("#12180f")).toMatchObject({ color: "#ffffffe6" });
  });
  it("lies on top of the texts before it", () => {
    const { boxes } = draw(
      [text({ id: "a" }), text({ id: "b", start: 12.5 })],
      13,
    );
    expect(boxes.map(({ id }) => id)).toEqual(["a", "b"]);
  });
});
