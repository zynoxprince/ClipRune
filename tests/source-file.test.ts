import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MkvOutputFormat,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectSchema } from "../src/lib/project-schema";

const inspectMedia = vi.hoisted(() => vi.fn());
const readArtwork = vi.hoisted(() => vi.fn());
const convertSource = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/media", () => ({ inspectMedia }));
vi.mock("../src/lib/picture-file", () => ({ readArtwork }));
vi.mock("../src/lib/convert-source", () => ({ convertSource }));

import { withMp3Chapters } from "../src/lib/mp3-chapters";
import {
  importedProject,
  projectFrom,
  readSourceFile,
} from "../src/lib/source-file";
import type { convertSource as Convert } from "../src/lib/convert-source";
import type { lookAt as Look } from "../src/lib/playable";
import { isFragmented } from "../src/lib/mp4-boxes";
import { makeMedia } from "./helpers/media-files";

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const u32 = (value: number) =>
  [24, 16, 8, 0].map((shift) => (value >>> shift) & 255);
/** A size in a tag, of which no byte may look like the start of a frame. */
const safe32 = (value: number) =>
  [21, 14, 7, 0].map((shift) => (value >>> shift) & 127);
const tagFrame = (name: string, body: number[]) => [
  ...ascii(name),
  ...u32(body.length),
  0,
  0,
  ...body,
];
const picture = (kind: number, data: number[]) =>
  tagFrame("APIC", [0, ...ascii("image/png"), 0, kind, 0, ...data]);
function tags(...frames: number[][]) {
  const body = frames.flat();
  return [...ascii("ID3"), 3, 0, 0, ...safe32(body.length), ...body];
}

const FRAMES = 100;
const SECONDS = (FRAMES * 1152) / 44_100;
/** An MP3 of silence in which every frame can be told from the next. */
function mp3(...tagged: number[]) {
  const frames = Array.from({ length: FRAMES }, (_, index) => {
    const frame = new Uint8Array(417);
    frame.set([0xff, 0xfb, 0x90, 0]);
    frame[416] = index;
    return frame;
  });
  return new Blob([new Uint8Array(tagged), ...frames], { type: "audio/mpeg" });
}
async function packetsOf(blob: Blob) {
  const input = new Input({
    source: new BlobSource(blob),
    formats: ALL_FORMATS,
  });
  const track = await input.getPrimaryAudioTrack();
  const packets: EncodedPacket[] = [];
  for await (const packet of new EncodedPacketSink(track!).packets())
    packets.push(packet);
  return { packets, codec: await track!.getCodec() };
}
/** A film whose picture is in a format of its own. */
async function film(type = "video/mp4") {
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target,
  });
  const video = new EncodedVideoPacketSource("vp9");
  output.addVideoTrack(video, { frameRate: 10 });
  await output.start();
  for (let i = 0; i < 10; i++)
    await video.add(
      new EncodedPacket(new Uint8Array(50).fill(i), "key", i / 10, 0.1),
      {
        decoderConfig: {
          codec: "vp09.00.10.08",
          codedWidth: 320,
          codedHeight: 180,
        },
      },
    );
  await output.finalize();
  return new Blob([target.buffer!], { type });
}

const sound = (duration: number) => ({ duration, width: 0, height: 0 });
beforeEach(() => {
  convertSource.mockReset().mockRejectedValue(new Error("Nothing helps."));
  inspectMedia.mockReset().mockResolvedValue(sound(SECONDS));
  readArtwork.mockReset().mockResolvedValue({
    artwork: "data:image/jpeg;base64,AAAA",
    width: 900,
    height: 600,
  });
});

