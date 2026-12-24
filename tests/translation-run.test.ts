import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import type { Passage } from "@/lib/translate-captions";
import {
  askModel,
  goingOn,
  newRun,
  sourceOf,
  usefulRun,
  type RunKeeper,
} from "@/lib/translation-run";
import type { Cue, TranslationRun } from "@/lib/types";

const cue = (id: string, text = `Line ${id}`, start = 0): Cue => ({
  ...{ id, text, start, end: start + 1 },
});
const many = (count: number, text?: string) =>
  Array.from({ length: count }, (_, at) => cue(`${at}`, text, at));
const together = (...captions: Cue[]): Passage => ({
  captions,
  text: captions.map(({ text }) => text).join(" "),
});
const run = (changes: Partial<TranslationRun> = {}): TranslationRun => ({
  ...{ id: "run", createdAt: 1, model: "test/model", language: "Spanish" },
  ...{ source: many(3), translated: [], status: "pending" },
  ...changes,
});

afterEach(() => vi.unstubAllGlobals());

describe("what a model gets to translate in one go", () => {
  const all = () => true;

  it("is what somebody wants, in the order in which it is said", () => {
    const [a, b, c] = [cue("a", "A", 4), cue("b", "B", 5), cue("c", "C", 0)];
    b.translated = { French: "Bé" };
    const passages = [together(a, b), together(c)];
    expect(sourceOf(passages, all).map(({ id }) => id)).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(sourceOf(passages, (item) => item !== a)).toEqual([
      c,
      { ...cue("b", "B", 5) },
    ]);
    // Nobody pays for keeping translations of a translation.
    expect(JSON.stringify(sourceOf(passages, all))).not.toContain("Bé");
    expect(sourceOf([], all)).toEqual([]);
  });

  it("begins with what is written on clips, whenever these begin", () => {
    const lines = [
      cue("clip:b:title", "Two", 9),
      cue("clip:a:title", "One", 3),
    ];
    const said = [cue("x", "Said", 0), cue("y", "Said, too", 5)];
    const passages = [...said, ...lines].map((line) => together(line));
    expect(sourceOf(passages, all).map(({ id }) => id)).toEqual([
      ...["clip:a:title", "clip:b:title", "x", "y"],
    ]);
  });

  it("has a limit, up to which what comes first is taken", () => {
    const most = PROJECT_LIMITS.translationCaptions;
    const cues = many(most + 5);
    const later = together(...cues.slice(0, 5));
    const first = together(...cues.slice(5));
    expect(sourceOf([first, later], all)).toEqual(cues.slice(5));
    // Those that are left out do not count.
    expect(
      sourceOf([first, later], ({ id }) => Number(id) % 2 === 0),
    ).toHaveLength(Math.ceil(cues.length / 2));

    const long = many(14, "x".repeat(4_000));
    expect(sourceOf([together(...long)], all)).toHaveLength(12);
    long[3].text += "x";
    // Longer ones have to be split first.
    const ids = sourceOf([together(...long)], all).map(({ id }) => Number(id));
    expect(ids).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    // The same caption is never asked for twice.
    expect(sourceOf([later, later], all)).toHaveLength(5);
  });
});

