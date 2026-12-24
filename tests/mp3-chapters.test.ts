import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import { describe, expect, it } from "vitest";
import { mp3Chapters, withMp3Chapters } from "../src/lib/mp3-chapters";
import { ascii, joined, u16, u32 } from "../src/lib/mp4-boxes";

const marks = [
  { time: 0, title: "Intro" },
  // A thousand times that is a little less than 1001 for a computer.
  { time: 1.001, title: "Café" },
  { time: 25.38, title: "¿Qué hacer? “So” 🔥" },
  { time: 66.541, title: "さようなら" },
];
/** Bytes of a sound, with a frame that players recognize. */
const heard = joined(
  ...Array.from({ length: 8 }, () =>
    joined([0xff, 0xfb, 0x94, 0xc4], new Uint8Array(380)),
  ),
);
const safe = (size: number) =>
  [21, 14, 7, 0].map((shift) => (size >>> shift) & 127);
type Bytes = ArrayLike<number>;
const tag = (
  frames: readonly Bytes[],
  { version = 3, flags = 0, head = [] as Bytes } = {},
) => {
  const all = joined(head, ...frames);
  return joined(
    ascii("ID3"),
    [version, 0, flags],
    safe(all.length),
    all,
    heard,
  );
};
const frame = (name: string, ...content: Bytes[]) => {
  const body = joined(...content);
  return joined(ascii(name), u32(body.length), u16(0), body);
};
const chapter = (seconds: number, ...content: Bytes[]) =>
  frame(
    "CHAP",
    [...ascii("x"), 0],
    u32(seconds * 1000, 0, 0xffffffff, 0xffffffff),
    ...content,
  );
const read = (bytes: Uint8Array<ArrayBuffer>) => mp3Chapters(new Blob([bytes]));

