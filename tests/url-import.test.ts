import { describe, expect, it, vi } from "vitest";
import { fileKind } from "@/lib/dropped-file";
import {
  UrlImportError,
  downloadVideo,
  fileNameFromUrl,
  pageLinkMessage,
  pageSiteOf,
  parseServiceUrl,
  parseVideoUrl,
} from "@/lib/url-import";

const stream = (chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
const ok =
  (
    chunks: Uint8Array[],
    headers: Record<string, string> = { "content-type": "video/mp4" },
  ) =>
  async () =>
    new Response(stream(chunks), { headers });

describe("link validation", () => {
  it("accepts http(s) links and adds https to bare hosts", () => {
    expect(parseVideoUrl("https://cdn.example.com/a/b.mp4").hostname).toBe(
      "cdn.example.com",
    );
    expect(parseVideoUrl("example.com/clip.webm").protocol).toBe("https:");
  });

  it.each([
    ["", /Paste a link/],
    ["ftp://example.com/a.mp4", /Only http and https/],
    ["javascript:alert(1)", /Only http and https/],
    ["https://user:pw@example.com/a.mp4", /username and password/],
    ["https://www.youtube.com/watch?v=abc", /web pages/],
    ["https://youtu.be/abc", /web pages/],
    ["https://m.tiktok.com/@a/video/1", /web pages/],
  ])("rejects %s", (input, message) => {
    expect(() => parseVideoUrl(input)).toThrow(message);
    expect(() => parseVideoUrl(input)).toThrow(UrlImportError);
  });

  it("names files from the path and content type", () => {
    expect(
      fileNameFromUrl(new URL("https://cdn.example.com/v/My%20Talk.mp4")),
    ).toBe("My Talk.mp4");
    expect(
      fileNameFromUrl(new URL("https://cdn.example.com/v/talk"), "video/webm"),
    ).toBe("talk.webm");
    expect(fileNameFromUrl(new URL("https://cdn.example.com/"))).toBe(
      "video.mp4",
    );
    expect(
      fileNameFromUrl(new URL("https://cdn.example.com/a%2F..%2Fb.mp4")),
    ).not.toContain("/");
  });

  it("names recordings without video as what they are", () => {
    const named = (path: string, type?: string) =>
      fileNameFromUrl(new URL(path, "https://cdn.example.com"), type);
    expect(named("/shows/Night%20people.MP3")).toBe("Night people.MP3");
    expect(named("/shows/12", "audio/mpeg")).toBe("12.mp3");
    expect(named("/shows/12", "audio/x-m4a")).toBe("12.m4a");
    expect(named("/", "audio/mpeg")).toBe("recording.mp3");
    expect(fileKind({ name: named("/", "audio/ogg"), type: "" })).toBe("music");
  });

  it("knows what has to be converted here", async () => {
    const named = (path: string, type?: string) =>
      fileNameFromUrl(new URL(path, "https://cdn.example.com"), type);
    expect(named("/films/12", "video/avi")).toBe("12.avi");
    expect(named("/shows/12", "audio/x-aiff")).toBe("12.aiff");
    // Many servers do not know these files.
    const old = await downloadVideo("https://cdn.example.com/a/Old%20one.WMV", {
      fetchImpl: ok([new Uint8Array(4)], {
        "content-type": "application/octet-stream",
      }) as unknown as typeof fetch,
    });
    expect([old.name, old.type]).toEqual(["Old one.WMV", "video/x-ms-wmv"]);
  });
});

describe("downloading", () => {
  it("streams into a File with progress", async () => {
    const progress: Array<[number, number | undefined]> = [];
    const file = await downloadVideo("https://cdn.example.com/clip.mp4", {
      fetchImpl: ok([new Uint8Array(100), new Uint8Array(50)], {
        "content-type": "video/mp4",
        "content-length": "150",
      }) as unknown as typeof fetch,
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });
    expect(file.name).toBe("clip.mp4");
    expect(file.type).toBe("video/mp4");
    expect(file.size).toBe(150);
    expect(progress).toEqual([
      [100, 150],
      [150, 150],
    ]);
  });

  it("sends no cookies or referrer", async () => {
    const fetchImpl = vi.fn(ok([new Uint8Array(4)]));
    await downloadVideo("https://cdn.example.com/a.mp4", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect((fetchImpl.mock.calls[0] as unknown[])[1]).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      mode: "cors",
    });
  });

  it("does not blame the link when there is no connection", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const fetchImpl = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(
      downloadVideo("https://cdn.example.com/a.mp4", { fetchImpl }),
    ).rejects.toThrow("You are offline.");
    vi.unstubAllGlobals();
  });

  it("explains pages, HTTP errors, CORS and size problems", async () => {
    const run = (impl: unknown, options = {}) =>
      downloadVideo("https://cdn.example.com/a.mp4", {
        fetchImpl: impl as typeof fetch,
        ...options,
      });
    await expect(
      run(ok([new Uint8Array(3)], { "content-type": "text/html" })),
    ).rejects.toThrow(/web page/);
    await expect(
      run(async () => new Response("nope", { status: 404 })),
    ).rejects.toThrow(/answered 404/);
    await expect(
      run(async () => {
        throw new TypeError("Failed to fetch");
      }),
    ).rejects.toThrow(/allow downloads/);
    await expect(
      run(
        ok([new Uint8Array(10)], {
          "content-type": "video/mp4",
          "content-length": "5000",
        }),
        { maxBytes: 1000 },
      ),
    ).rejects.toThrow(/larger than/);
    await expect(
      run(ok([new Uint8Array(600), new Uint8Array(600)]), { maxBytes: 1000 }),
    ).rejects.toThrow(/larger than/);
    await expect(run(ok([]))).rejects.toThrow(/empty file/);
  });

  it("honors cancellation", async () => {
    const controller = new AbortController();
    controller.abort(new Error("stopped"));
    await expect(
      downloadVideo("https://cdn.example.com/a.mp4", {
        signal: controller.signal,
        fetchImpl: (async () => {
          throw new TypeError("aborted");
        }) as typeof fetch,
      }),
    ).rejects.toThrow("stopped");
  });
});

