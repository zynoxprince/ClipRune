import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressOf, downloadPolicy, getModelFiles } from "@/lib/model-files";
import { getSpeechModel, type SpeechModel } from "@/lib/speech-models";
import { MemoryCaches } from "./helpers/memory-caches";

const encoder = Uint8Array.from({ length: 1000 }, (_, i) => i % 256);
const words = new TextEncoder().encode("<unk> 0\n▁क 1\n<blk> 2\n");
const model: SpeechModel = {
  ...getSpeechModel("indic"),
  files: { "onnx/model.onnx": encoder.length, "tokens.txt": words.length },
  modelDownloadBytes: encoder.length + words.length,
};
const files: Record<string, Uint8Array<ArrayBuffer>> = {
  [addressOf(model, "onnx/model.onnx")]: encoder,
  [addressOf(model, "tokens.txt")]: words,
};

type Answer = (url: string, from: number) => Response;
/** Gives a file in some pieces, and can stop before the end of it. */
const send = (content: Uint8Array, status = 200, until = Infinity) => {
  let at = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (at >= until) return controller.error(new TypeError("network"));
        if (at >= content.length) return controller.close();
        controller.enqueue(content.slice(at, (at += 300)));
      },
    }),
    { status },
  );
};
let asked: [url: string, range: string | undefined][];
function serve(answer: Answer) {
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, { headers = {} }: RequestInit) => {
      const { Range } = headers as Record<string, string | undefined>;
      asked.push([url.split("/").at(-1)!, Range]);
      return answer(url, Number(Range?.match(/\d+/)?.[0] ?? 0));
    }),
  );
}
const whole: Answer = (url, from) =>
  send(files[url].slice(from), from ? 206 : 200);

let caches: MemoryCaches;
let space: { quota?: number; usage?: number };
beforeEach(() => {
  caches = new MemoryCaches();
  space = {};
  downloadPolicy.secondMs = 0.05;
  vi.stubGlobal("caches", caches);
  vi.stubGlobal("navigator", {
    onLine: true,
    storage: { estimate: async () => space },
  });
  serve(whole);
});
afterEach(() => vi.unstubAllGlobals());

const bring = async (onProgress = vi.fn()) => {
  const { bytes, text } = await getModelFiles(model, onProgress);
  return {
    model: await bytes("onnx/model.onnx"),
    words: await text("tokens.txt"),
  };
};
const everything = { model: encoder, words: "<unk> 0\n▁क 1\n<blk> 2\n" };