describe("opening a file", () => {
  it("leaves a video alone that this browser can play", async () => {
    const seen = { duration: 12, width: 640, height: 360 };
    inspectMedia.mockResolvedValue(seen);
    const file = new Blob(["whatever is in it"]);
    const source = await readSourceFile(file);
    expect(source).toEqual({ media: file, ...seen });
    expect(source.media).toBe(file);
  });

  it("finds the chapters that somebody has put into it", async () => {
    const chapters = [
      { time: 0, title: "Hello" },
      { time: 1.25, title: "Rent" },
    ];
    // Where every moment is exact, a file may be another one.
    const file = await withMp3Chapters(mp3(), chapters, SECONDS);
    const source = await readSourceFile(file);
    expect(source.chapters).toEqual(chapters);
    expect(source.media).not.toBe(file);
    expect(await readSourceFile(mp3())).not.toHaveProperty("chapters");
    // Those of a longer version are about nothing that is in here.
    const cut = [...chapters, { time: SECONDS + 4, title: "Goodbye" }];
    const shorter = await withMp3Chapters(mp3(), cut, SECONDS + 9);
    expect((await readSourceFile(shorter)).chapters).toEqual(chapters);
  });

  it("does without chapters where nothing can read them", async () => {
    const chapters = [
      { time: 0, title: "Hello" },
      { time: 1.25, title: "Rent" },
    ];
    const file = await withMp3Chapters(mp3(), chapters, SECONDS);
    vi.resetModules();
    vi.doMock("../src/lib/file-chapters", () => {
      throw new Error("There is no connection.");
    });
    try {
      const { readSourceFile } = await import("../src/lib/source-file");
      const source = await readSourceFile(file);
      expect(source).toMatchObject({ duration: SECONDS, audioOnly: true });
      expect(source).not.toHaveProperty("chapters");
    } finally {
      vi.doUnmock("../src/lib/file-chapters");
    }
  });

  it("makes every moment of an MP3 exact, without touching its sound", async () => {
    const file = mp3();
    // Browsers guess from the size of the file, and guess wrong.
    inspectMedia.mockResolvedValueOnce(sound(3.1));
    const source = await readSourceFile(file);
    expect(source).toMatchObject({
      duration: SECONDS,
      audioOnly: true,
      width: 1080,
      height: 1080,
    });
    expect(source.media).not.toBe(file);
    expect(inspectMedia).toHaveBeenLastCalledWith(source.media);
    const [before, after] = await Promise.all(
      [file, source.media].map(packetsOf),
    );
    expect(after.codec).toBe("mp3");
    expect(after.packets).toHaveLength(FRAMES);
    after.packets.forEach(({ data, timestamp }, index) => {
      expect(data).toEqual(before.packets[index].data);
      expect(timestamp).toBeCloseTo((index * 1152) / 44_100, 4);
    });
  });

  it("reads the title and the cover of a podcast", async () => {
    const file = mp3(
      ...tags(
        tagFrame("TIT2", [0, ...ascii(" Ep. 12: Night people ")]),
        picture(4, [1, 1, 1]),
        picture(3, [7, 8, 9]),
      ),
    );
    expect(await readSourceFile(file)).toMatchObject({
      title: "Ep. 12: Night people",
      artwork: "data:image/jpeg;base64,AAAA",
      width: 900,
      height: 600,
    });
    const [cover] = readArtwork.mock.calls[0] as [Blob];
    expect(cover.type).toBe("image/png");
    expect([...new Uint8Array(await cover.arrayBuffer())]).toEqual([7, 8, 9]);
    expect(readArtwork).toHaveBeenCalledOnce();
  });

  it("takes a podcast whose cover cannot be read", async () => {
    readArtwork.mockRejectedValue(new Error("Broken"));
    const source = await readSourceFile(mp3(...tags(picture(3, [1]))));
    expect(source.artwork).toBeUndefined();
    expect(source).toMatchObject({ audioOnly: true, width: 1080 });
  });

  it("keeps a recording as it is where that is all there is", async () => {
    const file = mp3();
    inspectMedia.mockImplementation(async (media: Blob) => {
      if (media === file) return sound(SECONDS);
      throw new Error("This browser cannot play the new file.");
    });
    expect((await readSourceFile(file)).media).toBe(file);
    // Not even a container that anybody knows, but the browser plays it.
    inspectMedia.mockReset().mockResolvedValue(sound(4));
    const strange = new Blob(["something else"]);
    expect(await readSourceFile(strange)).toMatchObject({
      media: strange,
      duration: 4,
      audioOnly: true,
    });
  });

  it("does not take a video for a podcast because its picture is unknown", async () => {
    inspectMedia.mockResolvedValue(sound(1));
    await expect(readSourceFile(await film())).rejects.toThrow(
      /sound of this video, but not its picture/,
    );
    // Some podcasts have a picture for each chapter.
    expect(await readSourceFile(await film("audio/mp4"))).toMatchObject({
      audioOnly: true,
    });
  });

  it("needs to know how long a file is", async () => {
    inspectMedia.mockResolvedValue(sound(Infinity));
    await expect(readSourceFile(mp3())).rejects.toThrow(/how long it is/);
    inspectMedia.mockResolvedValue({ ...sound(0), width: 320, height: 180 });
    await expect(readSourceFile(await film())).rejects.toThrow(
      /how long it is/,
    );
  });

  it("finds that out for videos that do not say it", async () => {
    const file = await film();
    inspectMedia
      .mockResolvedValueOnce({ duration: Infinity, width: 320, height: 180 })
      .mockResolvedValueOnce({ duration: 1, width: 320, height: 180 });
    const source = await readSourceFile(file);
    expect(source).toMatchObject({ duration: 1, width: 320, height: 180 });
    expect(source.audioOnly).toBeUndefined();
    expect(source.media).not.toBe(file);
  });

  it("passes on why a file cannot be played", async () => {
    inspectMedia.mockRejectedValue(new Error("Your browser cannot read this."));
    await expect(readSourceFile(new Blob(["?"]))).rejects.toThrow(
      "Your browser cannot read this.",
    );
  });
});

