import { afterEach, describe, expect, it, vi } from "vitest";
import {
  askTranslator,
  hasTranslator,
  isRespelling,
  respell,
  translateHere,
} from "../src/lib/device-translator";

type Options = {
  sourceLanguage: string;
  targetLanguage: string;
  signal?: AbortSignal;
  monitor?: (monitor: EventTarget) => void;
};
/** A translator that says every text in capitals. */
function browser({
  availability = "available",
  translate = async (text: string) => text.toUpperCase(),
}: {
  availability?: unknown;
  translate?: (text: string, options?: Options) => Promise<string>;
} = {}) {
  const destroy = vi.fn();
  const own = {
    availability: vi.fn(async (pair: object) => {
      void pair;
      if (availability instanceof Error) throw availability;
      return availability;
    }),
    create: vi.fn(async (options: Options) => {
      void options;
      return { translate: vi.fn(translate), destroy };
    }),
    destroy,
  };
  vi.stubGlobal("Translator", own);
  return own;
}
function run(
  texts: string[],
  changes: Partial<Parameters<typeof translateHere>[1]> = {},
) {
  const said: string[] = [];
  const loaded: number[] = [];
  const controller = new AbortController();
  return {
    ...{ said, loaded, controller },
    done: translateHere(texts, {
      ...{ from: "English", into: "Spanish", signal: controller.signal },
      onLoading: (share) => loaded.push(share),
      onText: (text, index) => (said[index] = text),
      ...changes,
    }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("asking a browser for its translator", () => {
  it("says what it takes", async () => {
    const own = browser();
    expect(hasTranslator()).toBe(true);
    expect(await askTranslator("English", "Spanish")).toBe("ready");
    expect(own.availability).toHaveBeenLastCalledWith({
      ...{ sourceLanguage: "en", targetLanguage: "es" },
    });
    for (const [answer, readiness] of [
      ["downloadable", "download"],
      ["downloading", "download"],
      ["unavailable", "impossible"],
      [new TypeError("What?"), "impossible"],
    ] as const) {
      browser({ availability: answer });
      expect(await askTranslator("English", "Spanish")).toBe(readiness);
    }
  });

  it("knows Hinglish as Hindi, but only to write it", async () => {
    const own = browser();
    await askTranslator("English", "Hinglish");
    expect(own.availability).toHaveBeenLastCalledWith({
      ...{ sourceLanguage: "en", targetLanguage: "hi" },
    });
    await askTranslator("Hinglish", "English");
    expect(own.availability).toHaveBeenLastCalledWith({
      ...{ sourceLanguage: "hi-Latn", targetLanguage: "en" },
    });
  });

  it("needs none to write Hindi with Latin letters", async () => {
    expect(hasTranslator()).toBe(false);
    expect(isRespelling("Hindi", "Hinglish")).toBe(true);
    expect(await askTranslator("Hindi", "Hinglish")).toBe("ready");
    // Everything else is more than other letters.
    expect(isRespelling("Hinglish", "Hindi")).toBe(false);
    expect(isRespelling("English", "Hinglish")).toBe(false);
    expect(isRespelling("Hindi", "English")).toBe(false);
    const captions = ["यह मेरी गलती है।", "मेरी", "New York में"].map(
      (text, at) => ({ id: `c${at}`, start: at, end: at + 1, text }),
    );
    expect([...(await respell(captions))]).toEqual([
      ["c0", "Yeh meri galti hai."],
      ["c1", "Meri"],
      ["c2", "New York mein"],
    ]);
  });

  it("can do that with titles and hashtags, too", async () => {
    const line = (id: string, text: string) => ({ id, start: 0, end: 1, text });
    const lines = [
      line("clip:a:title", "मेरी गलती"),
      line("clip:a:post:tags", "#मेरी #delhi"),
      line("cue", "यह मेरी गलती है।"),
    ];
    expect([...(await respell(lines))]).toEqual([
      ["clip:a:title", "Meri galti"],
      ["clip:a:post:tags", "#meri #delhi"],
      ["cue", "Yeh meri galti hai."],
    ]);
  });

  it("does not wait for one that never answers", async () => {
    vi.useFakeTimers();
    const own = browser();
    own.availability.mockReturnValue(new Promise(() => {}));
    const asked = askTranslator("English", "Spanish");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await asked).toBe("impossible");
    // …nor for anything after an answer.
    browser();
    expect(await askTranslator("English", "Spanish")).toBe("ready");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("copes with browsers that have none", async () => {
    expect(hasTranslator()).toBe(false);
    expect(await askTranslator("English", "Spanish")).toBe("impossible");
    await expect(run(["Hello"]).done).rejects.toThrow(
      "This browser has no translator of its own.",
    );
    // An older version of it had other functions.
    vi.stubGlobal("Translator", { create: vi.fn() });
    expect(hasTranslator()).toBe(false);
  });
});

describe("translating on the device", () => {
  it("goes from one text to the next, and leaves nothing behind", async () => {
    const own = browser();
    const { said, done } = run(["Hello.", "Bye."]);
    await done;
    expect(said).toEqual(["HELLO.", "BYE."]);
    expect(own.create).toHaveBeenCalledTimes(1);
    expect(own.create.mock.lastCall![0]).toMatchObject({
      ...{ sourceLanguage: "en", targetLanguage: "es" },
    });
    expect(own.destroy).toHaveBeenCalledTimes(1);
  });

  it("says how much of a language has come", async () => {
    const own = browser();
    const monitor = new EventTarget();
    own.create.mockImplementation(async (options) => {
      options.monitor!(monitor);
      for (const loaded of [0, 0.4, 1.2])
        monitor.dispatchEvent(
          Object.assign(new Event("downloadprogress"), { loaded }),
        );
      monitor.dispatchEvent(new Event("downloadprogress"));
      return { translate: vi.fn(async () => "Hola"), destroy: vi.fn() };
    });
    const { loaded, done } = run(["Hello."]);
    await done;
    expect(loaded).toEqual([0, 0.4, 1]);
  });

  it("writes Hinglish with its own letters", async () => {
    browser({ translate: async () => "यह मेरी गलती है" });
    const { said, done } = run(
      ["This is my mistake.", "“and it is mine”", "私のせいです"],
      { into: "Hinglish" },
    );
    await done;
    // Hindi has no capitals that could tell where a sentence begins.
    expect(said).toEqual([
      "Yeh meri galti hai",
      "yeh meri galti hai",
      "Yeh meri galti hai",
    ]);
  });

  it("keeps what is done when somebody stops it", async () => {
    const own = browser({
      translate: async (text) => {
        if (text === "Two.") controller.abort();
        return text.toUpperCase();
      },
    });
    const { said, controller, done } = run(["One.", "Two.", "Three."]);
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(said).toEqual(["ONE."]);
    expect(own.destroy).toHaveBeenCalledTimes(1);
  });

  it("asks for nothing more once it is stopped", async () => {
    const translate = vi.fn(async (text: string) => text);
    const own = browser({ translate });
    const stop = new AbortController();
    const { done } = run(["One.", "Two."], {
      signal: stop.signal,
      onText: () => stop.abort(),
    });
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(translate).toHaveBeenCalledTimes(1);
    const other = run(["One."], { signal: stop.signal });
    await expect(other.done).rejects.toMatchObject({ name: "AbortError" });
    expect(own.create).toHaveBeenCalledTimes(1);
  });

  it("can be stopped while a language is loading", async () => {
    const own = browser();
    own.create.mockImplementation(async (options) => {
      const monitor = new EventTarget();
      options.monitor!(monitor);
      const load = (loaded: number) =>
        monitor.dispatchEvent(
          Object.assign(new Event("downloadprogress"), { loaded }),
        );
      await Promise.resolve();
      load(0.2);
      controller.abort();
      load(0.3);
      throw new DOMException("Stopped", "AbortError");
    });
    const { controller, said, loaded, done } = run(["One."]);
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(said).toEqual([]);
    expect(loaded).toEqual([0.2]);
  });

  it("says what went wrong in words that help", async () => {
    const own = browser();
    own.create.mockRejectedValueOnce(
      new DOMException("No gesture", "NotAllowedError"),
    );
    await expect(run(["One."]).done).rejects.toThrow("Press the button once");
    own.create.mockRejectedValueOnce(new DOMException("x", "NetworkError"));
    await expect(run(["One."]).done).rejects.toThrow("Check your connection");
    const other = browser({
      translate: async (text) => {
        if (text === "Two.") throw new DOMException("Too long");
        return text;
      },
    });
    const { said, done } = run(["One.", "Two."]);
    await expect(done).rejects.toThrow("Your browser’s translator stopped.");
    expect(said).toEqual(["One."]);
    expect(other.destroy).toHaveBeenCalledTimes(1);
  });
});