describe("page links and download services", () => {
  const service = "https://downloads.example.com/fetch";
  const youtube = "https://www.youtube.com/watch?v=abc123";

  it("recognizes page sites and explains the official route", () => {
    expect(pageSiteOf(youtube)).toBe("youtube.com");
    expect(pageSiteOf("https://youtu.be/abc")).toBe("youtu.be");
    expect(pageSiteOf("https://cdn.example.com/a.mp4")).toBeNull();
    expect(pageSiteOf("not a link at all ::")).toBeNull();
    expect(pageLinkMessage("youtube.com")).toMatch(/YouTube Studio/);
    expect(pageLinkMessage("tiktok.com")).toMatch(/download service you run/);
  });

  it("refuses page links when no service is set", async () => {
    await expect(downloadVideo(youtube)).rejects.toThrow(/YouTube Studio/);
    await expect(downloadVideo(youtube, { service: "  " })).rejects.toThrow(
      /YouTube Studio/,
    );
  });

  it("asks the service with the link and accepts the video itself", async () => {
    const fetchImpl = vi.fn(ok([new Uint8Array(64)]));
    const file = await downloadVideo(youtube, {
      service,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(file.size).toBe(64);
    // The service address is not a name; without one the video is just "video".
    expect(file.name).toBe("video.mp4");
    const called = new URL((fetchImpl.mock.calls[0] as unknown[])[0] as string);
    expect(called.origin + called.pathname).toBe(service);
    expect(called.searchParams.get("url")).toBe(youtube);
  });

  it("follows JSON that points at a direct file", async () => {
    const calls: string[] = [];
    const fetchImpl = async (input: unknown) => {
      calls.push(String(input));
      return calls.length === 1
        ? Response.json({ url: "https://files.example.com/out/clip.mp4" })
        : new Response(stream([new Uint8Array(20)]), {
            headers: { "content-type": "video/mp4" },
          });
    };
    const file = await downloadVideo(youtube, {
      service,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(file.name).toBe("clip.mp4");
    expect(calls).toHaveLength(2);
  });

  it("rejects bad service answers", async () => {
    const run = (impl: unknown) =>
      downloadVideo(youtube, { service, fetchImpl: impl as typeof fetch });
    await expect(run(async () => Response.json({ nope: 1 }))).rejects.toThrow(
      /no "url" field/,
    );
    // A service may not bounce us to another page link.
    await expect(
      run(async () =>
        Response.json({ url: "https://www.youtube.com/watch?v=x" }),
      ),
    ).rejects.toThrow(/web pages/);
  });

  it("validates the service address", () => {
    expect(parseServiceUrl("https://svc.example.com/fetch").protocol).toBe(
      "https:",
    );
    expect(parseServiceUrl("http://localhost:8099/fetch").hostname).toBe(
      "localhost",
    );
    expect(() => parseServiceUrl("http://svc.example.com/fetch")).toThrow(
      /https/,
    );
    expect(() => parseServiceUrl("https://svc.example.com/f?x=1")).toThrow(
      /query string/,
    );
    expect(() => parseServiceUrl("https://u:p@svc.example.com/f")).toThrow(
      /username/,
    );
  });
});

describe("service file names", () => {
  it("uses a filename the service provides", async () => {
    const file = await downloadVideo("https://www.youtube.com/watch?v=a", {
      service: "https://downloads.example.com/fetch",
      fetchImpl: (async () =>
        new Response(stream([new Uint8Array(8)]), {
          headers: {
            "content-type": "video/mp4",
            "content-disposition": 'attachment; filename="My Talk.mp4"',
          },
        })) as unknown as typeof fetch,
    });
    expect(file.name).toBe("My Talk.mp4");
  });
});
