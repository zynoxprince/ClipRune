import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const worker = vi.hoisted(() => ({
  on: vi.fn(),
  load: vi.fn(),
  createDir: vi.fn(),
  mount: vi.fn(),
  writeFile: vi.fn(),
  exec: vi.fn(),
  deleteFile: vi.fn(),
  readFile: vi.fn(),
  terminate: vi.fn(),
}));
vi.mock("@/vendor/ffmpeg/index.js", () => ({
  FFFSType: { WORKERFS: "WORKERFS" },
  FFmpeg: class {
    on = worker.on;
    load = worker.load;
    createDir = worker.createDir;
    mount = worker.mount;
    writeFile = worker.writeFile;
    exec = worker.exec;
    deleteFile = worker.deleteFile;
    readFile = worker.readFile;
    terminate = worker.terminate;
  },
}));

import { fromWav, toAac, toMp4, toWav } from "../src/lib/transcode";

beforeEach(() => {
  vi.resetAllMocks();
  worker.load.mockResolvedValue(true);
  worker.createDir.mockResolvedValue(true);
  worker.mount.mockResolvedValue(true);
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

describe("files with only sound", () => {
  const wav = new Blob(["an hour of samples"]);
  const convert = (
    options: Partial<Parameters<typeof fromWav>[1]> = {},
    signal = new AbortController().signal,
  ) =>
    fromWav(
      wav,
      {
        format: "mp3",
        sides: 2,
        tags: { title: "Q&A = fun" },
        maxOutputBytes: 1_000,
        ...options,
      },
      vi.fn(),
      signal,
    );

  it("become an MP3 with its title, without a copy of the recording", async () => {
    const { signal } = new AbortController();
    const mp3 = await convert({}, signal);
    expect(mp3.type).toBe("audio/mpeg");
    expect(mp3.size).toBe(4);
    // It is read from where it is, piece by piece.
    expect(worker.createDir).toHaveBeenCalledWith("/source", { signal });
    expect(worker.mount).toHaveBeenCalledWith(
      "WORKERFS",
      { blobs: [{ name: "input.wav", data: wav }] },
      "/source",
    );
    expect(worker.writeFile).not.toHaveBeenCalled();
    expect(worker.deleteFile).not.toHaveBeenCalled();
    expect(worker.exec).toHaveBeenCalledWith(
      [
        ...["-i", "/source/input.wav", "-map", "0:a:0"],
        ...["-c:a", "libmp3lame", "-b:a", "192000", "-id3v2_version", "3"],
        ...["-metadata", "title=Q&A = fun", "output.mp3"],
      ],
      -1,
      { signal },
    );
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("take a name and a cover along, as MP3 or M4A", async () => {
    const cover = new Blob(["jpeg"], { type: "image/jpeg" });
    const tags = { title: "Night people", artist: "@owls", cover };
    const picture = [
      ...["-map", "1:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"],
      ...["-metadata:s:v:0", "comment=Cover (front)"],
    ];
    const names = [
      ...["-metadata", "title=Night people"],
      ...["-metadata", "artist=@owls"],
    ];
    const start = ["-i", "/source/input.wav", "-i", "cover", "-map", "0:a:0"];
    await convert({ tags });
    expect(worker.writeFile).toHaveBeenCalledOnce();
    const [name, data] = worker.writeFile.mock.calls[0];
    expect(name).toBe("cover");
    expect(new TextDecoder().decode(data)).toBe("jpeg");
    expect(worker.exec.mock.lastCall![0]).toEqual([
      ...[...start, ...picture, "-c:a", "libmp3lame", "-b:a", "192000"],
      ...["-id3v2_version", "3", ...names, "output.mp3"],
    ]);
    const m4a = await convert({ tags, format: "m4a", sides: 1 });
    expect(m4a.type).toBe("audio/mp4");
    expect(worker.exec.mock.lastCall![0]).toEqual([
      ...[...start, ...picture, "-c:a", "aac", "-b:a", "96000"],
      ...["-movflags", "+faststart", ...names, "output.m4a"],
    ]);
  });

  it("say what went wrong with them, and what works instead", async () => {
    worker.exec.mockResolvedValueOnce(1);
    await expect(convert()).rejects.toThrow(
      "MP3 conversion failed. Try a shorter clip or export WAV.",
    );
    worker.load.mockRejectedValueOnce(new Error("failed to import"));
    await expect(convert({ format: "m4a" })).rejects.toThrow(
      "The M4A converter could not load. Check your connection and try again. WAV needs no converter.",
    );
    await expect(convert({ maxOutputBytes: 3 })).rejects.toThrow(
      "The converted MP3 exceeds the 1 MB output limit. Try a shorter clip.",
    );
  });
});

describe("files that this browser cannot read", () => {
  const file = new Blob(["something from an old recorder"]);
  const convert = (signal = new AbortController().signal, follow = vi.fn()) =>
    toWav(file, follow, signal);

  it("become a WAV of what is heard in them, however large they are", async () => {
    const { signal } = new AbortController();
    const follow = vi.fn();
    const wav = await convert(signal, follow);
    expect(wav.type).toBe("audio/wav");
    expect(wav.size).toBe(4);
    expect(worker.mount).toHaveBeenCalledWith(
      "WORKERFS",
      { blobs: [{ name: "input", data: file }] },
      "/source",
    );
    expect(worker.writeFile).not.toHaveBeenCalled();
    expect(worker.exec).toHaveBeenCalledWith(
      [
        ...["-i", "/source/input", "-map", "0:a:0"],
        ...["-c:a", "pcm_s16le", "-ar", "48000", "-rf64", "auto"],
        "output.wav",
      ],
      -1,
      { signal },
    );
    worker.on.mock.calls[0][1]({ progress: 0.42 });
    expect(follow).toHaveBeenCalledExactlyOnceWith(0.42);
  });

  it("say what to do if nothing can be read at all", async () => {
    const useless =
      "No sound could be read from this file. Save it as WAV, MP3 or M4A, and try again.";
    worker.exec.mockResolvedValueOnce(1);
    await expect(convert()).rejects.toThrow(useless);
    worker.readFile.mockResolvedValueOnce(new Uint8Array());
    await expect(convert()).rejects.toThrow(useless);
    // That is another problem, and another file would not have it.
    worker.load.mockRejectedValue(new Error("failed to import ffmpeg-core.js"));
    await expect(convert()).rejects.toThrow(
      "The sound converter could not load. Check your connection and try again. A WAV or MP3 file needs no converter.",
    );
    expect(worker.terminate).toHaveBeenCalledTimes(3);
  });
});