describe("saved translations", () => {
  const captions = many(3);
  const [zero, one, two] = captions;
  const text = (id: string) => ({ id, text: `Línea ${id}` });

  it("are used for captions that have none yet", () => {
    const complete = run({
      status: "complete",
      translated: [text("0"), text("1"), text("2")],
    });
    const found = usefulRun([complete], "Spanish", captions)!;
    expect(found.run).toBe(complete);
    expect([...found.texts]).toEqual([
      ["0", "Línea 0"],
      ["1", "Línea 1"],
      ["2", "Línea 2"],
    ]);
    expect(found.open).toEqual([]);
    expect(usefulRun([complete], "French", captions)).toBeUndefined();
    expect(usefulRun([complete], "Spanish", [])).toBeUndefined();
    expect(usefulRun([], "Spanish", captions)).toBeUndefined();
    // They say something else by now.
    const changed = captions.map((item) => ({ ...item, text: "New" }));
    expect(usefulRun([complete], "Spanish", changed)).toBeUndefined();
    expect(
      usefulRun([complete], "Spanish", [{ ...zero, text: "New" }, one])!.texts,
    ).toEqual(new Map([["1", "Línea 1"]]));
  });

  it("go on where they stopped, without what nobody needs anymore", () => {
    const stopped = run({ status: "error", translated: [text("0")] });
    const found = usefulRun([stopped], "Spanish", captions)!;
    expect(found.open).toEqual([one, two]);
    expect([...found.texts.keys()]).toEqual(["0"]);
    expect(goingOn(found)).toEqual(stopped);

    // One of them has changed, and another one has a translation by now.
    const left = usefulRun([stopped], "Spanish", [
      { ...one, text: "New" },
      { ...two, start: 9 },
    ])!;
    expect(left.texts.size).toBe(0);
    expect(left.open).toEqual([two]);
    expect(goingOn(left).source).toEqual([zero, two]);
    // There is nothing to be gained from it, but it is not lost.
    expect(usefulRun([stopped], "Spanish", [])).toBeUndefined();
    const lost = run({ status: "cancelled" });
    expect(usefulRun([lost], "Spanish", captions)!.open).toEqual(captions);
  });

  it("are tried from the latest one on", () => {
    const first = run({
      ...{ id: "first", status: "complete" },
      translated: [text("0"), text("1"), text("2")],
    });
    const last = run({
      ...{ id: "last", status: "complete", source: [zero] },
      translated: [{ id: "0", text: "Renglón 0" }],
    });
    const other = run({ ...first, id: "other", language: "French" });
    const runs = [first, last, other];
    expect(usefulRun(runs, "Spanish", captions)!.run).toBe(last);
    expect(usefulRun(runs, "Spanish", [one])!.run).toBe(first);
  });

  it("begin without an answer", () => {
    const about = {
      model: "m/x",
      language: "Hindi",
      source: captions,
    } as const;
    const begun = newRun({ ...about, source: captions });
    expect(begun).toMatchObject({
      ...about,
      translated: [],
      status: "pending",
    });
    expect(newRun({ ...about, source: captions }).id).not.toBe(begun.id);
  });
});

