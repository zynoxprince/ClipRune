import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { describe, expect, it } from "vitest";
import {
  ascii,
  boxAt,
  boxesIn,
  boxesOf,
  joined,
  makeBox,
  u16,
  u32,
} from "../src/lib/mp4-boxes";
import { mp4Chapters, withMp4Chapters } from "../src/lib/mp4-chapters";

const marks = [
  { time: 0, title: "Intro" },
  // A thousand times that is a little less than 1001 for a computer.
  { time: 1.001, title: "Hello" },
  { time: 25.38, title: "¿Qué hacer? “So” 🔥" },
  { time: 66.541, title: "さようなら" },
];
const RATE = 48_000;
/** A real M4A, whose packets say which of them they are. */
async function sound(seconds: number, fastStart: "in-memory" | false) {
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart }),
    target: new BufferTarget(),
  });
  const source = new EncodedAudioPacketSource("aac");
  output.addAudioTrack(source);
  output.setMetadataTags({ title: "Night people" });
  await output.start();
  const length = 1024 / RATE;
  for (let index = 0; index * length < seconds; index++)
    await source.add(
      new EncodedPacket(
        new Uint8Array(20 + (index % 7)).fill(index),
        "key",
        index * length,
        length,
      ),
      {
        decoderConfig: {
          codec: "mp4a.40.2",
          sampleRate: RATE,
          numberOfChannels: 2,
          description: new Uint8Array([0x11, 0x90]),
        },
      },
    );
  await output.finalize();
  return new Blob([output.target.buffer!], { type: "audio/mp4" });
}
async function heardIn(file: Blob) {
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  const track = (await input.getPrimaryAudioTrack())!;
  const packets = [];
  for await (const { timestamp, data } of new EncodedPacketSink(
    track,
  ).packets())
    packets.push([timestamp, [...data]]);
  const { title } = await input.getMetadataTags();
  return { packets, title, duration: await input.computeDuration() };
}
/** The same file, as if some of its boxes were something unknown. */
async function without(file: Blob, name: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const at = bytes.findIndex((_, index) =>
    ascii(name).every((letter, i) => bytes[index + i] === letter),
  );
  expect(at).toBeGreaterThan(0);
  bytes.set(ascii("none"), at);
  return new Blob([bytes]);
}

