import { describe, expect, it } from "vitest";
import { textIn } from "./helpers/texts";
import { saidIn } from "@/lib/translate-captions";
import {
  alongWith,
  amountOf,
  clipLines,
  countOf,
  isClipLine,
  linePassages,
  linesOfPost,
  linesOfTexts,
  outOf,
  withTranslatedLines,
} from "@/lib/translate-clips";
import type { Clip } from "@/lib/types";

const clip = (changes: Partial<Clip> = {}): Clip => ({
  ...{ id: "a", title: "Bakery", start: 10, end: 20 },
  headline: "A bakery\nopens today",
  texts: [textIn("hours", "Open daily"), textIn("fire", "🔥")],
  post: {
    title: "Cheap bread",
    caption: "Try it.\n\n👇\nIt is good.",
    hashtags: ["bread", "smallshops"],
  },
  ...changes,
});
/** What a translator makes of everything on these clips. */
const translated = (
  clips: readonly Clip[],
  say: (text: string) => string | undefined,
) =>
  new Map(
    linePassages(clipLines(clips)).flatMap(({ captions: [{ id }], text }) => {
      const said = say(text);
      return said === undefined ? [] : [[id, said] as const];
    }),
  );
const SPANISH: Record<string, string> = {
  "A bakery opens today": "Hoy abre una panadería",
  "Open daily": "Abierto a diario",
  "Cheap bread": "Pan barato",
  "Try it.": "Pruébalo.",
  "It is good.": "Está bueno.",
  "#bread #smallshops": "#pan #pequeñas tiendas",
};
const inSpanish = (text: string) => SPANISH[text];

describe("what is written on clips, for a translator", () => {
  it("is everything that says something", () => {
    expect(clipLines([clip()]).map(({ text }) => text)).toEqual([
      "A bakery\nopens today",
      "Open daily",
      "Cheap bread",
      "Try it.",
      "It is good.",
      "#bread #smallshops",
    ]);
    expect(
      clipLines([
        clip({ headline: undefined, texts: undefined, post: undefined }),
      ]),
    ).toEqual([]);
  });

  it("has an id of its own, whatever clip it is on", () => {
    const lines = clipLines([clip(), clip({ id: "b" })]);
    expect(new Set(lines.map(({ id }) => id)).size).toBe(12);
    expect(lines.every(isClipLine)).toBe(true);
    // Captions have other ones, whatever they are about.
    expect(
      ["cue-1", "a", "clip", "my clip:1"].some((id) => isClipLine({ id })),
    ).toBe(false);
  });

  it("is on the picture, or goes along with it", () => {
    const said = (lines: ReturnType<typeof clipLines>) =>
      lines.map(({ text }) => text);
    expect(said(linesOfTexts(clip()))).toEqual([
      "A bakery\nopens today",
      "Open daily",
    ]);
    expect(said(linesOfPost(clip()))).toEqual([
      ...["Cheap bread", "Try it.", "It is good.", "#bread #smallshops"],
    ]);
  });

  it("comes before all that is said, however late its clip begins", () => {
    const cue = { id: "cue", start: 0, end: 2, text: "Good morning." };
    const said = saidIn({ cues: [cue], clips: [clip()] }, { onlyClips: false });
    const lines = clipLines([clip()]).slice(0, 2);
    const all = alongWith(lines, said);
    expect(all.passages.map(({ text }) => text)).toEqual([
      ...["A bakery opens today", "Open daily", "Good morning."],
    ]);
    expect(all.captions).toEqual([...lines, cue]);
    // How many captions there are does not change.
    expect(all.count).toBe(said.count);
    expect(alongWith([], said)).toEqual(said);
  });

  it("is there when its clip begins", () => {
    const [first] = clipLines([clip()]);
    expect(first).toMatchObject({ start: 10, end: 11 });
    const [short] = clipLines([clip({ end: 10.4 })]);
    expect(short).toMatchObject({ start: 10, end: 10.4 });
  });

  it("comes in one line each", () => {
    expect(linePassages(clipLines([clip()])).map(({ text }) => text)).toEqual(
      Object.keys(SPANISH),
    );
  });

  it("knows what it says in other languages already", () => {
    const [next] = withTranslatedLines(
      [clip()],
      "Spanish",
      translated([clip()], inSpanish),
    );
    expect(
      clipLines([next]).map(({ translated }) => translated?.Spanish),
    ).toEqual([
      "Hoy abre\nuna panadería",
      "Abierto a diario",
      "Pan barato",
      "Pruébalo.",
      "Está bueno.",
      "#pan #pequeñastiendas",
    ]);
    for (const { translated } of clipLines([next]))
      expect(Object.keys(translated!)).toEqual(["Spanish"]);
    for (const line of clipLines([clip()]))
      expect(line).not.toHaveProperty("translated");
    // Ids can be anything, also the name of something that every object has.
    const other = clip({
      texts: [textIn("constructor", "Open daily")],
      translated: { Spanish: { texts: { hours: "Abierto" } } },
    });
    for (const line of clipLines([other]))
      expect(line).not.toHaveProperty("translated");
  });

  it("is there in a language however somebody has divided a post", () => {
    const next = clip({
      translated: { Spanish: { post: { caption: "Pruébalo, está bueno." } } },
    });
    const lines = clipLines([next]).filter(({ translated }) => translated);
    expect(lines.map(({ text }) => text)).toEqual(["Try it.", "It is good."]);
    for (const { translated } of lines)
      expect(translated).toEqual({ Spanish: "Pruébalo, está bueno." });
  });
});

