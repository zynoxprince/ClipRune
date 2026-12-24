import { describe, expect, it, vi } from "vitest";
import {
  aiEmphasis,
  applyEmphasis,
  heuristicEmphasis,
  isKeyword,
  keywordsOf,
  normalizeToken,
  parseEmphasisResponse,
} from "@/lib/emphasis";
import { activeWordIndex, wordTimes } from "@/lib/word-times";
import type { Cue } from "@/lib/types";

const cue = (id: string, text: string, start = 0, end = 3): Cue => ({
  id,
  start,
  end,
  text,
});

describe("heuristic emphasis", () => {
  it("picks numbers and power words, never filler words", () => {
    const picked = heuristicEmphasis([
      cue("a", "One student doubled her scores in 3 weeks."),
      cue("b", "This is the biggest mistake people make."),
      cue("c", "and then we did it"),
    ]);
    expect(picked.get("a")?.keywords).toContain("3");
    expect(picked.get("b")?.keywords).toEqual(
      expect.arrayContaining(["biggest"]),
    );
    expect(picked.get("c")).toBeUndefined();
    for (const value of picked.values())
      for (const word of value.keywords)
        expect(["and", "then", "the", "is", "this"]).not.toContain(word);
    // Longer words say more, but these do not.
    const own = (text: string) =>
      heuristicEmphasis([cue("own", text)]).get("own")?.keywords;
    expect(own("Because we couldn’t")).toBeUndefined();
    expect(own("Because of the weather")).toEqual(["weather"]);
  });

  it("adds matching emoji but spaces them out", () => {
    const picked = heuristicEmphasis([
      cue("1", "Money changes everything."),
      cue("2", "Money matters here too."),
      cue("3", "The secret to money is time."),
      cue("4", "Time is the biggest secret."),
    ]);
    expect(picked.get("1")?.emoji).toBe("💰");
    expect(picked.get("2")?.emoji).toBeUndefined();
    expect(picked.get("3")?.emoji).toBeUndefined();
    expect(picked.get("4")?.emoji).toBeDefined();
  });

  it("finds the words that carry a caption that nobody picked any for", () => {
    const cues = [
      cue("1", "Perdimos 300 clientes en una semana."),
      cue("2", "Y eso fue todo lo que pasó."),
    ];
    expect(keywordsOf(cues[0], cues)).toEqual(["300"]);
    expect(keywordsOf(cues[1], cues)).toEqual([]);
    // It only looks once at each of them.
    expect(keywordsOf(cues[0], [])).toBe(keywordsOf(cues[0], cues));
    // These are the ones that it would pick for the original as well.
    const said = [cue("1", "This was the biggest mistake of my life.")];
    expect(keywordsOf(said[0], said)).toEqual(
      heuristicEmphasis(said).get("1")?.keywords,
    );
  });

  it("matches highlights by word text so edited captions stay safe", () => {
    const edited = { keywords: ["mistake"] };
    expect(isKeyword(edited, "Mistake,")).toBe(true);
    expect(isKeyword(edited, "mistakes")).toBe(false);
    expect(isKeyword({}, "mistake")).toBe(false);
    expect(normalizeToken("“Don’t,”")).toBe("don’t");
    expect(normalizeToken("$100.")).toBe("$100");
  });

  it("knows where a word ends in letters with vowels above or below", () => {
    // These are different words, though their first letter is the same.
    const small = ["का", "की", "को", "के"];
    expect(small.map((word) => normalizeToken(`“${word}”।`))).toEqual(small);
    expect(normalizeToken("(सब्ज़ी)...")).toBe("सब्ज़ी");
    expect(normalizeToken("كِتَابٌ،")).toBe("كِتَابٌ");
    // The sign that makes an emoji colorful is a mark as well.
    expect(normalizeToken("Love❤\ufe0f")).toBe("love");
    expect(normalizeToken("❤\ufe0f")).toBe("");
    const cue = { keywords: ["गलती"] };
    expect(isKeyword(cue, "गलती,")).toBe(true);
    expect(isKeyword(cue, "गलत")).toBe(false);
    expect(isKeyword({ keywords: ["को"] }, "की")).toBe(false);
    // The way it was stored before.
    expect(isKeyword({ keywords: ["गलत"] }, "गलती")).toBe(true);
  });

  it("takes no word for shouting where there are no capitals", () => {
    const own = (text: string) =>
      heuristicEmphasis([cue("own", text)]).get("own")?.keywords;
    expect(own("NASA को ये बात पता है")).toEqual(["nasa"]);
    expect(own("ये बात सब को पता है")).toBeUndefined();
    expect(own("هذا كل ما في الأمر")).toBeUndefined();
  });
});

