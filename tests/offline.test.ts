import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerFile, answerPage, isStudio } from "@/lib/offline-answers";
import {
  keepTools,
  offlineTools,
  refreshCopy,
  removeTools,
} from "@/lib/offline-copy";
import { FRESH, type OfflineFiles } from "@/lib/offline-store";
import { MemoryCaches } from "./helpers/memory-caches";

const ORIGIN = "https://studio.test";
const CORE = "/ffmpeg/1/core.wasm";
const FACES = "/face-framing/1/faces.task";
const SPEECH = "/speech-engine/1/engine.wasm";

/** A build of the studio: its version, its page, and the scripts it loads. */
function build(version: string, scripts: Record<string, string>) {
  const urls = Object.keys(scripts).map((name) => `/_next/static/${name}.js`);
  const page = `<meta name="application-name" content="ClipRune"/>${version}${urls.map((url) => `<script src="${url}"></script>`)}`;
  const icon = "an icon";
  const files: Record<string, string> = {
    "/": page,
    "/icon.svg": icon,
    [CORE]: "converter",
    [FACES]: "faces",
    [SPEECH]: "speech",
  };
  for (const [name, content] of Object.entries(scripts))
    files[`/_next/static/${name}.js`] = content;
  const listed = (url: string) => ({
    url,
    bytes: files[url].length,
    hash: `h-${files[url]}`.replace(/\W/g, "-"),
  });
  const list: OfflineFiles = {
    version,
    app: [...urls, "/icon.svg"].map(listed),
    tools: {
      mp4: [listed(CORE)],
      faces: [listed(FACES)],
      speech: [listed(SPEECH)],
    },
  };
  files["/offline-files.json"] = JSON.stringify(list);
  return files;
}
const FIRST = build("first", { start: "start 1", export: "export 1" });
const SECOND = build("second", { start: "start 1", batch: "batch 2" });
const THIRD = build("third", { start: "start 3" });

let caches: MemoryCaches;
/** What the server has now, or how it answers. */
let server: Record<string, string | (() => Promise<Response>)>;
let asked: string[];
const offline = async () => {
  throw new TypeError("Failed to fetch");
};
const go = (change: typeof offline) => {
  for (const url of Object.keys(server)) server[url] = change;
};