describe("a translation of what is written on clips", () => {
  it("goes to where each of its lines came from", () => {
    const [next] = withTranslatedLines(
      [clip()],
      "Spanish",
      translated([clip()], inSpanish),
    );
    expect(next).toEqual(
      clip({
        translated: {
          Spanish: {
            // It has two lines again, like the title that somebody wrote.
            headline: "Hoy abre\nuna panadería",
            texts: { hours: "Abierto a diario" },
            post: {
              title: "Pan barato",
              // Emoji and empty lines are the same in every language.
              caption: "Pruébalo.\n\n👇\nEstá bueno.",
              hashtags: ["pan", "pequeñastiendas"],
            },
          },
        },
      }),
    );
  });

  it("only changes the clips and the fields that it is about", () => {
    const clips = [
      clip({ translated: { Spanish: { headline: "Pan" } } }),
      clip({ id: "b" }),
    ];
    const next = withTranslatedLines(
      clips,
      "Spanish",
      translated([clips[0]], (text) =>
        text === "Open daily" ? "Abierto" : undefined,
      ),
    );
    expect(next[0].translated).toEqual({
      Spanish: { headline: "Pan", texts: { hours: "Abierto" } },
    });
    expect(next[1]).toBe(clips[1]);
  });

  it("leaves clips alone that it says nothing about", () => {
    const clips = [clip(), clip({ id: "b" })];
    const lines = new Map([["cue", "Hola"]]);
    expect(withTranslatedLines(clips, "Spanish", new Map())).toBe(clips);
    expect(withTranslatedLines(clips, "Spanish", lines)).toBe(clips);
  });

  it("has as many rows on the picture as there were", () => {
    const before = [clip({ texts: [textIn("hours", "Open\ndaily")] })];
    const lines = translated(before, inSpanish);
    const [next] = withTranslatedLines(before, "Spanish", lines);
    expect(next.translated?.Spanish?.texts).toEqual({
      hours: "Abierto\na diario",
    });
  });

  it("knows a post that was written on another system", () => {
    const caption = "Try it.\r\n\r\nIt is good.\rTry it.";
    const before = [clip({ post: { title: "", caption, hashtags: [] } })];
    const lines = translated(before, inSpanish);
    const [next] = withTranslatedLines(before, "Spanish", lines);
    expect(next.translated?.Spanish?.post).toEqual({
      caption: "Pruébalo.\n\nEstá bueno.\nPruébalo.",
    });
  });

  it("does not divide what somebody else has divided already", () => {
    const [next] = withTranslatedLines(
      [clip()],
      "Spanish",
      translated([clip()], () => "Hoy\nabre\nuna panadería"),
    );
    expect(next.translated?.Spanish?.headline).toBe("Hoy\nabre\nuna panadería");
    // A paragraph and a title of a post are one line each.
    expect(next.translated?.Spanish?.post?.title).toBe(
      "Hoy abre una panadería",
    );
    expect(next.translated?.Spanish?.post?.caption?.split("\n")).toHaveLength(
      4,
    );
  });

  it("stays in one row where there are not enough words for more", () => {
    const inGerman = (headline: string, said: string) => {
      const before = [clip({ headline })];
      const lines = translated(before, () => said);
      const [next] = withTranslatedLines(before, "German", lines);
      return next.translated?.German?.headline;
    };
    expect(inGerman("A bakery\nopens", "Neueröffnung")).toBe("Neueröffnung");
    expect(inGerman("A\nbakery\nopens", "a b")).toBe("a b");
    // Said twice on purpose.
    expect(inGerman("New York,\nNew York", "New York, New York")).toBe(
      "New York,\nNew York",
    );
  });

  it("waits for all paragraphs of a post", () => {
    const some = translated([clip()], (text) =>
      text === "It is good." ? undefined : inSpanish(text),
    );
    const [next] = withTranslatedLines([clip()], "Spanish", some);
    expect(next.translated?.Spanish?.post).toEqual({
      title: "Pan barato",
      hashtags: ["pan", "pequeñastiendas"],
    });
  });

  it("needs no translator for a post of nothing but emoji", () => {
    const only = clip({
      post: { title: "Bread", caption: "🔥\n🔥", hashtags: [] },
    });
    const [next] = withTranslatedLines(
      [only],
      "Spanish",
      translated([only], () => "Pan"),
    );
    expect(next.translated?.Spanish?.post).toEqual({ title: "Pan" });
  });

  it.each([
    ["#pan #tiendas", ["pan", "tiendas"]],
    ["# pan # tiendas pequeñas", ["pan", "tiendaspequeñas"]],
    ["pan, tiendas", ["pan", "tiendas"]],
    ["#pan tiendas", ["pan", "tiendas"]],
    ["＃パン ＃小さな 店", ["パン", "小さな店"]],
  ])("makes hashtags of “%s”", (said, hashtags) => {
    const [next] = withTranslatedLines(
      [clip()],
      "Spanish",
      translated([clip()], (text) => (text.startsWith("#") ? said : undefined)),
    );
    expect(next.translated).toEqual({ Spanish: { post: { hashtags } } });
  });

  it("stays within what a project may hold", () => {
    const [next] = withTranslatedLines(
      [clip()],
      "German",
      translated([clip()], () => "👨‍👩‍👧 ".repeat(1000)),
    );
    const { headline, texts, post } = next.translated!.German!;
    expect(headline!.length).toBeLessThanOrEqual(160);
    expect(headline!.length).toBeGreaterThan(140);
    expect(headline!.endsWith("👨‍👩‍👧")).toBe(true);
    expect(texts!.hours.length).toBeLessThanOrEqual(300);
    expect(post!.title!.length).toBeLessThanOrEqual(300);
    expect(post!.caption!.length).toBeLessThanOrEqual(5000);
  });
});