describe("the files of a speech model", () => {
  it("come once, and stay on this device", async () => {
    const onProgress = vi.fn();
    expect(await bring(onProgress)).toEqual(everything);
    expect(asked.map(([file]) => file)).toEqual(["model.onnx", "tokens.txt"]);
    expect(onProgress.mock.calls.flat()).toEqual([
      ...[300, 600, 900, 1000],
      1000 + words.length,
    ]);
    onProgress.mockClear();
    expect(await bring(onProgress)).toEqual(everything);
    expect(asked).toHaveLength(2);
    expect(onProgress).not.toHaveBeenCalled();
  });
  it("only come as far as they are missing", async () => {
    const store = await caches.open("transformers-cache");
    await store.put(addressOf(model, "onnx/model.onnx"), new Response(encoder));
    const onProgress = vi.fn();
    expect(await bring(onProgress)).toEqual(everything);
    expect(asked).toEqual([["tokens.txt", undefined]]);
    expect(onProgress).toHaveBeenLastCalledWith(model.modelDownloadBytes);
  });
  it("go on where they were when a connection breaks", async () => {
    let breaks = 2;
    serve((url, from) =>
      send(files[url].slice(from), from ? 206 : 200, breaks-- > 0 ? 300 : 9e9),
    );
    expect(await bring()).toEqual(everything);
    expect(asked).toEqual([
      ["model.onnx", undefined],
      ["model.onnx", "bytes=300-"],
      ["model.onnx", "bytes=600-"],
      ["tokens.txt", undefined],
    ]);
  });
  it("skip what comes twice from a server that starts again", async () => {
    let breaks = 1;
    serve((url) => send(files[url], 200, breaks-- > 0 ? 600 : 9e9));
    expect(await bring()).toEqual(everything);
    expect(asked).toHaveLength(3);
  });
  it("are given up on when nothing comes any more", async () => {
    serve((url, from) =>
      send(files[url].slice(from), from ? 206 : 200, from ? 0 : 300),
    );
    await expect(bring()).rejects.toThrow("Check your connection");
    // Once with something in it, and then for five minutes.
    expect(asked).toHaveLength(1 + 14);
    expect(await (await caches.open("transformers-cache")).keys()).toEqual([]);
  });
  it("are given up on sooner when nothing has ever come", async () => {
    serve(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(bring()).rejects.toThrow("Check your connection");
    expect(asked).toHaveLength(6);
    // The second file is no reason to believe that.
    serve((url, from) => {
      if (url.endsWith("tokens.txt")) throw new TypeError("Failed to fetch");
      return whole(url, from);
    });
    await expect(bring()).rejects.toThrow("Check your connection");
    expect(asked).toHaveLength(1 + 15);
  });
  it("say why they did not come, whatever a browser calls it", async () => {
    const store = await caches.open("transformers-cache");
    const put = store.put.bind(store);
    vi.spyOn(store, "put").mockImplementation((url, response) =>
      put(url, response).catch(() => {
        throw new TypeError("Cache.put() encountered a network error");
      }),
    );
    serve(() => new Response("", { status: 429 }));
    await expect(bring()).rejects.toThrow("is busy (429). Try again in a few");
    space = { quota: 5000, usage: 4500 };
    await expect(bring()).rejects.toThrow("is busy (429)");
    expect(asked).toHaveLength(2 * 6);
  });
  it("tell when they have to wait for a connection", async () => {
    let answers = 0;
    serve((url, from) => {
      if (++answers === 1) return send(encoder, 200, 300);
      return answers < 4 ? send(encoder, 206, 0) : whole(url, from);
    });
    const onProgress = vi.fn();
    expect(await bring(onProgress)).toEqual(everything);
    expect(onProgress.mock.calls).toEqual([
      [300],
      // The first time is nothing to speak of.
      [300, true],
      [300, true],
      ...[600, 900, 1000, 1000 + words.length].map((bytes) => [bytes]),
    ]);
  });
  it("are not asked for again when a server refuses them", async () => {
    serve(() => new Response("Not found", { status: 404 }));
    await expect(bring()).rejects.toThrow("could not load (404)");
    expect(asked).toHaveLength(1);
    let busy = 2;
    serve((url, from) =>
      busy-- > 0 ? new Response("", { status: 503 }) : whole(url, from),
    );
    expect(await bring()).toEqual(everything);
  });
  it("are not waited for without a connection", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    serve(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(bring()).rejects.toThrow("Connect to the internet once");
    expect(asked).toHaveLength(1);
  });
  it("must be as long as they should be", async () => {
    serve((url) => send(new Uint8Array([...files[url], 1, 2, 3])));
    await expect(bring()).rejects.toThrow("as a whole");
  });

  it("can be used where there is no space for them", async () => {
    space = { quota: 5000, usage: 4500 };
    expect(await bring()).toEqual(everything);
    expect(await bring()).toEqual(everything);
    expect(asked).toHaveLength(4);
  });
  it("can be used where the space was less than it seemed", async () => {
    const store = await caches.open("transformers-cache");
    vi.spyOn(store, "put").mockRejectedValue(
      new DOMException("Full", "QuotaExceededError"),
    );
    expect(await bring()).toEqual(everything);
  });
  it("can be used where nothing may be kept", async () => {
    vi.spyOn(caches, "open").mockRejectedValue(new Error("SecurityError"));
    expect(await bring()).toEqual(everything);
  });
});
