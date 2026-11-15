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

import { toMp4 } from "../src/lib/transcode";

beforeEach(() => {
  vi.resetAllMocks();
  worker.load.mockResolvedValue(true);
  worker.writeFile.mockResolvedValue(true);
  worker.exec.mockResolvedValue(0);
  worker.deleteFile.mockResolvedValue(true);
  worker.readFile.mockResolvedValue(new Uint8Array([0, 1, 2, 3]));
});
afterEach(() => vi.useRealTimers());

describe("local MP4 conversion", () => {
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
      120_000,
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

  it("copies AVC video and requires both tracks while converting only the audio to AAC", async () => {
    const signal = new AbortController().signal;
    await toMp4(new Blob(["avc/opus mp4"]), vi.fn(), signal, {
      copyVideo: true,
      maxOutputBytes: 100 * 1024 * 1024,
    });
    expect(worker.exec).toHaveBeenCalledWith(
      [
        "-i",
        "input.mp4",
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "output.mp4",
      ],
      120_000,
      { signal },
    );
    const args = worker.exec.mock.calls[0][0] as string[];
    for (const forbidden of [
      "libx264",
      "-r",
      "-shortest",
      "-fs",
      "-ss",
      "-t",
      "-to",
    ])
      expect(args).not.toContain(forbidden);
    expect(args).not.toContain("0:a:0?");
    expect(args).not.toContain("0:v:0?");
    expect(worker.deleteFile).toHaveBeenCalledWith("input.mp4", { signal });
    expect(worker.terminate).toHaveBeenCalledOnce();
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

  it("passes a 120-second execution limit and terminates an unresponsive worker at that deadline", async () => {
    vi.useFakeTimers();
    worker.exec.mockImplementationOnce(() => new Promise(() => {}));
    const rejected = expect(
      toMp4(new Blob(), vi.fn(), new AbortController().signal),
    ).rejects.toThrow("timed out after 2 minutes");
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.exec).toHaveBeenCalledWith(
      expect.any(Array),
      120_000,
      expect.any(Object),
    );
    await vi.advanceTimersByTimeAsync(120_000);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.readFile).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([1, 7, -1])(
    "rejects FFmpeg exit status %s without reading a partial output",
    async (status) => {
      worker.exec.mockResolvedValueOnce(status);
      await expect(
        toMp4(new Blob(), vi.fn(), new AbortController().signal),
      ).rejects.toThrow("conversion failed or timed out");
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
