import { describe, expect, it, vi } from "vitest";
import {
  UrlImportError,
  downloadVideo,
  fileNameFromUrl,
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
