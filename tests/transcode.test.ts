import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportSizeLimitError } from "../src/lib/export-budget";
import { fromWav, toAac, toMp4, toWav } from "../src/lib/transcode";
import { ffmpeg, forget, tell, writes } from "./helpers/ffmpeg";

vi.mock(
  "@/vendor/ffmpeg/index.js",
  async () => (await import("./helpers/ffmpeg")).client,
);

/** Every output is written like this, unless a test says something else. */
const written = [
  [0, 1],
  [2, 3],
];
beforeEach(() => {
  ffmpeg.exec.mockImplementation(async (args) => {
    let position = 0;
    for (const piece of written) {
      const data = new Uint8Array(piece);
      tell("write", { path: args.at(-1)!, position, data });
      position += piece.length;
    }
    return 0;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  forget();
});
const signal = new AbortController().signal;
const bytesOf = async (blob: Blob) => [
  ...new Uint8Array(await blob.arrayBuffer()),
];
const argsOf = () => ffmpeg.exec.mock.lastCall![0];
const mountedFiles = () =>
  (
    ffmpeg.mount.mock.lastCall as unknown as [
      string,
      { blobs: { name: string; data: Blob }[] },
    ]
  )[1].blobs;

describe("local MP4 conversion", () => {
  it("says that the converter is missing, and what works without it", async () => {
    ffmpeg.load.mockRejectedValue(new Error("failed to import ffmpeg-core.js"));
    await expect(toMp4(new Blob(), vi.fn(), signal)).rejects.toThrow(
      "The MP4 converter could not load. Check your connection and try again. WebM needs no converter.",
    );
  });

  it("converts recorder WebM to 30fps H.264/AAC without a copy of it", async () => {
    const progress = vi.fn();
    const input = new Blob(["webm input"]);
    const converting = toMp4(input, progress, signal);
    const output = await converting;
    expect(output.type).toBe("video/mp4");
    expect(await bytesOf(output)).toEqual([0, 1, 2, 3]);
    // It is read from where it is, piece by piece.
    expect(mountedFiles()).toEqual([{ name: "input.webm", data: input }]);
    expect(ffmpeg.exec).toHaveBeenCalledExactlyOnceWith([
      ...["-i", "/source/input.webm", "-c:v", "libx264"],
      ...["-preset", "ultrafast", "-crf", "20"],
      ...["-maxrate", "10000000", "-bufsize", "20000000"],
      ...["-pix_fmt", "yuv420p", "-r", "30"],
      // The index only moves to the front afterwards. Nothing of what was
      // written can be read again.
      ...["-c:a", "aac", "-b:a", "192k", "output.mp4"],
    ]);
    expect(ffmpeg.terminate).toHaveBeenCalledOnce();
  });

  it("puts the index in front of everything else", async () => {
    const box = (type: string, ...body: number[]) => [
      ...[0, 0, 0, 8 + body.length],
      ...[...type].map((letter) => letter.charCodeAt(0)),
      ...body,
    ];
    writes(
      "output.mp4",
      box("ftyp", 1),
      box("mdat", 5, 6, 7),
      box("moov", ...box("mvhd", 2)),
    );
    expect(await bytesOf(await toMp4(new Blob(), vi.fn(), signal))).toEqual([
      ...box("ftyp", 1),
      ...box("moov", ...box("mvhd", 2)),
      ...box("mdat", 5, 6, 7),
    ]);
  });

  it("tells how far it is", async () => {
    const progress = vi.fn();
    ffmpeg.exec.mockImplementationOnce(async () => {
      tell("write", {
        path: "output.mp4",
        position: 0,
        data: new Uint8Array([1]),
      });
      tell("progress", { progress: 0.42 });
      return 0;
    });
    await toMp4(new Blob(), progress, signal);
    expect(progress).toHaveBeenCalledExactlyOnceWith(0.42);
  });

  it("converts nothing but the sound to AAC, starting at its first moment", async () => {
    const input = new Blob(["opus webm"]);
    const output = await toAac(input, vi.fn(), signal);
    expect(output.type).toBe("audio/mp4");
    expect(mountedFiles()).toEqual([{ name: "input.webm", data: input }]);
    expect(argsOf()).toEqual([
      ...["-i", "/source/input.webm", "-map", "0:a:0"],
      ...["-af", "asetpts=PTS-STARTPTS", "-c:a", "aac", "-b:a", "192k"],
      "output.m4a",
    ]);
  });

  it("keeps a recording that is converted within its length and bit rate", async () => {
    await toMp4(new Blob(["webm"]), vi.fn(), signal, {
      seconds: 12.34567,
      maxBitrate: 3_500_000,
    });
    const args = argsOf();
    expect(args[args.indexOf("-t") + 1]).toBe("12.346");
    // Before the name of the output, or it would mean the input.
    expect(args.indexOf("-t")).toBeGreaterThan(args.indexOf("-i"));
    expect(args[args.indexOf("-maxrate") + 1]).toBe("3500000");
    expect(args[args.indexOf("-bufsize") + 1]).toBe("7000000");
  });

  it("can be called off", async () => {
    const controller = new AbortController();
    ffmpeg.exec.mockImplementationOnce(() => {
      controller.abort();
      return new Promise(() => {});
    });
    await expect(
      toMp4(new Blob(), vi.fn(), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("stops an unresponsive worker after 2 minutes without progress", async () => {
    vi.useFakeTimers();
    ffmpeg.exec.mockImplementationOnce(() => new Promise(() => {}));
    const rejected = expect(toMp4(new Blob(), vi.fn(), signal)).rejects.toThrow(
      "The MP4 conversion made no progress for 2 minutes. Try a shorter clip or export WebM.",
    );
    await vi.advanceTimersByTimeAsync(120_000);
    await rejected;
  });

  it("explains a command that fails, and keeps its own words for later", async () => {
    ffmpeg.exec.mockImplementationOnce(async () => {
      tell("log", { message: "Invalid data found when processing input" });
      return 1;
    });
    await expect(toMp4(new Blob(), vi.fn(), signal)).rejects.toMatchObject({
      message: "MP4 conversion failed. Try a shorter clip or export WebM.",
      cause: { message: "Invalid data found when processing input" },
    });
  });

  it("does not take a file with nothing in it", async () => {
    writes("output.mp4");
    await expect(toMp4(new Blob(), vi.fn(), signal)).rejects.toThrow(
      "MP4 conversion produced an empty file.",
    );
  });

  it("stops as soon as a file gets too large", async () => {
    const converting = (maxOutputBytes: number) =>
      toMp4(new Blob(), vi.fn(), signal, { maxOutputBytes });
    expect((await converting(4)).size).toBe(4);
    // It does not wait for the rest of it.
    ffmpeg.exec.mockImplementationOnce(() => {
      tell("write", {
        path: "output.mp4",
        position: 0,
        data: new Uint8Array(5),
      });
      return new Promise(() => {});
    });
    const tooLarge = converting(4);
    await expect(tooLarge).rejects.toThrow(ExportSizeLimitError);
    await expect(tooLarge).rejects.toThrow(
      "The converted MP4 exceeds the 1 MB output limit. Try a shorter clip or lower resolution.",
    );
  });

  it.each([0, -1, NaN, Infinity, 1.5])(
    "rejects an invalid byte limit %s before starting work",
    async (maxOutputBytes) => {
      await expect(
        toMp4(new Blob(), vi.fn(), signal, { maxOutputBytes }),
      ).rejects.toThrow("positive whole byte count");
      expect(ffmpeg.load).not.toHaveBeenCalled();
    },
  );
});

describe("files with only sound", () => {
  const wav = new Blob(["an hour of samples"]);
  const convert = (options: Partial<Parameters<typeof fromWav>[1]> = {}) =>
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
    const mp3 = await convert();
    expect(mp3.type).toBe("audio/mpeg");
    expect(mp3.size).toBe(4);
    expect(mountedFiles()).toEqual([{ name: "input.wav", data: wav }]);
    expect(argsOf()).toEqual([
      ...["-i", "/source/input.wav", "-map", "0:a:0"],
      ...["-c:a", "libmp3lame", "-b:a", "192000", "-id3v2_version", "3"],
      ...["-metadata", "title=Q&A = fun", "output.mp3"],
    ]);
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
    const start = [
      ...["-i", "/source/input.wav", "-i", "/source/cover"],
      ...["-map", "0:a:0"],
    ];
    await convert({ tags });
    expect(mountedFiles()).toEqual([
      { name: "input.wav", data: wav },
      { name: "cover", data: cover },
    ]);
    expect(argsOf()).toEqual([
      ...[...start, ...picture, "-c:a", "libmp3lame", "-b:a", "192000"],
      ...["-id3v2_version", "3", ...names, "output.mp3"],
    ]);
    const m4a = await convert({ tags, format: "m4a", sides: 1 });
    expect(m4a.type).toBe("audio/mp4");
    expect(argsOf()).toEqual([
      ...[...start, ...picture, "-c:a", "aac", "-b:a", "96000"],
      ...[...names, "output.m4a"],
    ]);
  });

  it("say what went wrong with them, and what works instead", async () => {
    ffmpeg.exec.mockResolvedValueOnce(1);
    await expect(convert()).rejects.toThrow(
      "MP3 conversion failed. Try a shorter clip or export WAV.",
    );
    ffmpeg.load.mockRejectedValueOnce(new Error("failed to import"));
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
  const convert = () => toWav(file, vi.fn(), signal);

  it("become a WAV of what is heard in them, however large they are", async () => {
    const wav = await convert();
    expect(wav.type).toBe("audio/wav");
    expect(await bytesOf(wav)).toEqual([0, 1, 2, 3]);
    expect(mountedFiles()).toEqual([{ name: "input", data: file }]);
    expect(argsOf()).toEqual([
      ...["-i", "/source/input", "-map", "0:a:0"],
      ...["-c:a", "pcm_s16le", "-ar", "48000", "-rf64", "auto"],
      "output.wav",
    ]);
  });

  it("say what to do if nothing can be read at all", async () => {
    const useless =
      "No sound could be read from this file. Save it as WAV, MP3 or M4A, and try again.";
    ffmpeg.exec.mockResolvedValueOnce(1);
    await expect(convert()).rejects.toThrow(useless);
    writes("output.wav");
    await expect(convert()).rejects.toThrow(useless);
    // That is another problem, and another file would not have it.
    ffmpeg.load.mockRejectedValue(new Error("failed to import ffmpeg-core.js"));
    await expect(convert()).rejects.toThrow(
      "The sound converter could not load. Check your connection and try again. A WAV or MP3 file needs no converter.",
    );
    expect(ffmpeg.terminate).toHaveBeenCalledTimes(3);
  });
});
