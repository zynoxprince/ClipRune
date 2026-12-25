import { Mp4OutputFormat } from "mediabunny";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoRoomError } from "../src/lib/blob-file";
import {
  copying,
  decoding,
  encoding,
  recording,
  type Film,
} from "../src/lib/convert-commands";
import { convertSource } from "../src/lib/convert-source";
import { boxesOf } from "../src/lib/mp4-boxes";
import type { openRawEncoder } from "../src/lib/raw-encoder";
import { factsOf } from "../src/lib/source-facts";
import { withEdits } from "./helpers/edits";
import { ffmpeg, forget, tell } from "./helpers/ffmpeg";
import { makeMedia } from "./helpers/media-files";

vi.mock(
  "@/vendor/ffmpeg/index.js",
  async () => (await import("./helpers/ffmpeg")).client,
);
type Encoder = NonNullable<Awaited<ReturnType<typeof openRawEncoder>>>;
const open = vi.hoisted(() => vi.fn<typeof openRawEncoder>());
vi.mock("../src/lib/raw-encoder", () => ({ openRawEncoder: open }));

/** What `ffprobe` says about a film. */
const answer = (changes: object = {}, sound: object = {}) => ({
  streams: [
    {
      ...{ index: 0, codec_type: "video", codec_name: "h264" },
      ...{ pix_fmt: "yuv420p", width: 640, height: 360 },
      ...{ r_frame_rate: "25/1", avg_frame_rate: "25/1" },
      ...changes,
    },
    {
      ...{ index: 1, codec_type: "audio", codec_name: "ac3", channels: 6 },
      ...sound,
    },
  ],
  chapters: [
    { start_time: "0.0", tags: { title: "Hello" } },
    { start_time: "9.0", tags: { title: "Rent" } },
  ],
  format: { duration: "20.0" },
});
const podcast = (cover = false) => ({
  streams: [
    { index: 0, codec_type: "audio", codec_name: "wmav2", channels: 2 },
    ...(cover
      ? [
          {
            ...{ index: 1, codec_type: "video", codec_name: "mjpeg" },
            ...{ width: 600, height: 600, disposition: { attached_pic: 1 } },
          },
        ]
      : []),
  ],
});
const found = (facts: object) =>
  ffmpeg.readFile.mockResolvedValue(JSON.stringify(facts));
const filmOf = (facts: object) => factsOf(facts) as Film;

const canPlayType = vi.fn<(type: string) => string>();
let encoder: { [Part in keyof Encoder]: Encoder[Part] };
/** All commands, one after the other. */
const commands = () => ffmpeg.exec.mock.calls.map(([args]) => args);
const textOf = (blob: Blob) => blob.text();

