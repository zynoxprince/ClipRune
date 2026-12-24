import { describe, expect, it } from "vitest";
import {
  clipIn,
  clipInLanguage,
  draftLanguage,
  isSaidIn,
  languagesIn,
  postIn,
  rewriteClip,
  shownLanguage,
  translationsOf,
  withoutLostWords,
  withoutWordsIn,
  withTextsFrom,
  withTextsOnly,
  withWords,
  wordsOf,
} from "@/lib/clip-languages";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { textIn } from "./helpers/texts";
import type { Clip } from "@/lib/types";

const post = { title: "Cheap bread", caption: "Try it.", hashtags: ["bread"] };
const clip = (changes: Partial<Clip> = {}): Clip => ({
  ...{ id: "a", title: "Bakery", start: 0, end: 20 },
  headline: "A bakery opens",
  texts: [textIn("hours", "Open daily"), textIn("fire", "🔥")],
  post,
  ...changes,
});
const spanish = clip({
  translated: {
    Spanish: {
      headline: "Abre una panadería",
      texts: { hours: "Abierto a diario" },
      post: { title: "Pan barato" },
    },
    German: { headline: "Eine Bäckerei öffnet" },
  },
});

describe("the language in which a clip is seen", () => {
  it("is the large one of its captions", () => {
    expect(shownLanguage({})).toBeUndefined();
    expect(shownLanguage({ captionLanguage: "original" })).toBeUndefined();
    expect(shownLanguage({ captionLanguage: "Spanish" })).toBe("Spanish");
  });

  it("can be another one than that of the other clips", () => {
    const project = { captionLanguage: "Spanish" } as const;
    const appearance = { captionLanguage: "original" } as const;
    expect(shownLanguage(project, { appearance })).toBeUndefined();
    expect(shownLanguage(project, {})).toBe("Spanish");
    expect(
      shownLanguage({}, { appearance: { captionLanguage: "German" } }),
    ).toBe("German");
  });
});

describe("a clip that is meant to be seen in one language", () => {
  it("has nothing below it, and still looks like before", () => {
    const { appearance } = clipInLanguage(
      clip({
        appearance: { accent: "#ff0000", captionSecond: "German" },
      }),
      "Spanish",
    );
    expect(appearance).toEqual({
      ...{ accent: "#ff0000" },
      ...{ captionLanguage: "Spanish", captionSecond: "none" },
    });
    expect(shownLanguage({}, { appearance })).toBe("Spanish");
    // The project does not decide about this one anymore.
    expect(
      shownLanguage(
        { captionLanguage: "Spanish" },
        clipInLanguage(clip(), "original"),
      ),
    ).toBeUndefined();
  });
});

describe("the language for a new post", () => {
  const cues = [
    { id: "1", start: 0, end: 5, text: "Hi", translated: { Spanish: "Hola" } },
    { id: "2", start: 5, end: 10, text: "Bye", translated: { German: "" } },
    { id: "3", start: 10, end: 15, text: " " },
    { id: "4", start: 20, end: 25, text: "Yes", translated: { Spanish: "Sí" } },
  ];
  const from = (start: number, end: number) => ({ start, end });

  it("is one in which something is said in the clip", () => {
    expect(isSaidIn({ cues }, from(0, 5), "Spanish")).toBe(true);
    expect(isSaidIn({ cues }, from(4.9, 9), "Spanish")).toBe(true);
    // Others are translated, but they end or begin next to this clip.
    expect(isSaidIn({ cues }, from(5, 20), "Spanish")).toBe(false);
    expect(isSaidIn({ cues }, from(5, 10), "German")).toBe(false);
    expect(isSaidIn({ cues }, from(5, 10), "original")).toBe(true);
    expect(isSaidIn({ cues }, from(10, 15), "original")).toBe(false);
  });

  it("is the one that people see, if captions have it", () => {
    const project = { cues, captionLanguage: "Spanish" } as const;
    expect(draftLanguage(project, from(0, 5))).toBe("Spanish");
    expect(draftLanguage(project, from(5, 10))).toBe("original");
    expect(draftLanguage({ cues }, from(0, 5))).toBe("original");
    expect(
      draftLanguage(project, {
        ...from(0, 5),
        appearance: { captionLanguage: "original" },
      }),
    ).toBe("original");
  });

  it("knows what somebody has written in it already", () => {
    expect(postIn(spanish, "original")).toBe(post);
    expect(postIn(spanish, "Spanish")).toEqual({ title: "Pan barato" });
    expect(postIn(spanish, "German")).toBeUndefined();
    expect(postIn(spanish, "Hindi")).toBeUndefined();
    expect(postIn(clip(), "Spanish")).toBeUndefined();
  });
});

