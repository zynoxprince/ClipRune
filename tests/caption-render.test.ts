import { describe, expect, it, vi } from "vitest";
import { captionSpan, drawCaption } from "../src/lib/caption-render";
import { demoProject } from "../src/lib/demo";
import { drawFrame } from "../src/lib/render";
import {
  ASPECTS,
  type Aspect,
  type Clip,
  type Project,
  type Word,
} from "../src/lib/types";

/** Records drawn text with 10 px per character, whatever the font. */
function canvas() {
  const calls: Array<{ text: string; color: unknown; alpha: number }> = [];
  const states: Array<{ alpha: number }> = [];
  const context = {
    globalAlpha: 1,
    fillStyle: "",
    direction: "ltr",
    font: "",
    canvas: { width: 1000, height: 1000 },
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string) =>
      calls.push({
        text,
        color: context.fillStyle,
        alpha: context.globalAlpha,
      }),
    save: () => states.push({ alpha: context.globalAlpha }),
    restore: () => {
      context.globalAlpha = states.pop()?.alpha ?? 1;
    },
    strokeText: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
  };
  return {
    calls,
    context: context as unknown as CanvasRenderingContext2D & typeof context,
  };
}
const text = "um this is really good";
const words: Word[] = text
  .split(" ")
  .map((word, i) => ({ text: word, start: i, end: i + 0.9 }));
const project = (changes: Partial<Project> = {}): Project => ({
  ...demoProject(),
  demo: false,
  captionStyle: "clean",
  captionColor: "#eeeeee",
  accent: "#d4f77d",
  cues: [{ id: "cue", start: 0, end: 5, text }],
  words,
  ...changes,
});
const draw = (p: Project, time: number, clip?: Pick<Clip, "cuts">) => {
  const { calls, context } = canvas();
  const box = drawCaption(context, p, time, 1000, 1000, clip);
  return { calls, context, box, shown: calls.map((call) => call.text) };
};

describe("where captions are", () => {
  it("is known before they are drawn, for two lines or a loud word", () => {
    const styles = ["clean", "impact", "wordpop"] as const;
    for (const captionStyle of styles)
      for (const aspect of Object.keys(ASPECTS) as Aspect[])
        for (const captionPosition of [10, 45, 90]) {
          const what = `${captionStyle} in ${aspect} at ${captionPosition}`;
          const settings = { captionStyle, aspect, captionPosition };
          const { context } = canvas();
          const [width, height] = [ASPECTS[aspect] * 1000, 1000];
          // Just enough text for two lines.
          const letters = Math.round((width * 0.85) / 10);
          const word = "x".repeat(Math.ceil(letters * 0.7));
          const cue = { id: "cue", start: 0, end: 5, text: `${word} ${word}` };
          const styled = project({ ...settings, cues: [cue], words: [] });
          const box = drawCaption(context, styled, 1, width, height)!;
          const [from, to] = captionSpan(styled)!;
          // Outlines reach a little further than lines are high.
          expect(box.y / 10, what).toBeGreaterThan(from - 0.6);
          expect((box.y + box.height) / 10, what).toBeLessThan(to + 0.6);
          expect(box.height / 10 / (to - from), what).toBeGreaterThan(0.85);
        }
    expect(captionSpan(project({ captionStyle: "none" }))).toBeUndefined();
  });
});