beforeEach(() => {
  caches = new MemoryCaches();
  server = { ...FIRST };
  asked = [];
  vi.stubGlobal("caches", caches);
  vi.stubGlobal(
    "fetch",
    async (input: string | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input, ORIGIN);
      init?.signal?.throwIfAborted();
      asked.push(url.pathname);
      const content = server[url.pathname];
      if (typeof content === "function") return content();
      if (content === undefined)
        return new Response("Not here", { status: 404 });
      return new Response(content, {
        headers: { "Cross-Origin-Embedder-Policy": "require-corp" },
      });
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const openPage = () => answerPage(new Request(`${ORIGIN}/`));
/** Loads a file like the page does, until it has also been kept. */
async function load(url: string) {
  const work: Promise<unknown>[] = [];
  const response = await answerFile(new Request(ORIGIN + url), (keeping) =>
    work.push(keeping),
  );
  const text = await response.text();
  await Promise.all(work);
  return text;
}

describe("a studio that is kept on the device", () => {
  it("opens without a connection, with every file it needs", async () => {
    await refreshCopy();
    go(offline);
    asked = [];
    const page = await openPage();
    expect(await page.text()).toBe(FIRST["/"]);
    // Speech recognition would lose its extra processor cores without these.
    expect(page.headers.get("cross-origin-embedder-policy")).toBe(
      "require-corp",
    );
    expect(await load("/_next/static/start.js")).toBe("start 1");
    expect(await load("/_next/static/export.js")).toBe("export 1");
    expect(await load("/icon.svg")).toBe("an icon");
    expect(asked).toEqual(["/"]);
  });

  it("answers workers without an address of its own", async () => {
    await refreshCopy();
    const answer = await answerFile(
      new Request(`${ORIGIN}/_next/static/start.js`),
      () => {},
    );
    // Otherwise they would start without what follows the `#` in theirs.
    expect(answer.url).toBe("");
  });

  it("is only used when the server has no answer", async () => {
    await refreshCopy();
    server = { ...SECOND };
    expect(await (await openPage()).text()).toBe(SECOND["/"]);
    server["/"] = async () => new Response("Log in", { status: 401 });
    expect((await openPage()).status).toBe(401);
    server["/"] = async () => new Response("Broken", { status: 503 });
    expect(await (await openPage()).text()).toBe(FIRST["/"]);
  });

  it("does not wait forever for a slow connection", async () => {
    await refreshCopy();
    vi.useFakeTimers();
    server["/"] = () => new Promise(() => {});
    const opened = vi.fn();
    void openPage().then(opened);
    await vi.advanceTimersByTimeAsync(3_900);
    expect(opened).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(await opened.mock.calls[0][0].text()).toBe(FIRST["/"]);
  });

  it("lets the browser say what is wrong when nothing is kept", async () => {
    go(offline);
    await expect(openPage()).rejects.toThrow("Failed to fetch");
    await expect(load("/_next/static/start.js")).rejects.toThrow(
      "Failed to fetch",
    );
  });
});

describe("a new version of the studio", () => {
  it("only brings what has changed", async () => {
    await refreshCopy();
    server = { ...SECOND };
    asked = [];
    await refreshCopy();
    expect(asked).toEqual([
      "/offline-files.json",
      "/",
      "/_next/static/batch.js",
    ]);
    asked = [];
    await refreshCopy();
    expect(asked).toEqual(["/offline-files.json"]);
  });

  it("is not used before all of it is here", async () => {
    await refreshCopy();
    server = { ...SECOND, "/_next/static/batch.js": offline };
    await expect(refreshCopy()).rejects.toThrow("Failed to fetch");
    server["/"] = offline;
    expect(await (await openPage()).text()).toBe(FIRST["/"]);
    expect(await load("/_next/static/export.js")).toBe("export 1");
    server = { ...SECOND };
    asked = [];
    await refreshCopy();
    // The page was there already.
    expect(asked).toEqual(["/offline-files.json", "/_next/static/batch.js"]);
    go(offline);
    expect(await (await openPage()).text()).toBe(SECOND["/"]);
  });

  it("leaves tabs that are still open the files of the last one", async () => {
    await refreshCopy();
    server = { ...SECOND };
    await refreshCopy();
    await refreshCopy();
    // Exporting is loaded with its first use, which can be days later.
    expect(await load("/_next/static/export.js")).toBe("export 1");
    server = { ...THIRD };
    await refreshCopy();
    expect(await load("/_next/static/export.js")).toBe("Not here");
    expect(await load("/_next/static/batch.js")).toBe("batch 2");
  });

  it("is not kept while servers have parts of both", async () => {
    await refreshCopy();
    server = { ...SECOND, "/": THIRD["/"] + "/_next/static/other.js" };
    await expect(refreshCopy()).rejects.toThrow("being updated");
    go(offline);
    expect(await (await openPage()).text()).toBe(FIRST["/"]);
  });

  it("is never a page that leads somewhere else", async () => {
    server["/"] = async () =>
      Object.defineProperty(new Response("Log in"), "redirected", {
        value: true,
      });
    await expect(refreshCopy()).rejects.toThrow("did not send /");
    expect(await offlineTools()).toBeUndefined();
  });

  it("needs a build that lists its files", async () => {
    delete server["/offline-files.json"];
    await expect(refreshCopy()).rejects.toThrow("lists no files");
  });
});

describe("tools for working offline", () => {
  const MISSING = {
    mp4: { kept: 0, missing: 9 },
    faces: { kept: 0, missing: 5 },
    speech: { kept: 0, missing: 6 },
  };

  it("stay from their first use on", async () => {
    await refreshCopy();
    expect(await offlineTools()).toEqual(MISSING);
    expect(await load(CORE)).toBe("converter");
    expect(await offlineTools()).toEqual({
      ...MISSING,
      mp4: { kept: 9, missing: 0 },
    });
    go(offline);
    expect(await load(CORE)).toBe("converter");
    await expect(load(FACES)).rejects.toThrow("Failed to fetch");
  });

  it("work even if there is no room to keep them", async () => {
    await refreshCopy();
    const store = await caches.open("cliprune-offline");
    vi.spyOn(store, "put").mockRejectedValue(
      new DOMException("Full", "QuotaExceededError"),
    );
    expect(await load(CORE)).toBe("converter");
    expect(await offlineTools()).toEqual(MISSING);
  });

  it("do not keep errors", async () => {
    await refreshCopy();
    delete server[CORE];
    expect(await load(CORE)).toBe("Not here");
    expect(await offlineTools()).toEqual(MISSING);
  });

  it("come ahead of time, one after another", async () => {
    await refreshCopy();
    await load(FACES);
    const progress: number[] = [];
    asked = [];
    await keepTools(["mp4", "faces", "speech"], {
      signal: new AbortController().signal,
      onProgress: (bytes) => progress.push(bytes),
    });
    expect(asked).toEqual([CORE, SPEECH]);
    expect(progress).toEqual([9, 15]);
    go(offline);
    expect(await load(SPEECH)).toBe("speech");
    await removeTools();
    expect(await offlineTools()).toEqual(MISSING);
    expect(await load("/_next/static/start.js")).toBe("start 1");
  });

  it("stop coming when that is cancelled, but stay as far as they are", async () => {
    await refreshCopy();
    const abort = new AbortController();
    await expect(
      keepTools(["mp4", "speech"], {
        signal: abort.signal,
        onProgress: () => abort.abort(new Error("Cancelled")),
      }),
    ).rejects.toThrow("Cancelled");
    expect(await offlineTools()).toEqual({
      ...MISSING,
      mp4: { kept: 9, missing: 0 },
    });
  });

  it("survive a new version if they are the same", async () => {
    await refreshCopy();
    await load(CORE);
    server = { ...SECOND };
    await refreshCopy();
    expect((await offlineTools())?.mp4.missing).toBe(0);
  });

  it("ask the server and not the service worker", async () => {
    const headers: (string | null)[] = [];
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (url !== "/offline-files.json")
        headers.push(new Headers(init.headers).get(FRESH));
      return answer(url, init);
    });
    await refreshCopy();
    expect(headers).toEqual(["1", "1", "1", "1"]);
  });
});

it("recognizes when another app has taken the address", async () => {
  expect(await isStudio(new Response(FIRST["/"]))).toBe(true);
  expect(await isStudio(new Response("<title>Another app</title>"))).toBe(
    false,
  );
  // An error can come from anywhere.
  expect(await isStudio(new Response("Oops", { status: 500 }))).toBe(true);
});