describe("a clip in another language", () => {
  it("has everything that somebody has translated", () => {
    const seen = clipIn(spanish, "Spanish");
    expect(seen.headline).toBe("Abre una panadería");
    expect(seen.texts?.map(({ text }) => text)).toEqual([
      "Abierto a diario",
      "🔥",
    ]);
    // What nobody has translated is seen as it was written.
    expect(seen.post).toEqual({ ...post, title: "Pan barato" });
    expect(seen.title).toBe("Bakery");
  });

  it("changes nothing else about its texts", () => {
    const [before, sticker] = spanish.texts!;
    const [after, same] = clipIn(spanish, "Spanish").texts!;
    expect(after).toEqual({ ...before, text: "Abierto a diario" });
    expect(same).toBe(sticker);
  });

  it("can have a title or a post that was only written in it", () => {
    const seen = clipIn(
      clip({
        headline: undefined,
        post: undefined,
        translated: { Hindi: { headline: "बेकरी", post: { caption: "रोटी" } } },
      }),
      "Hindi",
    );
    expect(seen.headline).toBe("बेकरी");
    expect(seen.post).toEqual({ title: "", caption: "रोटी", hashtags: [] });
  });

  it("is the same clip where there is nothing in that language", () => {
    expect(clipIn(spanish, undefined)).toBe(spanish);
    expect(clipIn(spanish, "original")).toBe(spanish);
    expect(clipIn(spanish, "Hindi")).toBe(spanish);
    expect(clipIn(clip(), "Spanish")).toMatchObject(clip());
  });

  it("stays the same as long as the clip does", () => {
    expect(clipIn(spanish, "Spanish")).toBe(clipIn(spanish, "Spanish"));
    expect(clipIn(spanish, "German")).not.toBe(clipIn(spanish, "Spanish"));
    expect(clipIn({ ...spanish }, "Spanish")).not.toBe(
      clipIn(spanish, "Spanish"),
    );
  });

  it("does not become that of yet another language", () => {
    const seen = clipIn(spanish, "Spanish");
    expect(clipIn(seen, "German")).toBe(seen);
    expect(clipIn(seen, "Spanish")).toBe(seen);
  });

  it("does not take the names of functions for words", () => {
    const odd = clip({
      texts: [textIn("toString", "Words")],
      translated: { Spanish: { texts: { hours: "Abierto" } } },
    });
    expect(clipIn(odd, "Spanish").texts?.[0].text).toBe("Words");
  });
});

