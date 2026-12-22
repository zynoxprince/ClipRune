import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const worker = vi.hoisted(() => ({
  on: vi.fn(),
  load: vi.fn(),
  writeFile: vi.fn(),
  exec: vi.fn(),
  deleteFile: vi.fn(),
  readFile: vi.fn(),
  terminate: vi.fn(),
}));
vi.mock("@/vendor/ffmpeg/index.js", () => ({
  FFmpeg: class {
    on = worker.on;
    load = worker.load;
    writeFile = worker.writeFile;
    exec = worker.exec;
    deleteFile = worker.deleteFile;
    readFile = worker.readFile;
    terminate = worker.terminate;
  },
}));

import { toAac, toMp4 } from "../src/lib/transcode";

beforeEach(() => {
  vi.resetAllMocks();
  worker.load.mockResolvedValue(true);
  worker.writeFile.mockResolvedValue(true);
  worker.exec.mockResolvedValue(0);
  worker.deleteFile.mockResolvedValue(true);
  worker.readFile.mockResolvedValue(new Uint8Array([0, 1, 2, 3]));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("local MP4 conversion", () => {
  it("loads the converter from where the install puts it", async () => {
    await toMp4(new Blob(), vi.fn(), new AbortController().signal);
    const { coreURL, wasmURL } = worker.load.mock.calls[0][0];
    expect(existsSync(`public${coreURL}`)).toBe(true);
    expect(existsSync(`public${wasmURL}`)).toBe(true);
  });
  it("says that the converter is missing, and what works without it", async () => {
    const start = () =>
      toMp4(new Blob(), vi.fn(), new AbortController().signal);
    worker.load.mockRejectedValue(new Error("failed to import ffmpeg-core.js"));
    await expect(start()).rejects.toThrow(
      "The MP4 converter could not load. Check your connection and try again. WebM needs no converter.",
    );
    vi.stubGlobal("navigator", { onLine: false });
    await expect(start()).rejects.toThrow(
      "The MP4 converter is not on this device yet.",
    );
    expect(worker.terminate).toHaveBeenCalledTimes(2);
  });
  it("preserves only the returned worker view without copying unrelated buffer bytes", async () => {
    worker.readFile.mockResolvedValueOnce(
      new Uint8Array([9, 1, 2, 3, 8]).subarray(1, 4),
    );
    const result = await toMp4(
      new Blob(),
      vi.fn(),
      new AbortController().signal,
    );
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
  it("converts recorder WebM to 30fps H.264/AAC and deletes input before reading output", async () => {
    const signal = new AbortController().signal;
    const progress = vi.fn();
    const output = await toMp4(new Blob(["webm input"]), progress, signal);
    expect(output.type).toBe("video/mp4");
    expect(new Uint8Array(await output.arrayBuffer())).toEqual(
      new Uint8Array([0, 1, 2, 3]),
    );
    expect(worker.writeFile).toHaveBeenCalledWith(
      "input.webm",
      expect.any(Uint8Array),
      { signal },
    );
    expect(worker.exec).toHaveBeenCalledWith(
      [
        "-i",
        "input.webm",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "20",
        "-maxrate",
        "10000000",
        "-bufsize",
        "20000000",
        "-pix_fmt",
        "yuv420p",
        "-r",
        "30",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "output.mp4",
      ],
      -1,
      { signal },
    );
    expect(worker.deleteFile).toHaveBeenCalledWith("input.webm", { signal });
    expect(worker.deleteFile.mock.invocationCallOrder[0]).toBeLessThan(
      worker.readFile.mock.invocationCallOrder[0],
    );
    const reportProgress = worker.on.mock.calls[0][1];
    reportProgress({ progress: -0.1 });
    reportProgress({ progress: 1.2 });
    expect(progress.mock.calls).toEqual([[0], [1]]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("converts nothing but the sound to AAC, starting at its first moment", async () => {
    const signal = new AbortController().signal;
    const output = await toAac(new Blob(["opus webm"]), vi.fn(), signal);
    expect(output.type).toBe("audio/mp4");
    expect(worker.exec).toHaveBeenCalledWith(
      [
        "-i",
        "input.webm",
        "-map",
        "0:a:0",
        "-af",
        "asetpts=PTS-STARTPTS",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "output.m4a",
      ],
      -1,
      { signal },
    );
    expect(worker.readFile).toHaveBeenCalledWith("output.m4a", "binary", {
      signal,
    });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("keeps a recording that is converted within its length and bit rate", async () => {
    await toMp4(new Blob(["webm"]), vi.fn(), new AbortController().signal, {
      seconds: 12.34567,
      maxBitrate: 3_500_000,
    });
    const args = worker.exec.mock.calls[0][0] as string[];
    expect(args[args.indexOf("-t") + 1]).toBe("12.346");
    // Before the name of the output, or it would mean the input.
    expect(args.indexOf("-t")).toBeGreaterThan(args.indexOf("-i"));
    expect(args[args.indexOf("-maxrate") + 1]).toBe("3500000");
    expect(args[args.indexOf("-bufsize") + 1]).toBe("7000000");
  });

  it.each(["load", "exec", "readFile"] as const)(
    "aborts a pending %s immediately even if the worker never replies",
    async (name) => {
      const controller = new AbortController();
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      worker[name].mockImplementationOnce(() => {
        entered();
        return new Promise(() => {});
      });
      const output = toMp4(new Blob(["input"]), vi.fn(), controller.signal);
      const rejected = expect(output).rejects.toMatchObject({
        name: "AbortError",
      });
      await started;
      controller.abort();
      await rejected;
      expect(worker.terminate).toHaveBeenCalledOnce();
      if (name === "load") expect(worker.writeFile).not.toHaveBeenCalled();
      if (name === "exec") expect(worker.readFile).not.toHaveBeenCalled();
    },
  );

  it("does not start loading if already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      toMp4(new Blob(), vi.fn(), controller.signal),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(worker.load).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("checks cancellation after reading output before returning a success Blob", async () => {
    const controller = new AbortController();
    worker.readFile.mockImplementationOnce(async () => {
      controller.abort();
      return new Uint8Array([1, 2, 3]);
    });
    await expect(
      toMp4(new Blob(), vi.fn(), controller.signal),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("times out converter loading after 60 seconds and clears its timer/listener", async () => {
    vi.useFakeTimers();
    worker.load.mockImplementationOnce(() => new Promise(() => {}));
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const rejected = expect(
      toMp4(new Blob(), vi.fn(), controller.signal),
    ).rejects.toThrow("could not load within 60 seconds");
    await vi.advanceTimersByTimeAsync(60_000);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.exec).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops an unresponsive worker after 2 minutes without progress", async () => {
    vi.useFakeTimers();
    worker.exec.mockImplementationOnce(() => new Promise(() => {}));
    const rejected = expect(
      toMp4(new Blob(), vi.fn(), new AbortController().signal),
    ).rejects.toThrow("made no progress for 2 minutes");
    await vi.advanceTimersByTimeAsync(119_999);
    expect(worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.readFile).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives a long video all the time it needs, as long as it advances", async () => {
    vi.useFakeTimers();
    let finish!: (status: number) => void;
    worker.exec.mockImplementationOnce(
      () => new Promise<number>((resolve) => (finish = resolve)),
    );
    const onProgress = vi.fn();
    const output = toMp4(new Blob(), onProgress, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(0);
    const report = worker.on.mock.calls[0][1];
    for (let minute = 1; minute <= 30; minute++) {
      await vi.advanceTimersByTimeAsync(60_000);
      report({ progress: minute / 30 });
    }
    finish(0);
    expect((await output).size).toBe(4);
    expect(onProgress).toHaveBeenCalledTimes(30);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([1, 7, -1])(
    "rejects FFmpeg exit status %s without reading a partial output",
    async (status) => {
      worker.exec.mockResolvedValueOnce(status);
      await expect(
        toMp4(new Blob(), vi.fn(), new AbortController().signal),
      ).rejects.toThrow("conversion failed");
      expect(worker.readFile).not.toHaveBeenCalled();
      expect(worker.terminate).toHaveBeenCalledOnce();
    },
  );

  it.each([
    { data: "unexpected text", message: "not binary" },
    { data: null, message: "not binary" },
    { data: new Uint8Array(), message: "empty file" },
    { data: new Uint8Array(5), message: "output limit" },
  ])("rejects invalid output: $message", async ({ data, message }) => {
    worker.readFile.mockResolvedValueOnce(data);
    await expect(
      toMp4(new Blob(), vi.fn(), new AbortController().signal, {
        maxOutputBytes: 4,
      }),
    ).rejects.toThrow(message);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("accepts output exactly at the configured limit and clears successful phase timers", async () => {
    vi.useFakeTimers();
    const output = await toMp4(
      new Blob(),
      vi.fn(),
      new AbortController().signal,
      {
        maxOutputBytes: 4,
      },
    );
    expect(output.size).toBe(4);
    expect(vi.getTimerCount()).toBe(0);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it.each([0, -1, NaN, Infinity, 1.5])(
    "rejects an invalid byte limit %s before starting work",
    async (maxOutputBytes) => {
      await expect(
        toMp4(new Blob(), vi.fn(), new AbortController().signal, {
          maxOutputBytes,
        }),
      ).rejects.toThrow("positive whole byte count");
      expect(worker.load).not.toHaveBeenCalled();
      expect(worker.terminate).toHaveBeenCalledOnce();
    },
  );

  it("cleans up when a file operation fails", async () => {
    worker.deleteFile.mockRejectedValueOnce(
      new Error("Worker file cleanup failed"),
    );
    await expect(
      toMp4(new Blob(), vi.fn(), new AbortController().signal),
    ).rejects.toThrow("Worker file cleanup failed");
    expect(worker.readFile).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