describe("opening a file that this browser cannot read", () => {
  const seen = { duration: 1, width: 64, height: 36 };
  const reason = new Error("Your browser cannot read this.");
  const mp4 = new Mp4OutputFormat();
  const both = { picture: "avc", sound: "aac" } as const;
  /** Opens it for somebody who can wait. */
  function open(file: Blob, controller = new AbortController()) {
    const onProgress = vi.fn();
    const { signal } = controller;
    return { onProgress, source: readSourceFile(file, { signal, onProgress }) };
  }
  /** Whatever is converted turns into this. */
  const makes = (media: Blob) =>
    convertSource.mockImplementation((async (_, { works }) => {
      await works(media);
      return { media, chapters: [] };
    }) satisfies typeof Convert);
  /** Only this one can be played here. */
  const plays = (...files: [Blob, object][]) =>
    inspectMedia.mockImplementation(async (media: Blob) => {
      const known = files.find(([file]) => file === media);
      if (known) return known[1];
      throw reason;
    });

  it("converts it on this device", async () => {
    const file = new Blob(["RIFF....AVI "]);
    const media = await makeMedia(mp4, both);
    const chapters = [
      { time: 0, title: "Hello" },
      { time: 7.5, title: "Rent" },
      { time: 20, title: "Never reached" },
    ];
    const long = { ...seen, duration: 20 };
    plays([media, long]);
    convertSource.mockImplementation((async (from, { works, ...waiting }) => {
      expect(from).toBe(file);
      expect(await works(file)).toBe(false);
      waiting.onProgress(0.5);
      expect(await works(media)).toBe(true);
      return { media, chapters };
    }) satisfies typeof Convert);
    const { source, onProgress } = open(file);
    expect(await source).toEqual({
      ...{ media, ...long },
      chapters: chapters.slice(0, 2),
    });
    // Whoever waits hears about it as soon as it is clear.
    expect(onProgress.mock.calls).toEqual([[0], [0.5]]);
  });

  it("keeps the title and the picture of a recording", async () => {
    const media = await makeMedia(mp4, { sound: "aac", title: " Night owls " });
    plays([media, sound(1)]);
    convertSource.mockImplementation((async (_, { works }) => {
      await works(media);
      return { media, chapters: [{ time: 0, title: "All of it" }] };
    }) satisfies typeof Convert);
    const source = await open(new Blob(["wma"])).source;
    expect(source).toMatchObject({
      ...{ media, duration: 1, audioOnly: true, title: "Night owls" },
      ...{ width: 1080, height: 1080 },
    });
    expect(source).not.toHaveProperty("chapters");
  });

  it("does not convert what can be read already", async () => {
    const film = await makeMedia(mp4, both);
    plays([film, seen]);
    const { source, onProgress } = open(film);
    expect((await source).media).toBe(film);
    expect(onProgress).not.toHaveBeenCalled();
    expect(convertSource).not.toHaveBeenCalled();
  });

  it("does not let a video become silent without a word", async () => {
    const film = await makeMedia(mp4, { picture: "avc", sound: "ac3" });
    const media = await makeMedia(mp4, both);
    plays([film, seen], [media, seen]);
    // Where nobody can wait, a picture is better than nothing.
    expect((await readSourceFile(film)).media).toBe(film);
    expect(convertSource).not.toHaveBeenCalled();
    convertSource.mockRejectedValue(new Error("Save it as something else."));
    await expect(open(film).source).rejects.toThrow("Save it as something");
    convertSource.mockImplementation((async (_, { works }) => {
      expect(await works(film)).toBe(false);
      expect(await works(media)).toBe(true);
      return { media, chapters: [] };
    }) satisfies typeof Convert);
    expect((await open(film).source).media).toBe(media);
  });

  it("converts a file only once, whoever asks for it", async () => {
    const film = new Blob(["RIFF....AVI "]);
    const media = await makeMedia(mp4, both);
    plays([media, seen]);
    makes(media);
    const source = await open(film).source;
    expect(source.media).toBe(media);
    const { source: again, onProgress } = open(film);
    expect(await again).toBe(source);
    expect(await readSourceFile(film)).toBe(source);
    expect(onProgress).not.toHaveBeenCalled();
    expect(convertSource).toHaveBeenCalledOnce();
    // The same bytes may be another file.
    await open(new Blob([film])).source;
    expect(convertSource).toHaveBeenCalledTimes(2);
  });

  it("asks whether it is too long before anybody waits for it", async () => {
    const film = await makeMedia(mp4, both);
    const media = await makeMedia(mp4, both);
    plays([film, seen], [media, seen]);
    const tooLong = new Error("That is too long.");
    const check = vi.fn((seconds: number) => {
      if (seconds > 1) throw tooLong;
    });
    const { signal } = new AbortController();
    const waiting = { signal, onProgress: vi.fn(), check };
    // What can be read already says so itself.
    expect((await readSourceFile(film, waiting)).media).toBe(film);
    expect(check.mock.calls).toEqual([[1]]);
    plays([film, { ...seen, duration: 20 }]);
    await expect(readSourceFile(film, waiting)).rejects.toBe(tooLong);
    // Whoever converts it is the first to know.
    const old = new Blob(["RIFF....AVI "]);
    plays([media, seen]);
    convertSource.mockImplementation((async (_, { check }) => {
      check!(20);
      throw new Error("Nobody wants to have this.");
    }) satisfies typeof Convert);
    await expect(readSourceFile(old, waiting)).rejects.toBe(tooLong);
    // One that is remembered can be too long for the next one.
    makes(media);
    await readSourceFile(old, { signal, onProgress: vi.fn() });
    check.mockImplementation(() => {
      throw tooLong;
    });
    await expect(readSourceFile(old, waiting)).rejects.toBe(tooLong);
  });

  it("tries first whether another kind of file is enough", async () => {
    const mkv = await makeMedia(new MkvOutputFormat(), both);
    inspectMedia.mockImplementation(async ({ type }: Blob) => {
      if (type === "video/mp4") return seen;
      throw reason;
    });
    const { source, onProgress } = open(mkv);
    const { media } = await source;
    expect(media.type).toBe("video/mp4");
    expect(onProgress).toHaveBeenCalled();
    expect(convertSource).not.toHaveBeenCalled();
    // It is not always.
    const other = await makeMedia(new MkvOutputFormat(), both);
    inspectMedia.mockRejectedValue(reason);
    await expect(open(other).source).rejects.toThrow("Nothing helps.");
    await expect(readSourceFile(other)).rejects.toBe(reason);
    expect(convertSource).toHaveBeenCalledOnce();
  });

  it("does not take a broken sound for a good one", async () => {
    const film = await makeMedia(mp4, both);
    const media = new Blob(["converted"]);
    // It only plays once it is in another kind of file, but without its sound.
    const lookAt = vi.fn<typeof Look>(async (_, file) => ({
      ...{ seen, isFilm: true, hasIndex: true, canMove: true },
      ...{ plays: file !== film, isGood: file === media },
    }));
    makes(media);
    vi.resetModules();
    vi.doMock("../src/lib/playable", () => ({ lookAt }));
    try {
      const { readSourceFile } = await import("../src/lib/source-file");
      // Where nobody can wait, a picture is better than nothing.
      const moved = (await readSourceFile(film)).media;
      expect(moved).not.toBe(film);
      expect(moved.type).toBe("video/mp4");
      expect(convertSource).not.toHaveBeenCalled();
      const { signal } = new AbortController();
      const waiting = { signal, onProgress: vi.fn() };
      expect((await readSourceFile(film, waiting)).media).toBe(media);
    } finally {
      vi.doUnmock("../src/lib/playable");
      vi.resetModules();
      // Vitest only gets to that with the next import, if it is alone.
      await import("../src/lib/chapters");
    }
  });

  it("lets a player have it if nothing else understands it", async () => {
    const strange = new Blob(["FORM....AIFF"]);
    plays([strange, sound(4)]);
    const { source } = open(strange);
    expect(await source).toMatchObject({ media: strange, duration: 4 });
    expect(convertSource).toHaveBeenCalledOnce();
    // Nobody wants to have it any more.
    const controller = new AbortController();
    convertSource.mockImplementation(async () => {
      controller.abort();
      throw new Error("Stopped");
    });
    await expect(open(strange, controller).source).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("makes every moment of a stream exact", async () => {
    const pieces = new Mp4OutputFormat({ fastStart: "fragmented" });
    const stream = await makeMedia(pieces, both);
    inspectMedia.mockResolvedValue(seen);
    const { media } = await readSourceFile(stream);
    expect([await isFragmented(stream), await isFragmented(media)]).toEqual([
      ...[true, false],
    ]);
    // It is good enough if there is no better one.
    plays([stream, seen]);
    expect((await open(stream).source).media).toBe(stream);
    expect(convertSource).not.toHaveBeenCalled();
  });
});

describe("a project for a file", () => {
  const names = { name: "Night people", fileName: "show.mp3" };
  it("is the same as ever for a video", () => {
    const project = projectFrom(
      { duration: 12, width: 640, height: 360 },
      { ...names, fileName: "talk.mp4" },
    );
    expect(project).toMatchObject({ width: 640, fileName: "talk.mp4" });
    for (const key of ["audioOnly", "artwork", "frameMode", "chapters"])
      expect(project).not.toHaveProperty(key);
  });

  it("begins with the chapters of its file", () => {
    const chapters = Array.from({ length: 600 }, (_, index) => ({
      time: index,
      title: `Nr. ${index}`,
    }));
    const project = projectFrom(
      { duration: 900, width: 640, height: 360, chapters },
      names,
    );
    expect(project.chapters).toHaveLength(500);
    expect(project.chapters![7]).toEqual({
      ...{ id: expect.any(String), time: 7, title: "Nr. 7" },
    });
    expect(projectSchema.safeParse(project).success).toBe(true);
  });

  it("shows the cover of a recording as a card", () => {
    const artwork = "data:image/jpeg;base64,AAAA";
    const source = { duration: 60, width: 900, height: 600, audioOnly: true };
    const project = projectFrom({ ...source, artwork }, names);
    expect(project).toMatchObject({ frameMode: "card", artwork, ...source });
    expect(projectSchema.safeParse(project).data).toEqual(project);
    expect(projectFrom(source, names)).not.toHaveProperty("artwork");
  });

  it("has a name that fits, however long a title is", () => {
    const source = { duration: 60, width: 1080, height: 1080 };
    const project = projectFrom(source, { ...names, name: "x".repeat(900) });
    expect(projectSchema.safeParse(project).success).toBe(true);
  });
});

describe("a project for a file from somewhere else", () => {
  const source = { duration: 60, width: 1920, height: 1080 };

  it("is called like it, or like it says", () => {
    const talk = importedProject(source, "My talk. Part 2.final.mp4");
    expect(talk).toMatchObject({
      name: "My talk. Part 2.final",
      fileName: "My talk. Part 2.final.mp4",
    });
    for (const key of ["screenOnly", "frameMode", "title"])
      expect(talk).not.toHaveProperty(key);
    const show = { ...source, audioOnly: true, title: "Night people" };
    const podcast = importedProject(show, "episode-7.mp3");
    expect(podcast).toMatchObject({ name: "Night people", audioOnly: true });
    expect(podcast).not.toHaveProperty("title");
  });

  it("leaves nothing out of a recorded screen", () => {
    const name = "Screen Recording 2026-12-20 at 10.15.42.mov";
    const project = importedProject(source, name);
    expect(project).toMatchObject({
      screenOnly: true,
      ...{ frameMode: "fit", frameBackground: "blur" },
    });
    expect(projectSchema.safeParse(project).data).toEqual(project);
    // The sound of one is nothing to look at.
    const sound = importedProject({ ...source, audioOnly: true }, name);
    expect(sound).not.toHaveProperty("screenOnly");
    expect(sound.frameMode).toBe("card");
  });
});