beforeEach(() => {
  found(answer());
  canPlayType.mockReturnValue("probably");
  vi.stubGlobal("document", { createElement: () => ({ canPlayType }) });
  let written = "";
  encoder = {
    outputs: {
      "/pictures": vi.fn(({ data }) => {
        written += new TextDecoder().decode(data);
      }),
      "/sound": vi.fn(),
    },
    finish: vi.fn(async () => new Blob([written], { type: "video/mp4" })),
    close: vi.fn(),
  };
  open.mockResolvedValue(encoder);
  // Commands write what they are for.
  ffmpeg.exec.mockImplementation(async (args) => {
    const path = args.includes("/pictures") ? "/pictures" : "/output";
    const text = args.includes("copy")
      ? "copied"
      : args.includes("libx264")
        ? "encoded"
        : path === "/pictures"
          ? "by the browser"
          : "recorded";
    const data = new TextEncoder().encode(text);
    tell("write", { path, position: 0, data });
    tell("progress", { progress: 0.5 });
    // Nobody could see the difference.
    tell("progress", { progress: 0.5001 });
    return 0;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  forget();
});

const file = new Blob(["something old"]);
function convert(
  works: (text: string, media: Blob) => boolean = () => true,
  controller = new AbortController(),
  check?: (seconds: number) => void,
  input: Blob = file,
) {
  const onProgress = vi.fn();
  const { signal } = controller;
  const converting = convertSource(input, {
    works: async (media) => works(await textOf(media), media),
    ...{ signal, onProgress, check },
  });
  return { converting, onProgress };
}

describe("converting a film", () => {
  it("leaves its pictures alone if this browser plays them", async () => {
    const { converting, onProgress } = convert();
    const { media, chapters } = await converting;
    expect(await textOf(media)).toBe("copied");
    expect(media.type).toBe("video/mp4");
    expect(chapters).toEqual([
      { time: 0, title: "Hello" },
      { time: 9, title: "Rent" },
    ]);
    expect(commands()).toEqual([copying(filmOf(answer()), false).args]);
    expect(open).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.5);
    expect(ffmpeg.mount.mock.calls).toEqual(
      [1, 2].map(() => [
        "WORKERFS",
        { blobs: [{ name: "input", data: file }] },
        "/source",
      ]),
    );
  });

  it.each([
    ["h264", 'video/mp4; codecs="avc1.640028"'],
    ["hevc", 'video/mp4; codecs="hvc1.1.6.L120.B0"'],
    ["av1", 'video/mp4; codecs="av01.0.08M.08"'],
    ["vp8", 'video/webm; codecs="vp8"'],
    ["vp9", 'video/webm; codecs="vp09.00.40.08"'],
  ])("asks whether this browser plays %s", async (codec_name, type) => {
    found(answer({ codec_name }));
    await convert().converting;
    expect(canPlayType).toHaveBeenCalledExactlyOnceWith(type);
    const film = filmOf(answer({ codec_name }));
    expect(commands()).toEqual([copying(film, false).args]);
    // Browsers are careful with what they promise.
    canPlayType.mockReturnValue("maybe");
    expect(await textOf((await convert().converting).media)).toBe("copied");
    canPlayType.mockReturnValue("");
    const { media } = await convert().converting;
    expect(await textOf(media)).toBe("by the browser");
  });

  it.each([
    ["from before the web", { codec_name: "mpeg2video" }],
    ["with more colors than are shown", { pix_fmt: "yuv422p10le" }],
    ["that say nothing about their colors", { pix_fmt: undefined }],
  ])("lets this browser encode pictures %s", async (_, changes) => {
    found(answer(changes));
    const { converting, onProgress } = convert();
    const { media, chapters } = await converting;
    expect(await textOf(media)).toBe("by the browser");
    expect(chapters).toHaveLength(2);
    const film = filmOf(answer(changes));
    expect(commands()).toEqual([decoding(film)]);
    expect(open.mock.lastCall![1]).toEqual(film);
    // What FFmpeg has read says nothing about what is written.
    expect(onProgress).not.toHaveBeenCalled();
    open.mock.lastCall![2](0.25);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.25);
    expect(encoder.close).toHaveBeenCalledOnce();
  });

  it("copies ten bits a color where browsers show them", async () => {
    for (const pix_fmt of ["yuv420p10le", "yuvj420p"]) {
      found(answer({ pix_fmt }));
      const { media } = await convert().converting;
      expect(await textOf(media)).toBe("copied");
    }
  });

  it("goes on with the next way until something can be played", async () => {
    const tried: string[] = [];
    const { converting } = convert((text) => {
      tried.push(text);
      return text === "encoded";
    });
    expect(await textOf((await converting).media)).toBe("encoded");
    expect(tried).toEqual(["copied", "by the browser", "encoded"]);
    const film = filmOf(answer());
    expect(commands()).toEqual([
      copying(film, false).args,
      decoding(film),
      encoding(film).args,
    ]);
    // Whatever one of them has met, the next one knows nothing about it.
    expect(ffmpeg.load).toHaveBeenCalledTimes(4);
    expect(ffmpeg.terminate).toHaveBeenCalledTimes(4);
  });

  it("only takes another sound if that is what is strange", async () => {
    const aac = { codec_name: "aac", channels: 2 };
    found(answer({}, aac));
    const film = filmOf(answer({}, aac));
    await convert().converting;
    expect(commands()).toEqual([copying(film, true).args]);
    // Some of them begin or end in a way that nobody here can read.
    ffmpeg.exec.mockClear();
    let tries = 0;
    await convert(() => ++tries === 2).converting;
    expect(commands()).toEqual([
      copying(film, true).args,
      copying(film, false).args,
    ]);
    // There is only one way for the pictures of the web.
    ffmpeg.exec.mockClear();
    found(answer({ codec_name: "vp9" }, aac));
    await convert((text) => text !== "copied").converting;
    const web = filmOf(answer({ codec_name: "vp9" }, aac));
    expect(commands()).toEqual([copying(web, false).args, decoding(web)]);
  });

  it("does not copy what somebody has cut", async () => {
    found(answer({}, { codec_name: "aac" }));
    const film = filmOf(answer({}, { codec_name: "aac" }));
    const format = new Mp4OutputFormat({ fastStart: false });
    const whole = await makeMedia(format, { picture: "avc", sound: "aac" });
    const commandsFor = async (input: Blob) => {
      ffmpeg.exec.mockClear();
      await convert(undefined, undefined, undefined, input).converting;
      return commands();
    };
    expect(await commandsFor(whole)).toEqual([copying(film, true).args]);
    const parts = [
      [0.3, 0],
      [0.2, 0.7],
    ] as const;
    const quiet = await withEdits(whole, { soun: parts });
    expect(await commandsFor(quiet)).toEqual([copying(film, false).args]);
    const shorter = await withEdits(whole, { vide: parts, soun: parts });
    expect(await commandsFor(shorter)).toEqual([decoding(film)]);
    // Its last pictures would come back, too.
    const until = [[0.5, 0]] as const;
    const ended = await withEdits(whole, { vide: until, soun: until });
    expect(await commandsFor(ended)).toEqual([decoding(film)]);
  });

  it("goes on after a way that fails, or makes nothing", async () => {
    ffmpeg.exec.mockResolvedValueOnce(1);
    vi.mocked(encoder.finish).mockResolvedValueOnce(undefined);
    const works = vi.fn(() => true);
    const { media } = await convert(works).converting;
    expect(await textOf(media)).toBe("encoded");
    expect(works).toHaveBeenCalledOnce();
    expect(encoder.close).toHaveBeenCalledOnce();
  });

  it("does not look at a file that is empty", async () => {
    ffmpeg.exec.mockResolvedValueOnce(0);
    const works = vi.fn(() => true);
    const { media } = await convert(works).converting;
    expect(await textOf(media)).toBe("by the browser");
    expect(works).toHaveBeenCalledOnce();
  });

  it("moves the index of the new file to its front", async () => {
    const format = new Mp4OutputFormat({ fastStart: false });
    const film = await makeMedia(format, { picture: "avc", sound: "aac" });
    const data = new Uint8Array(await film.arrayBuffer());
    ffmpeg.exec.mockImplementationOnce(async () => {
      tell("write", { path: "/output", position: 0, data });
      return 0;
    });
    const namesIn = async (file: Blob) =>
      (await boxesOf(file)).map(({ type }) => type);
    expect(await namesIn(film)).toEqual(["ftyp", "mdat", "moov"]);
    const { media } = await convert().converting;
    expect(await namesIn(media)).toEqual(["ftyp", "moov", "mdat"]);
  });

  it("lets FFmpeg encode where this browser cannot", async () => {
    found(answer({ codec_name: "mjpeg" }));
    open.mockResolvedValueOnce(undefined);
    expect(await textOf((await convert().converting).media)).toBe("encoded");
    expect(ffmpeg.exec).toHaveBeenCalledOnce();
    // Without shared memory, FFmpeg would not wait for the encoder.
    vi.stubGlobal("SharedArrayBuffer", undefined);
    open.mockClear();
    expect(await textOf((await convert().converting).media)).toBe("encoded");
    expect(open).not.toHaveBeenCalled();
  });

  it("closes an encoder whose pictures do not come", async () => {
    found(answer({ codec_name: "mjpeg" }));
    ffmpeg.exec.mockResolvedValueOnce(1);
    expect(await textOf((await convert().converting).media)).toBe("encoded");
    expect(encoder.finish).not.toHaveBeenCalled();
    expect(encoder.close).toHaveBeenCalledOnce();
  });
});