describe("chapters of an MP4 or M4A", () => {
  it("are read as they were written, next to the same sound", async () => {
    const plain = await sound(100, "in-memory");
    const file = await withMp4Chapters(plain, marks, 100);
    expect(file.type).toBe("audio/mp4");
    expect(await mp4Chapters(file)).toEqual(marks);
    expect(await mp4Chapters(plain)).toEqual([]);
    const { packets } = await heardIn(plain);
    expect(packets.length).toBeGreaterThan(4000);
    expect(await heardIn(file)).toEqual({
      ...{ packets, title: "Night people" },
      duration: expect.closeTo(100, 1),
    });
  });

  it("are there in both ways that programs look for", async () => {
    const file = await withMp4Chapters(await sound(90, "in-memory"), marks, 90);
    // A track of titles, which the sound refers to, and a list.
    expect(await mp4Chapters(await without(file, "chpl"))).toEqual(marks);
    expect(await mp4Chapters(await without(file, "chap"))).toEqual(marks);
    const neither = await without(await without(file, "chap"), "chpl");
    expect(await mp4Chapters(neither)).toEqual([]);
  });

  it("are in a track of their own that nobody sees", async () => {
    const plain = await sound(30, "in-memory");
    /** What the head of the movie and those of its tracks say. */
    const heads = async (file: Blob) => {
      const index = (await boxesOf(file)).find(({ type }) => type === "moov")!;
      const view = new DataView(await file.arrayBuffer());
      const head = boxAt(view, index, "mvhd")!;
      return {
        length: view.getUint32(head.body + 16),
        next: view.getUint32(head.end - 4),
        tracks: boxesIn(view, index)
          .filter(({ type }) => type === "trak")
          .map((track) => {
            const { body } = boxAt(view, track, "tkhd")!;
            const [flags, id, length] = [0, 12, 20].map((at) =>
              view.getUint32(body + at),
            );
            return { flags, id, length };
          }),
      };
    };
    const before = await heads(plain);
    const { length, next, tracks } = await heads(
      await withMp4Chapters(plain, marks, 30),
    );
    expect(before).toMatchObject({ next: 2, tracks: [{ id: 1 }] });
    expect(length).toBe(before.length);
    expect(next).toBe(3);
    // Players would show the titles like subtitles if it was switched on.
    expect(tracks).toEqual([...before.tracks, { flags: 2, id: 2, length }]);
  });

  it("know how long a movie is that needs larger numbers for that", async () => {
    const head = joined(
      u32(0x01000000, 0, 0, 0, 0, 1000, 7, 5),
      new Uint8Array(76),
      u32(2),
    );
    const file = new Blob([
      makeBox("moov", makeBox("mvhd", head), makeBox("trak")),
      makeBox("mdat"),
    ]);
    const marked = await withMp4Chapters(file, marks, 30);
    const view = new DataView(await marked.arrayBuffer());
    const [index] = await boxesOf(marked);
    const [, track] = boxesIn(view, index).filter(
      ({ type }) => type === "trak",
    );
    const { body } = boxAt(view, track, "tkhd")!;
    // A track with small numbers takes what fits.
    expect(view.getUint32(body + 20)).toBe(5);
    expect(await mp4Chapters(marked)).toEqual(marks);
  });

  it("can be more than fit into the list, with longer titles", async () => {
    const many = Array.from({ length: 300 }, (_, index) => ({
      time: index / 10,
      title: `${index} ${"ü".repeat(150)}`,
    }));
    const file = await withMp4Chapters(await sound(31, "in-memory"), many, 31);
    expect(await mp4Chapters(file)).toEqual(many);
    const listed = await mp4Chapters(await without(file, "chap"));
    expect(listed).toHaveLength(255);
    // 255 bytes, which never end in the middle of a letter.
    expect(listed[10]).toEqual({ time: 1, title: `10 ${"ü".repeat(126)}` });
  });

  it("are left out where a file has another structure", async () => {
    const plain = await sound(1, "in-memory");
    expect(await withMp4Chapters(plain, [], 1)).toBe(plain);
    const atEnd = await sound(1, false);
    expect(await withMp4Chapters(atEnd, marks, 1)).toBe(atEnd);
    const twice = await withMp4Chapters(plain, marks, 1);
    expect(await withMp4Chapters(twice, marks, 1)).toBe(twice);
    const linked = new Blob([
      makeBox(
        "moov",
        makeBox("mvhd", new Uint8Array(100)),
        makeBox("trak", makeBox("tref")),
      ),
      makeBox("mdat"),
    ]);
    expect(await withMp4Chapters(linked, marks, 1)).toBe(linked);
    const nothing = new Blob([makeBox("ftyp", ascii("isom"))]);
    expect(await withMp4Chapters(nothing, marks, 1)).toBe(nothing);
    expect(await mp4Chapters(nothing)).toEqual([]);
  });

  describe("from other programs", () => {
    const utf8 = (text: string) => new TextEncoder().encode(text);
    const sample = (text: ArrayLike<number>) =>
      joined(u16(text.length), text, makeBox("encd", u32(0x100)));
    /** Pads all of them to one length, as some programs do. */
    const texts = [
      utf8("One"),
      [0xfe, 0xff, ...u16(0x4e8c)],
      [0xff, 0xfe, 0x09, 0x4e],
      utf8("Four"),
      utf8("Five"),
    ].map((text) => joined(sample(text), new Uint8Array(40)).slice(0, 40));

    const file = ({
      isLong = false,
      handler = "text",
      count = texts.length,
      perChunk = 2,
      list = [],
    }: {
      /** Whether numbers that can be large have 64 bits. */
      isLong?: boolean;
      handler?: string;
      count?: number;
      perChunk?: number;
      /** What the movie says about itself. */
      list?: ArrayLike<number>;
    } = {}) => {
      const long = (value: number) => (isLong ? u32(0, value) : u32(value));
      const version = u32(isLong ? 0x01000000 : 0);
      const track = (id: number, ...content: Uint8Array[]) =>
        makeBox(
          "trak",
          makeBox("tkhd", version, long(0), long(0), u32(id, 0), long(9)),
          ...content,
        );
      const ftyp = makeBox("ftyp", ascii("qt  "));
      // Two of them are in one piece, then there is something in between.
      const first = joined(texts[0], texts[1]);
      const second = joined(texts[2], texts[3]);
      const mdat = makeBox("mdat", first, new Uint8Array(9), second, [
        ...new Uint8Array(5),
        ...texts[4],
      ]);
      const from = ftyp.length + 8;
      const places = [from, from + 89, from + 174];
      const titles = track(
        7,
        makeBox(
          "mdia",
          makeBox("mdhd", version, long(0), long(0), u32(600), long(9)),
          makeBox("hdlr", u32(0), ascii("mhlr"), ascii(handler)),
          makeBox(
            "minf",
            makeBox(
              "stbl",
              // Two that take 10 seconds, then others that take 5.
              makeBox("stts", u32(0, 2, 2, 6000, 3, 3000)),
              makeBox("stsz", u32(0, 40, count)),
              makeBox("stsc", u32(0, 2, 1, perChunk, 1, 3, 1, 1)),
              isLong
                ? makeBox("co64", u32(0, 3), ...places.map(long))
                : makeBox("stco", u32(0, 3, ...places)),
            ),
          ),
        ),
      );
      const main = track(1, makeBox("tref", makeBox("chap", u32(9, 7))));
      // Pictures for the chapters, which nobody can read.
      const pictures = track(
        9,
        makeBox("mdia", makeBox("hdlr", u32(0, 0), ascii("vide"))),
      );
      return new Blob([
        ftyp,
        mdat,
        makeBox("moov", makeBox("mvhd", u32(0)), main, pictures, titles, list),
      ]);
    };
    const said = [
      { time: 0, title: "One" },
      { time: 10, title: "二" },
      { time: 20, title: "三" },
      { time: 25, title: "Four" },
      { time: 30, title: "Five" },
    ];

    it("are found wherever their titles are", async () => {
      expect(await mp4Chapters(file())).toEqual(said);
      expect(await mp4Chapters(file({ handler: "sbtl" }))).toEqual(said);
      expect(await mp4Chapters(file({ isLong: true }))).toEqual(said);
    });

    it("are no pictures or numbers", async () => {
      expect(await mp4Chapters(file({ handler: "meta" }))).toEqual([]);
    });

    it("end where the file does, however many it claims to have", async () => {
      const found = await mp4Chapters(file({ count: 0xffffffff }));
      expect(found.slice(0, 5)).toEqual(said);
      expect(found.length).toBeLessThanOrEqual(5);
      const many = file({ count: 0xffffffff, perChunk: 0xffffffff });
      expect((await mp4Chapters(many)).length).toBeLessThanOrEqual(500);
    });

    it("are not worth reading more than any index has", async () => {
      const list = makeBox("chpl", u32(0), [1], u32(0, 5e7), [1], ascii("A"));
      const index = (size: number) =>
        new Blob([
          makeBox(
            "moov",
            makeBox("udta", list),
            makeBox("free", new Uint8Array(size)),
          ),
        ]);
      expect(await mp4Chapters(index(1000))).toHaveLength(1);
      expect(await mp4Chapters(index(64 * 1024 * 1024))).toEqual([]);
    });

    it("are in the list if the track of titles is empty", async () => {
      const list = makeBox(
        "udta",
        makeBox("chpl", u32(0), [1], u32(0, 5e7), [1], ascii("A")),
      );
      const empty = await mp4Chapters(file({ count: 0, list }));
      expect(empty).toEqual([{ time: 5, title: "A" }]);
      expect(await mp4Chapters(file({ list }))).toEqual(said);
    });

    it("are no longer than anybody writes them", async () => {
      const long = "a".repeat(50_000);
      const title = (
        await mp4Chapters(
          await withMp4Chapters(
            await sound(3, "in-memory"),
            [{ time: 0, title: long }],
            3,
          ),
        )
      )[0].title;
      expect(title.length).toBeLessThan(5000);
      expect(long.startsWith(title)).toBe(true);
    });

    it("are in a list without a track, in either version of it", async () => {
      const row = (seconds: number, title: string) =>
        joined(u32(0, seconds * 1e7), [title.length], ascii(title));
      const rows = [row(0, "A"), row(12.5, "B")];
      const list = (...head: number[]) =>
        new Blob([
          makeBox(
            "moov",
            makeBox("udta", makeBox("chpl", head, [2], ...rows), u32(0)),
          ),
        ]);
      const expected = [
        { time: 0, title: "A" },
        { time: 12.5, title: "B" },
      ];
      expect(await mp4Chapters(list(...u32(0x01000000, 0)))).toEqual(expected);
      expect(await mp4Chapters(list(...u32(0)))).toEqual(expected);
      // Two rows are there, and it says that there are three.
      const [udta] = [makeBox("chpl", u32(0), [3], ...rows)];
      const broken = new Blob([
        makeBox("moov", makeBox("udta", udta), makeBox("free", ascii("trash"))),
        makeBox("free", new Uint8Array(500)),
      ]);
      await expect(mp4Chapters(broken)).rejects.toThrow("not whole");
    });
  });
});