describe("writing on a clip", () => {
  it("changes what it was made with", () => {
    const next = withWords(clip(), {
      headline: "New",
      texts: { hours: "Closed" },
      post: { caption: "Changed" },
    });
    expect(next).toEqual(
      clip({
        headline: "New",
        texts: [textIn("hours", "Closed"), textIn("fire", "🔥")],
        post: { ...post, caption: "Changed" },
      }),
    );
  });

  it("leaves what it was made with alone in another language", () => {
    const next = withWords(
      clip(),
      { headline: "Pan", texts: { hours: "Abierto" }, post: { title: "Pan" } },
      "Spanish",
    );
    expect(next).toEqual(
      clip({
        translated: {
          Spanish: {
            headline: "Pan",
            texts: { hours: "Abierto" },
            post: { title: "Pan" },
          },
        },
      }),
    );
  });

  it("only changes what is given", () => {
    const next = withWords(
      spanish,
      { texts: { fire: "Fuego" }, post: { caption: "Pruébalo." } },
      "Spanish",
    );
    expect(next.translated).toEqual({
      ...spanish.translated,
      Spanish: {
        headline: "Abre una panadería",
        texts: { hours: "Abierto a diario", fire: "Fuego" },
        post: { title: "Pan barato", caption: "Pruébalo." },
      },
    });
    const title = withWords(
      spanish,
      { headline: "Pan", post: { title: undefined, caption: "Ya" } },
      "Spanish",
    );
    expect(title.translated?.Spanish).toEqual({
      headline: "Pan",
      texts: { hours: "Abierto a diario" },
      post: { title: "Pan barato", caption: "Ya" },
    });
  });

  it("keeps spaces while somebody types, but no words without letters", () => {
    expect(
      withWords(clip(), { headline: "Pan " }, "Spanish").translated,
    ).toEqual({ Spanish: { headline: "Pan " } });
    expect(
      withWords(
        spanish,
        {
          headline: "  ",
          texts: { hours: "" },
          post: { title: "\n", caption: " ", hashtags: [] },
        },
        "Spanish",
      ).translated,
    ).toEqual({ German: { headline: "Eine Bäckerei öffnet" } });
  });

  it("leaves nothing behind once the last word is gone", () => {
    const once = withWords(clip(), { headline: "Pan" }, "Spanish");
    const none = withWords(once, { headline: "" }, "Spanish");
    expect(none).toStrictEqual(clip());
    expect("translated" in none).toBe(false);
  });

  it("takes an empty title or post away", () => {
    const next = withWords(clip(), {
      headline: "",
      post: { title: "", caption: " ", hashtags: [] },
    });
    expect(next.headline).toBeUndefined();
    expect(next.post).toBeUndefined();
    // A text is still there without words, until somebody removes it.
    expect(withWords(clip(), { texts: { hours: "" } }).texts).toEqual([
      ...[textIn("hours", ""), textIn("fire", "🔥")],
    ]);
  });

  it("begins a post with any of its parts", () => {
    const bare = clip({ post: undefined });
    expect(withWords(bare, { post: { hashtags: ["pan"] } }).post).toEqual({
      title: "",
      caption: "",
      hashtags: ["pan"],
    });
    expect(
      withWords(bare, { post: { hashtags: ["pan"] } }, "Spanish").translated,
    ).toEqual({ Spanish: { post: { hashtags: ["pan"] } } });
  });
});

describe("the words of a clip", () => {
  it("can be read and written back", () => {
    const words = wordsOf(clip());
    expect(words).toEqual({
      headline: "A bakery opens",
      texts: { hours: "Open daily", fire: "🔥" },
      post,
    });
    expect(withWords(clip(), words)).toEqual(clip());
    expect(wordsOf({})).toEqual({});
  });

  it("are listed language by language", () => {
    expect(translationsOf(spanish).map(([language]) => language)).toEqual([
      "Spanish",
      "German",
    ]);
    expect(translationsOf(clip())).toEqual([]);
  });

  it("go with the text that they belong to", () => {
    const [, sticker] = spanish.texts!;
    const next = withoutLostWords({ ...spanish, texts: [sticker] });
    expect(next.translated).toEqual({
      Spanish: {
        headline: "Abre una panadería",
        post: { title: "Pan barato" },
      },
      German: { headline: "Eine Bäckerei öffnet" },
    });
    expect(withoutLostWords(spanish)).toBe(spanish);
    expect(withoutLostWords(clip({ texts: undefined }))).toEqual(
      clip({ texts: undefined }),
    );
  });

  it("leave no language behind that nothing is written in", () => {
    const only = clip({
      texts: undefined,
      translated: { Spanish: { texts: { hours: "Abierto" } } },
    });
    expect("translated" in withoutLostWords(only)).toBe(false);
  });

  it("can be taken out in one language", () => {
    const plain = clip({ id: "b" });
    const [first, second] = withoutWordsIn([spanish, plain], "Spanish");
    expect(first.translated).toEqual({
      German: { headline: "Eine Bäckerei öffnet" },
    });
    expect(second).toBe(plain);
  });
});