describe("asking a model", () => {
  let requests: { cues: Cue[]; language: string; key: string | null }[];
  let events: string[];
  let answer: (cues: Cue[], request: number, signal: AbortSignal) => unknown;
  const reply = (cues: readonly Cue[]) =>
    Response.json({
      cues: cues.map(({ id, text }) => ({ id, text: `${text} (es)` })),
      cost: 0.001,
    });
  beforeEach(() => {
    [requests, events] = [[], []];
    answer = reply;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, { body, signal, headers }: RequestInit) => {
        expect(url).toBe("/api/translate");
        const { cues, language } = JSON.parse(String(body));
        requests.push({
          ...{ cues, language },
          key: new Headers(headers).get("Authorization"),
        });
        events.push(`ask ${cues.length}`);
        return await answer(cues, requests.length, signal as AbortSignal);
      }),
    );
  });
  const keeper: RunKeeper = {
    save: async ({ status, translated }) => {
      events.push(`save ${status} ${translated.length}`);
    },
    reserve: (id, bytes) => {
      expect(id).toBe("run");
      expect(bytes).toBeGreaterThan(25_000);
      events.push("reserve");
    },
    release: (id) => {
      expect(id).toBe("run");
      events.push("release");
    },
  };
  const ask = (
    first: TranslationRun,
    {
      controller = new AbortController(),
      ...others
    }: Partial<Parameters<typeof askModel>[1]> & {
      controller?: AbortController;
    } = {},
  ) =>
    askModel(first, {
      ...{ key: "secret-key", signal: controller.signal, keeper },
      onProgress: () => {},
      ...others,
    });

  it("keeps every answer before it asks for the next one", async () => {
    const seen: number[] = [];
    const done = await ask(run({ source: many(70), error: "Before" }), {
      onProgress: ({ translated }) => seen.push(translated.length),
    });
    expect(requests.map(({ cues }) => cues.length)).toEqual([30, 30, 10]);
    expect(requests[2].cues[9]).toEqual({ id: "69", text: "Line 69" });
    expect(requests[0]).toMatchObject({
      ...{ language: "Spanish", key: "Bearer secret-key" },
    });
    expect(events).toEqual([
      "save pending 0",
      ...["reserve", "ask 30", "save pending 30", "release"],
      ...["reserve", "ask 30", "save pending 60", "release"],
      // The room for the last one is needed until everything is saved.
      ...["reserve", "ask 10", "save pending 70", "save complete 70"],
      "release",
    ]);
    expect(seen).toEqual([0, 30, 60, 70, 70]);
    expect(done).toMatchObject({ id: "run", status: "complete" });
    expect(done.error).toBeUndefined();
    expect(done.cost).toBeCloseTo(0.003, 9);
    expect(done.translated).toHaveLength(70);
    expect(done.translated[69]).toEqual({ id: "69", text: "Line 69 (es)" });
    expect(JSON.stringify(done)).not.toContain("secret-key");
  });

  it("goes on after something went wrong, and never asks for the same", async () => {
    answer = (cues, request) =>
      request === 2
        ? Response.json({ error: "Slow down." }, { status: 429 })
        : reply(cues);
    const stopped = await ask(run({ source: many(40) }));
    expect(stopped).toMatchObject({ status: "error", error: "Slow down." });
    expect(stopped.translated).toHaveLength(30);
    expect(stopped.cost).toBeCloseTo(0.001, 9);
    expect(events.slice(-3)).toEqual(["ask 10", "save error 30", "release"]);
    // A project has no room for a whole page of it.
    answer = () => Response.json({ error: "x".repeat(9_000) }, { status: 500 });
    expect((await ask(run())).error).toHaveLength(2_000);
    [requests, answer] = [requests.slice(0, 2), reply];
    const done = await ask(stopped);
    expect(requests.map(({ cues }) => cues.length)).toEqual([30, 10, 10]);
    expect(done).toMatchObject({ status: "complete", error: undefined });
    expect(done.translated.map(({ id }) => id)).toEqual(
      many(40).map(({ id }) => id),
    );
    expect(done.cost).toBeCloseTo(0.002, 9);
  });

  it("does not take answers that are not whole", async () => {
    answer = (cues) => reply(cues.slice(1));
    const done = await ask(run());
    expect(done).toMatchObject({ status: "error", translated: [] });
    expect(done.error).toMatch(/each caption exactly once/);
    // A strange price is none.
    answer = (cues) =>
      Response.json({ cues, cost: requests.length === 2 ? -1 : "1" });
    expect((await ask(run())).cost).toBeUndefined();
    expect((await ask(run({ cost: 0.5 }))).cost).toBe(0.5);
  });

  it("stops at once, and frees the room that nobody needs anymore", async () => {
    const controller = new AbortController();
    const waiting = Promise.withResolvers<void>();
    answer = (cues, request, signal) => {
      if (request === 1) return reply(cues);
      waiting.resolve();
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      );
    };
    const asked = ask(run({ source: many(40) }), { controller });
    await waiting.promise;
    expect(events.at(-1)).toBe("ask 10");
    controller.abort();
    expect(events.at(-1)).toBe("release");
    const done = await asked;
    expect(done).toMatchObject({ status: "cancelled", error: undefined });
    expect(done.translated).toHaveLength(30);
    expect(events.slice(-2)).toEqual(["release", "save cancelled 30"]);
    expect(events.filter((event) => event === "release")).toHaveLength(2);
    // Whoever stops it before it begins pays nothing.
    const other = await ask(run(), { controller });
    expect(other.status).toBe("cancelled");
    expect(requests).toHaveLength(2);
  });

  it("is not done if somebody stops it at the very end", async () => {
    const controller = new AbortController();
    const done = await ask(run(), {
      controller,
      onProgress: ({ translated }) => {
        if (translated.length) controller.abort();
      },
    });
    // Everything is there, but nobody waits for it to be used.
    expect(done).toMatchObject({ status: "cancelled", error: undefined });
    expect(done.translated).toHaveLength(3);
  });

  it("does not ask for what there is no room for", async () => {
    const full = {
      ...keeper,
      reserve: () => {
        throw new Error("This project is full.");
      },
    };
    const done = await ask(run(), { keeper: full });
    expect(done).toMatchObject({
      ...{ status: "error", error: "This project is full." },
    });
    expect(requests).toEqual([]);
    expect(events).toEqual(["save pending 0", "save error 0"]);
  });

  it("says that an answer could not be saved, without losing it", async () => {
    let last: TranslationRun | undefined;
    const broken = {
      ...keeper,
      save: async ({ translated }: TranslationRun) => {
        if (translated.length) throw new Error("The disk is full.");
      },
    };
    await expect(
      ask(run(), { keeper: broken, onProgress: (now) => (last = now) }),
    ).rejects.toThrow("The disk is full.");
    expect(last!.translated).toHaveLength(3);
    expect(last!.status).toBe("error");
    expect(events.at(-1)).toBe("release");
  });
});