describe("how much there is to translate", () => {
  const cue = (id: string) => ({ id });
  const lines = clipLines([clip(), clip({ id: "b", headline: undefined })]);

  it("tells captions from texts", () => {
    expect(countOf([cue("1"), cue("2"), ...lines])).toEqual({
      captions: 2,
      texts: 5,
    });
    expect(countOf([])).toEqual({ captions: 0, texts: 0 });
    // Two texts of one clip are two, however alike they are.
    const twice = clip({
      ...{ headline: undefined, post: undefined },
      texts: [textIn("a", "Look"), textIn("b", "Look")],
    });
    expect(countOf(clipLines([twice])).texts).toBe(2);
  });

  it("can say how many of them are done", () => {
    expect(outOf(3, [cue("1"), cue("2")])).toBe("3 of 2 captions");
    expect(outOf(0, [cue("1")])).toBe("0 of 1 caption");
    // Lines of a post are no texts of their own, so nobody calls them that.
    expect(outOf(1, [cue("1"), ...lines])).toBe("1 of 12");
    expect(outOf(1234, [cue("1")])).toMatch(/^1,234 of/);
  });

  it("counts every caption, and a post as one text", () => {
    expect(amountOf([cue("1"), cue("2")])).toBe("2 captions");
    expect(amountOf([cue("1")])).toBe("1 caption");
    // A title, two texts and two posts.
    expect(amountOf(lines)).toBe("5 texts");
    expect(amountOf([cue("1"), ...lines])).toBe("1 caption and 5 texts");
    expect(amountOf(lines.slice(0, 1))).toBe("1 text");
    expect(amountOf([])).toBe("0 captions");
    expect(
      amountOf(Array.from({ length: 1234 }, (_, at) => cue(`${at}`))),
    ).toBe("1,234 captions");
  });
});