describe("chapters of an MP3", () => {
  const titled = tag([frame("TIT2", [0], ascii("Night people"))]);

  it("are read as they were written, next to what was there", async () => {
    const plain = new Blob([titled], { type: "audio/mpeg" });
    const file = await withMp3Chapters(plain, marks, 90);
    expect(file.type).toBe("audio/mpeg");
    expect(await mp3Chapters(file)).toEqual(marks);
    expect(await mp3Chapters(plain)).toEqual([]);
    const input = new Input({
      source: new BlobSource(file),
      formats: ALL_FORMATS,
    });
    expect((await input.getMetadataTags()).title).toBe("Night people");
    // Not a single byte of the sound is another one.
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect(bytes.subarray(-heard.length)).toEqual(heard);
    const size = file.size - heard.length - 10;
    expect([...bytes.subarray(6, 10)]).toEqual(safe(size));
  });

  it("have a table of contents, and an end", async () => {
    const file = await withMp3Chapters(new Blob([titled]), marks, 90);
    const bytes = Buffer.from(await file.arrayBuffer());
    const toc = bytes.indexOf("CTOC");
    const content = bytes.subarray(toc + 10, toc + 10 + 22);
    expect(content.toString("latin1")).toBe(
      "toc\0\x03\x04ch0\0ch1\0ch2\0ch3\0",
    );
    const ends = marks.map((_, index) => {
      const at = bytes.indexOf(`ch${index}\0`, bytes.indexOf("CHAP"));
      return bytes.readUInt32BE(at + 8);
    });
    expect(ends).toEqual([1001, 25_380, 66_541, 90_000]);
    // Plain letters for old programs, and Unicode for everything else.
    const kinds = ["ch0", "ch1"].map((name) => {
      const at = bytes.indexOf(name, bytes.indexOf("CHAP"));
      return bytes[bytes.indexOf("TIT2", at) + 10];
    });
    expect(kinds).toEqual([0, 1]);
  });

  it("come in front of a sound that has nothing there", async () => {
    const file = await withMp3Chapters(new Blob([heard]), marks, 90);
    expect(await mp3Chapters(file)).toEqual(marks);
    expect((await file.slice(-heard.length).bytes()).join()).toBe(heard.join());
  });

  it("can be more than fit into a table of contents", async () => {
    const many = Array.from({ length: 300 }, (_, index) => ({
      time: index / 10,
      title: `Nr. ${index}`,
    }));
    const file = await withMp3Chapters(new Blob([titled]), many, 31);
    expect(await mp3Chapters(file)).toEqual(many);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(bytes[bytes.indexOf("CTOC") + 10 + 5]).toBe(255);
  });

  it("are left out where there are none, or a tag is unusual", async () => {
    const plain = new Blob([titled]);
    expect(await withMp3Chapters(plain, [], 90)).toBe(plain);
    for (const other of [tag([], { version: 4 }), tag([], { flags: 0x80 })]) {
      const file = new Blob([other]);
      expect(await withMp3Chapters(file, marks, 90)).toBe(file);
    }
  });

  describe("from other programs", () => {
    it("have titles in every way of writing", async () => {
      const title = (...bytes: Bytes[]) => frame("TIT2", ...bytes);
      const found = await read(
        tag([
          // A cover is in front of them, and room for more behind.
          frame("APIC", new Uint8Array(3000).fill(7)),
          chapter(0, title([0], [0x43, 0x61, 0x66, 0xe9])),
          chapter(10, title([1, 0xff, 0xfe], [0x09, 0x4e, 0, 0])),
          chapter(20, title([1, 0xfe, 0xff], [0x4e, 0x0a])),
          chapter(30, title([2], [0x4e, 0x0a])),
          chapter(40, title([3], new TextEncoder().encode("上 "))),
          chapter(50, frame("WXXX", [0]), title([0], ascii("Link"))),
          chapter(60),
          new Uint8Array(200),
        ]),
      );
      expect(found.map(({ title }) => title)).toEqual([
        ...["Café", "三", "上", "上", "上", "Link", ""],
      ]);
      expect(found.map(({ time }) => time)).toEqual([
        ...[0, 10, 20, 30, 40, 50, 60],
      ]);
    });

    it("are read in the next version, too", async () => {
      const newer = (name: string, flags: number, ...content: Bytes[]) => {
        const body = joined(...content);
        return joined(ascii(name), safe(body.length), [0, flags], body);
      };
      const at = (seconds: number) => [
        ...[...ascii("x"), 0],
        ...u32(seconds * 1000, 0, 0xffffffff, 0xffffffff),
      ];
      const long = "a".repeat(200);
      const longer = "b".repeat(400);
      const title = (text: string) => newer("TIT2", 0, [3], ascii(text));
      // Bytes that look like sound are kept apart by a zero behind them.
      const apart = (bytes: Uint8Array) =>
        [...bytes].flatMap((byte) => (byte === 0xff ? [byte, 0] : [byte]));
      const content = joined(at(20), title("Apart"), [0, 0xff, 0, 0, 9]);
      const found = await read(
        tag(
          [
            newer("CHAP", 0, at(0), title(long)),
            newer("CHAP", 2, apart(content)),
            newer("CHAP", 3, safe(content.length), apart(content)),
            newer("CHAP", 8, at(5), title("Compressed")),
            // Some programs write sizes as in the version before.
            frame("CHAP", at(30), frame("TIT2", [3], ascii(longer))),
          ],
          // It says that all of them are, which each says for itself.
          { version: 4, flags: 0xc0, head: [...safe(6), 1, 0] },
        ),
      );
      expect(found).toEqual([
        { time: 0, title: long },
        { time: 20, title: "Apart" },
        { time: 20, title: "Apart" },
        { time: 30, title: longer },
      ]);
    });

    it("are read where all of the tag is kept apart from sound", async () => {
      const plain = joined(chapter(0, frame("TIT2", [0], [0x41, 0xff, 0x42])));
      const apart = [...plain].flatMap((byte) =>
        byte === 0xff ? [byte, 0] : [byte],
      );
      const found = await read(
        tag([apart], { flags: 0xc0, head: u32(6, 0, 0).slice(0, 10) }),
      );
      expect(found).toEqual([{ time: 0, title: "AÿB" }]);
    });

    it("are left out where nobody can read them", async () => {
      const compressed = chapter(0);
      compressed[9] = 0x80;
      const nowhere = frame(
        "CHAP",
        [...ascii("x"), 0],
        u32(0xffffffff, 0, 10, 20),
      );
      const nameless = frame("CHAP", new Uint8Array(40).fill(1));
      const cut = frame("CHAP", [...ascii("x"), 0, 0, 0]);
      const broken = [compressed, nowhere, nameless, cut];
      expect(await read(tag([...broken, chapter(7)]))).toEqual([
        { time: 7, title: "" },
      ]);
      const endless = tag([chapter(7)]);
      endless.set(safe(200_000_000), 6);
      expect(await read(endless)).toEqual([]);
      expect(await read(tag([chapter(7)], { version: 2 }))).toEqual([]);
      expect(await read(heard)).toEqual([]);
      expect(await read(new Uint8Array(0))).toEqual([]);
    });
  });
});
