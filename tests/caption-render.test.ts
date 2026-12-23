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
  const calls: Array<{
    text: string;
    color: unknown;
    alpha: number;
    y: number;
  }> = [];
  const states: Array<{ alpha: number }> = [];
  const context = {
    globalAlpha: 1,
    fillStyle: "",
    direction: "ltr",
    font: "",
    canvas: { width: 1000, height: 1000 },
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string, _x: number, y: number) =>
      calls.push({
        text,
        color: context.fillStyle,
        alpha: context.globalAlpha,
        y,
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
  it("has stars for what nobody gets to hear", () => {
    const bleeps = [{ id: "a", start: 3, end: 3.9 }];
    expect(draw(project({ bleeps }), 1).shown).toEqual([
      "um this is ****** good",
    ]);
    // They follow the voice, and matter as much as the word itself.
    const styled = project({
      ...{ bleeps, captionWordLimit: 2, captionKeywords: true },
      cues: [{ id: "cue", start: 0, end: 5, text, keywords: ["really"] }],
    });
    const { calls } = draw(styled, 3.5);
    expect(calls.map(({ text }) => text).join("")).toContain("is ******");
    // Outlines come first, and letters on top of them.
    const letters = calls.findLast((call) => call.text.includes("*"))!;
    expect(letters.color).toBe(styled.accent);
    expect(draw(project({ bleeps, bleepShown: true }), 1).shown).toEqual([
      text,
    ]);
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

describe("captions of several people", () => {
  /** Everybody says the same, with "really" as a key word. */
  const talk = (changes: Partial<Project> = {}): Project =>
    project({
      captionSpeakers: true,
      captionKeywords: true,
      captionColor: undefined,
      cues: [
        { id: "a", start: 0, end: 5, text, speaker: 0, keywords: ["really"] },
        { id: "b", start: 5, end: 10, text, speaker: 1, keywords: ["really"] },
        { id: "c", start: 10, end: 15, text, keywords: ["really"] },
      ],
      words: undefined,
      speakers: [{ name: "Anna" }, { name: "Ben", color: "#ff0000" }],
      ...changes,
    });
  const colorsAt = (time: number, changes: Partial<Project>) => [
    ...new Set(draw(talk(changes), time).calls.map(({ color }) => color)),
  ];

  it("have the color of whoever talks where a style has one to give", () => {
    const [accent, white, red] = ["#d4f77d", "#ffffff", "#ff0000"];
    /** The text and its key word, for Anna and for Ben. */
    const expected = {
      pop: [accent, white, red, white],
      clean: [accent, white, red, white],
      boxed: [accent, white, red, white],
      serif: [accent, white, red, white],
      impact: [accent, white, red, white],
      // These mark the word that is spoken, or the light around all of them.
      karaoke: [white, accent, white, red],
      highlight: [white, "#12180f", white, "#12180f"],
      glow: [accent, white, red, white],
    } as const;
    for (const [captionStyle, colors] of Object.entries(expected))
      expect(
        [2, 7].flatMap((time) =>
          colorsAt(time, {
            captionStyle: captionStyle as Project["captionStyle"],
          }),
        ),
        captionStyle,
      ).toEqual(colors);
    const loud = (time: number) => colorsAt(time, { captionStyle: "wordpop" });
    expect([loud(0.5), loud(3.5), loud(5.5)]).toEqual([
      [accent],
      [white],
      [red],
    ]);
  });

  it("still tell key words apart from somebody in white", () => {
    const speakers = [{ color: "#FFFFFF" }];
    for (const captionStyle of ["clean", "pop"] as const)
      expect(colorsAt(2, { captionStyle, speakers })).toEqual([
        "#ffffff",
        "#d4f77d",
      ]);
  });

  it("look like all others without the setting, or without a speaker", () => {
    for (const captionStyle of ["pop", "clean", "karaoke", "glow"] as const) {
      const usual = colorsAt(2, { captionStyle, captionSpeakers: false });
      expect(colorsAt(7, { captionStyle, captionSpeakers: false })).toEqual(
        usual,
      );
      expect(colorsAt(12, { captionStyle })).toEqual(usual);
    }
  });

  describe("with names", () => {
    const named = (changes: Partial<Project> = {}) =>
      talk({
        aspect: "1:1",
        captionNames: true,
        captionKeywords: false,
        ...changes,
      });
    const nameAt = (time: number, changes: Partial<Project> = {}) => {
      const { calls, box, context } = draw(named(changes), time);
      const found = calls.find((call) => /Anna|Ben/.test(call.text));
      const [, y, , height] = context.roundRect.mock.calls.at(-1) ?? [];
      return { found, box: box!, calls, tag: { from: y, to: y + height } };
    };

    it("say who talks above the caption, in their color", () => {
      const { found, box, tag } = nameAt(7);
      expect(found).toMatchObject({ text: "Ben", color: "#12180f" });
      expect(tag.to).toBeLessThan(box.y);
      expect(tag.from).toBeGreaterThan(box.y - 120);
      expect(found!.y).toBeGreaterThan(tag.from);
      expect(found!.y).toBeLessThan(tag.to);
      // It does not belong to what can be dragged.
      expect(box).toEqual(draw(named({ captionNames: false }), 7).box);
    });

    it("are only those that somebody has been given", () => {
      expect(nameAt(12).found).toBeUndefined();
      const { calls } = nameAt(2, { speakers: [{ color: "#ff0000" }] });
      expect(calls.map((call) => call.text)).toEqual([text]);
    });

    it("stay where they are, however much is said", () => {
      const long = `${text} and it goes on `.repeat(3).trim();
      const cues = [text, long].map((text, i) => ({
        ...{ id: `${i}`, start: i, end: i + 1 },
        ...{ text, speaker: 0 },
      }));
      const [short, tall] = [0.5, 1.5].map((time) => nameAt(time, { cues }));
      expect(tall.box.height).toBeCloseTo(short.box.height * 2);
      expect(tall.tag).toEqual(short.tag);
      // Nor do they move with the words that arrive.
      const { calls } = nameAt(0.05, { cues, captionAnimation: "fade" });
      expect(calls.map(({ alpha }) => alpha < 1)).toEqual([true, false]);
    });

    it("go below captions at the very top, and never into them", () => {
      const styles = ["clean", "impact", "wordpop"] as const;
      for (const captionStyle of styles)
        for (const captionPosition of [10, 20, 50, 90]) {
          const what = `${captionStyle} at ${captionPosition}`;
          const changes = { captionStyle, captionPosition };
          const { box, tag } = nameAt(7, changes);
          const above = tag.to < box.y;
          expect(above || tag.from > box.y + box.height, what).toBe(true);
          expect(above, what).toBe(captionPosition > 10);
          expect(tag.from, what).toBeGreaterThan(0);
          // Everything else that needs room knows about it.
          const [from, to] = captionSpan(named(changes))!;
          expect(tag.from, what).toBeGreaterThanOrEqual(from * 10 - 1e-6);
          expect(tag.to, what).toBeLessThanOrEqual(to * 10 + 1e-6);
          const plain = captionSpan(named({ ...changes, speakers: [] }))!;
          expect(to - from, what).toBeGreaterThan(plain[1] - plain[0]);
        }
    });

    it("have emoji above them", () => {
      for (const captionStyle of ["clean", "wordpop"] as const) {
        const emojiAt = (captionNames: boolean) => {
          const cues = talk().cues.map((cue) => ({ ...cue, emoji: "🎬" }));
          const { context } = draw(
            named({ captionNames, captionStyle, captionEmoji: true, cues }),
            7,
          );
          return context.translate.mock.calls.at(-1)![1];
        };
        const { tag } = nameAt(7, { captionStyle });
        expect(emojiAt(true)).toBeLessThan(tag.from);
        expect(emojiAt(false)).toBeGreaterThan(emojiAt(true) + 50);
      }
    });

    it("get smaller letters where they would not fit", () => {
      const fonts = (name: string) => {
        const { calls, context } = canvas();
        const used: string[] = [];
        const { fillText } = context;
        context.fillText = (text: string, x: number, y: number) => {
          used.push(context.font);
          return fillText(text, x, y) as never;
        };
        drawCaption(context, named({ speakers: [{ name }] }), 2, 300, 1000);
        const index = calls.findIndex((call) => call.text === name);
        return Number(/(\d+(\.\d+)?)px/.exec(used[index])![1]);
      };
      expect(fonts("Anna")).toBeCloseTo(300 * 0.06 * 0.55);
      expect(fonts("x".repeat(48))).toBeCloseTo((300 * 0.06 * 0.55) / 2);
    });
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
  it("has stars in a title for what a list has", () => {
    const appearance: Clip["appearance"] = { bleepList: ["for it"] };
    const { calls, context } = canvas();
    const styled = project({ captionStyle: "none", ...appearance });
    drawFrame(context, null, styled, 1, 1000, 1000, clip);
    expect(calls.map((call) => call.text)).toEqual(["Wait *** **"]);
  });
});