describe("caption drawing", () => {
  it("shows the whole caption, or only the current burst of words", () => {
    expect(draw(project(), 2.5).shown).toEqual([text]);
    const short = project({ captionWordLimit: 2 });
    expect(draw(short, 0.5).shown).toEqual(["um this"]);
    expect(draw(short, 2.5).shown).toEqual(["is really"]);
    expect(draw(short, 4.5).shown).toEqual(["good"]);
  });
  it("leaves words out of the picture when the clip cuts them out", () => {
    const cuts: Clip["cuts"] = [{ start: 0, end: 0.95, kind: "filler" }];
    expect(draw(project(), 1.5, { cuts }).shown).toEqual([
      "this is really good",
    ]);
    // Highlighting still follows the voice after a word has gone.
    const lit = draw(project({ captionStyle: "karaoke" }), 3.5, { cuts });
    expect(lit.context.rect.mock.calls[0][0]).toBeCloseTo(
      (1000 - 190) / 2 + "this is ".length * 10 - 1000 * 0.06 * 0.04,
      0,
    );
  });
  it("applies the chosen letter case to what is drawn", () => {
    expect(draw(project({ captionCase: "upper" }), 1).shown).toEqual([
      text.toUpperCase(),
    ]);
    expect(
      draw(project({ captionStyle: "impact", captionCase: "typed" }), 1).shown,
    ).toEqual([text]);
  });
  it("boxes the spoken word in the accent color with readable text", () => {
    const { calls, context } = draw(project({ captionStyle: "highlight" }), 2);
    expect(calls.map((call) => call.color)).toEqual(["#eeeeee", "#12180f"]);
    expect(context.roundRect).toHaveBeenCalledOnce();
  });
  it("types words in without moving the ones already there", () => {
    const typing = project({ captionStyle: "typewriter" });
    const halfway = draw(typing, 2.5);
    // The full line is always shaped; a clip hides what was not said yet.
    expect(halfway.shown).toEqual([text]);
    const [x, , width] = halfway.context.rect.mock.calls[0];
    expect(x + width).toBeLessThan((1000 - text.length * 10) / 2 + 130);
    const done = draw(typing, 4.5);
    expect(done.shown).toEqual([text]);
    expect(done.context.clip).not.toHaveBeenCalled();
  });
  it("fades a new burst in, then rests at full strength", () => {
    const fading = project({ captionAnimation: "fade", captionWordLimit: 2 });
    expect(draw(fading, 2.05).calls[0].alpha).toBeLessThan(0.5);
    expect(draw(fading, 2.6).calls[0].alpha).toBe(1);
    expect(draw(fading, 4.05).calls[0].alpha).toBeLessThan(0.5);
  });
  it("moves captions as quickly in a faster or slower clip", () => {
    const fading = project({ captionAnimation: "fade" });
    const alphaAt = (time: number, speed?: number) => {
      const { calls, context } = canvas();
      drawCaption(context, fading, time, 1000, 1000, { speed });
      return calls[0].alpha;
    };
    expect(alphaAt(0.12)).toBeCloseTo(0.5, 5);
    expect(alphaAt(0.24, 2)).toBeCloseTo(0.5, 5);
    expect(alphaAt(0.06, 0.5)).toBeCloseTo(0.5, 5);
  });
  it("draws no outline when it is turned off", () => {
    expect(draw(project(), 1).context.strokeText).toHaveBeenCalledOnce();
    expect(
      draw(project({ captionOutline: 0 }), 1).context.strokeText,
    ).not.toHaveBeenCalled();
  });
  it("reports where the caption is, and nothing when there is none", () => {
    const { box } = draw(project({ captionPosition: 50 }), 1);
    expect(box!.x).toBe((1000 - text.length * 10) / 2);
    expect(box!.y + box!.height / 2).toBeCloseTo(500);
    expect(draw(project(), 9).box).toBeUndefined();
    expect(draw(project({ captionStyle: "none" }), 1).box).toBeUndefined();
  });
});

describe("clip titles", () => {
  const clip: Clip = {
    id: "clip",
    title: "Internal name",
    start: 0,
    end: 5,
    headline: "Wait for it",
  };
  const paint = (time: number, changes: Partial<Clip> = {}) => {
    const { calls, context } = canvas();
    const boxes = drawFrame(
      context,
      null,
      project({ captionStyle: "none", headlineSeconds: 2 }),
      time,
      1000,
      1000,
      { ...clip, ...changes },
    );
    return { shown: calls.map((call) => call.text), boxes };
  };
  it("shows the on-screen title, never the clip's internal name", () => {
    expect(paint(1).shown).toEqual(["Wait for it"]);
    expect(paint(1).boxes.headline).toBeDefined();
    expect(paint(3).shown).toEqual([]);
    expect(paint(1, { headline: "  " }).shown).toEqual([]);
    expect(paint(1, { headline: undefined }).boxes.headline).toBeUndefined();
  });
});