describe("a clip that is written in another way", () => {
  const change = {
    text: (text: string) => text.toUpperCase(),
    tag: (tag: string) => `${tag}s`,
  };

  it("changes in all of its languages", () => {
    const next = rewriteClip(
      clip({
        translated: {
          ...spanish.translated,
          Hindi: { post: { caption: "Roti", hashtags: ["roti"] } },
        },
      }),
      change,
    );
    expect(next).toEqual({
      ...clip(),
      headline: "A BAKERY OPENS",
      texts: [textIn("hours", "OPEN DAILY"), textIn("fire", "🔥")],
      post: { title: "CHEAP BREAD", caption: "TRY IT.", hashtags: ["breads"] },
      translated: {
        Spanish: {
          headline: "ABRE UNA PANADERÍA",
          texts: { hours: "ABIERTO A DIARIO" },
          post: { title: "PAN BARATO" },
        },
        German: { headline: "EINE BÄCKEREI ÖFFNET" },
        Hindi: { post: { caption: "ROTI", hashtags: ["rotis"] } },
      },
    });
    // The name of a clip is only for whoever edits it.
    expect(next.title).toBe("Bakery");
  });

  it("knows how long each of its texts can be", () => {
    const limits: [string, number][] = [];
    rewriteClip(spanish, {
      text: (text, limit) => {
        limits.push([text, limit]);
        return text;
      },
      tag: (tag) => tag,
    });
    const { headlineCharacters, textCharacters } = PROJECT_LIMITS;
    const { postTitleCharacters, postCaptionCharacters } = PROJECT_LIMITS;
    expect(limits).toEqual([
      ["A bakery opens", headlineCharacters],
      ["Open daily", textCharacters],
      ["🔥", textCharacters],
      ["Cheap bread", postTitleCharacters],
      ["Try it.", postCaptionCharacters],
      ["Abre una panadería", headlineCharacters],
      ["Abierto a diario", textCharacters],
      ["Pan barato", postTitleCharacters],
      ["Eine Bäckerei öffnet", headlineCharacters],
    ]);
  });

  it("gets nothing that it did not have", () => {
    const bare = { id: "a", title: "Bakery", start: 0, end: 20 };
    expect(rewriteClip(bare, change)).toStrictEqual(bare);
  });
});

describe("texts that are used on another clip", () => {
  const other = clip({
    ...{ id: "b", headline: undefined, post: undefined },
    texts: [textIn("copy", "Open daily")],
  });

  it("say the same there, in all languages", () => {
    const ids = new Map([["hours", "copy"]]);
    expect(withTextsFrom(other, spanish, ids).translated).toEqual({
      Spanish: { texts: { copy: "Abierto a diario" } },
    });
    // What the clip says already stays with that.
    const german = {
      ...other,
      translated: { Spanish: { headline: "Pan", texts: { own: "Sí" } } },
    };
    expect(withTextsFrom(german, spanish, ids).translated).toEqual({
      Spanish: {
        headline: "Pan",
        texts: { own: "Sí", copy: "Abierto a diario" },
      },
    });
  });

  it("bring nothing along for those that stay where they are", () => {
    expect(withTextsFrom(other, spanish, new Map([["fire", "copy"]]))).toBe(
      other,
    );
    expect(withTextsFrom(other, clip(), new Map([["hours", "copy"]]))).toBe(
      other,
    );
  });

  it("can go without a title and a post", () => {
    expect(withTextsOnly(spanish).translated).toEqual({
      Spanish: { texts: { hours: "Abierto a diario" } },
    });
    expect(withTextsOnly(clip())).toEqual(clip());
  });
});

describe("the languages of a project", () => {
  const cues = [
    { id: "1", start: 0, end: 1, text: "Hi", translated: { Hindi: "नमस्ते" } },
  ];

  it("are those of its captions and of its clips", () => {
    expect(languagesIn({ cues, clips: [spanish] })).toEqual([
      "German",
      "Hindi",
      "Spanish",
    ]);
    expect(languagesIn({ cues: [], clips: [clip()] })).toEqual([]);
    expect(languagesIn({ cues })).toEqual(["Hindi"]);
  });

  it("each count once", () => {
    const hindi = clip({ translated: { Hindi: { headline: "बेकरी" } } });
    expect(languagesIn({ cues, clips: [hindi, hindi] })).toEqual(["Hindi"]);
  });
});