describe("converting a sound", () => {
  it("makes a small file of it", async () => {
    found(podcast());
    const { converting, onProgress } = convert();
    const { media, chapters } = await converting;
    expect(await textOf(media)).toBe("recorded");
    expect(media.type).toBe("audio/mp4");
    expect(chapters).toEqual([]);
    expect(commands()).toEqual([recording(factsOf(podcast()).sound!).args]);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.5);
  });

  it("takes its cover along if that is possible", async () => {
    found(podcast(true));
    const { sound, cover } = factsOf(podcast(true));
    expect(cover).toBe(1);
    await convert().converting;
    expect(commands()).toEqual([recording(sound!, cover).args]);
    ffmpeg.exec.mockClear();
    const { media } = await convert((text) => text !== "copied").converting;
    expect(media.type).toBe("audio/mp4");
    expect(commands()).toEqual([
      recording(sound!, cover).args,
      recording(sound!).args,
    ]);
  });
});

describe("a file that is too long", () => {
  const convertIfFits = (check: (seconds: number) => void) =>
    convert(undefined, undefined, check).converting;

  it("is refused before anybody has to wait for it", async () => {
    const check = vi.fn(() => expect(ffmpeg.exec).not.toHaveBeenCalled());
    await convertIfFits(check);
    expect(check).toHaveBeenCalledExactlyOnceWith(20);
    ffmpeg.exec.mockClear();
    const refused = convertIfFits(() => {
      throw new Error("Choose something shorter.");
    });
    await expect(refused).rejects.toThrow("Choose something shorter.");
    expect(ffmpeg.exec).not.toHaveBeenCalled();
  });

  it("may only turn out to be so later on", async () => {
    found(podcast());
    const check = vi.fn();
    await convertIfFits(check);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("a file that cannot be converted", () => {
  const useless =
    "This file could not be converted. Save it as an H.264 MP4 file and import that.";

  it("is one in which nothing is found", async () => {
    const nothing =
      "ClipRune can find neither a picture nor a sound in this file. Save it as an H.264 MP4 file and import that.";
    found({});
    await expect(convert().converting).rejects.toThrow(nothing);
    ffmpeg.readFile.mockRejectedValue(new Error("FS error"));
    await expect(convert().converting).rejects.toThrow(nothing);
    expect(ffmpeg.exec).not.toHaveBeenCalled();
  });

  it("is one of which nothing can be made that plays", async () => {
    await expect(convert(() => false).converting).rejects.toThrow(useless);
    expect(ffmpeg.exec).toHaveBeenCalledTimes(3);
    // Nothing would be different the second time.
    found(podcast());
    ffmpeg.exec.mockClear();
    await expect(convert(() => false).converting).rejects.toThrow(useless);
    expect(ffmpeg.exec).toHaveBeenCalledOnce();
    ffmpeg.exec.mockImplementation(async () => {
      tell("log", { message: "Error while decoding stream #0:0" });
      return 1;
    });
    await expect(convert().converting).rejects.toMatchObject({
      message: useless,
      cause: { message: "Error while decoding stream #0:0" },
    });
  });

  it("is any of them without the converter", async () => {
    ffmpeg.load.mockRejectedValue(new Error("failed to import"));
    await expect(convert().converting).rejects.toThrow(
      "The converter for this file could not load. Check your connection and try again. MP4 files with H.264 need none.",
    );
    expect(ffmpeg.load).toHaveBeenCalledOnce();
  });

  it("is not tried again where there is no room for it", async () => {
    found(answer({ codec_name: "mjpeg" }));
    const full = new NoRoomError("This browser has no room left.");
    vi.mocked(encoder.finish).mockRejectedValueOnce(full);
    await expect(convert().converting).rejects.toBe(full);
    expect(ffmpeg.exec).toHaveBeenCalledOnce();
  });

  it("is not tried again if somebody has given up", async () => {
    const controller = new AbortController();
    ffmpeg.exec.mockImplementationOnce(async () => {
      controller.abort();
      return 1;
    });
    await expect(
      convert(() => true, controller).converting,
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(ffmpeg.exec).toHaveBeenCalledOnce();
    // Also if it was ready by then.
    const other = new AbortController();
    const works = vi.fn(() => {
      other.abort();
      return false;
    });
    await expect(convert(works, other).converting).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(works).toHaveBeenCalledOnce();
  });
});