describe("AI emphasis", () => {
  const batch = [
    cue("x", "Never skip the free trial."),
    cue("y", "Hello there."),
  ];

  it("keeps only real words and one valid emoji", () => {
    const parsed = parseEmphasisResponse(
      {
        items: [
          { i: 0, keywords: ["Never", "invented", "free"], emoji: "🎁" },
          { i: 1, keywords: [], emoji: "not an emoji" },
          { i: 9, keywords: ["x"] },
        ],
      },
      batch,
    );
    expect(parsed.get("x")).toEqual({
      keywords: ["never", "free"],
      emoji: "🎁",
    });
    expect(parsed.has("y")).toBe(false);
    expect(parseEmphasisResponse({ nope: 1 }, batch).size).toBe(0);
  });

  it("calls OpenRouter with the key and tolerates fenced JSON", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        choices: [
          {
            message: {
              content:
                'Sure!\n```json\n{"items":[{"i":0,"keywords":["free"],"emoji":null}]}\n```',
            },
          },
        ],
      }),
    );
    const picked = await aiEmphasis({
      cues: batch,
      key: "sk-test",
      model: "google/gemini-3.8-flash",
      signal: new AbortController().signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(picked.get("x")).toEqual({ keywords: ["free"] });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test",
    );
    expect(JSON.parse(init.body as string).model).toBe(
      "google/gemini-3.8-flash",
    );
  });

  it("explains key and credit failures", async () => {
    const run = (status: number) =>
      aiEmphasis({
        cues: batch,
        key: "k",
        model: "m",
        signal: new AbortController().signal,
        fetchImpl: (async () => new Response("{}", { status })) as typeof fetch,
      });
    await expect(run(401)).rejects.toThrow(/rejected your API key/);
    await expect(run(402)).rejects.toThrow(/out of credits/);
    await expect(run(500)).rejects.toThrow(/failed \(500\)/);
  });

  it("applies picks inside the scope and clears stale ones", () => {
    const cues = [
      { ...cue("a", "old"), keywords: ["old"], emoji: "🔥" },
      cue("b", "new"),
      { ...cue("c", "outside"), keywords: ["outside"] },
    ];
    const out = applyEmphasis(
      cues,
      new Map([["b", { keywords: ["new"], emoji: "✨" }]]),
      (c) => c.id !== "c",
    );
    expect(out[0]).toEqual(cue("a", "old"));
    expect(out[1]).toMatchObject({ keywords: ["new"], emoji: "✨" });
    expect(out[2].keywords).toEqual(["outside"]);
  });
});

describe("word timing", () => {
  const words = [
    { text: "Hello", start: 1, end: 1.4 },
    { text: "brave", start: 1.5, end: 1.9 },
    { text: "world.", start: 2.2, end: 2.7 },
    { text: "Next", start: 4, end: 4.3 },
  ];
  it("uses exact times when the caption still matches the speech", () => {
    const written = ["Hello", "brave", "world."];
    const timings = wordTimes({ words }, { start: 1, end: 2.8 }, written);
    expect(timings).toEqual([
      [1, 1.4],
      [1.5, 1.9],
      [2.2, 2.7],
    ]);
    expect(activeWordIndex(1.6, { start: 1, end: 2.8 }, 3, timings)).toBe(1);
    expect(activeWordIndex(2.0, { start: 1, end: 2.8 }, 3, timings)).toBe(1);
    expect(activeWordIndex(2.25, { start: 1, end: 2.8 }, 3, timings)).toBe(2);
  });
  it("falls back to an even split where nobody knows the words", () => {
    const caption = { start: 1, end: 2.8 };
    expect(wordTimes({ words }, caption, ["Ciao", "mondo"])).toBeNull();
    expect(wordTimes({}, caption, ["Hello", "brave", "world."])).toBeNull();
    expect(activeWordIndex(2.4, { start: 0, end: 3 }, 3, null)).toBe(2);
    expect(activeWordIndex(0.1, { start: 0, end: 3 }, 3, null)).toBe(0);
  });
});
