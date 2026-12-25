import { Mp4OutputFormat } from "mediabunny";
import { describe, expect, it } from "vitest";
import { ascii, makeBox, u32 } from "../src/lib/mp4-boxes";
import { editsOf } from "../src/lib/mp4-edits";
import { withEdits, type Part } from "./helpers/edits";
import { makeMedia } from "./helpers/media-files";
import { wavOf } from "./helpers/wav";

const FILM = 600;
const OWN = 48_000;
const NOTHING = 2 ** 32 - 1;
/** The end of a list in QuickTime. */
const zeros = u32(0);
const clock = (scale: number, length: number, isLong = false) =>
  isLong
    ? u32(1 << 24, 0, 0, 0, 0, scale, 0, length)
    : u32(0, 0, 0, scale, length);
type Options = {
  seconds?: number;
  parts?: readonly (Part | readonly [...Required<Part>, speed: number])[];
  isLong?: boolean;
  /** How many parts it says that there are. */
  count?: number;
};
/** A track of ten seconds, of which some parts are played. */
function track(
  kind: string,
  { seconds = 10, parts, isLong = false, count = parts?.length }: Options = {},
) {
  const rows = parts?.flatMap(([length, from, speed = 1]) => {
    const ticks = Math.round(length * FILM);
    const at = from === undefined ? NOTHING : Math.round(from * OWN);
    const rate = speed * 2 ** 16;
    return isLong
      ? u32(0, ticks, at === NOTHING ? NOTHING : 0, at, rate)
      : u32(ticks, at, rate);
  });
  const list = rows && [
    makeBox("edts", makeBox("elst", u32(isLong ? 1 << 24 : 0, count!), rows)),
  ];
  return makeBox(
    "trak",
    makeBox("tkhd", u32(0)),
    ...(list ?? []),
    makeBox(
      "mdia",
      makeBox("mdhd", clock(OWN, Math.round(seconds * OWN), isLong)),
      makeBox("hdlr", u32(0, 0), ascii(kind), u32(0, 0, 0)),
    ),
  );
}
const ask = (...tracks: Uint8Array<ArrayBuffer>[]) =>
  editsOf(
    new Blob([
      makeBox("ftyp", ascii("isom")),
      makeBox("mdat", new Uint8Array(100)),
      makeBox("moov", makeBox("mvhd", clock(FILM, 0)), ...tracks, zeros),
    ]),
  );
const played = (parts: Options["parts"], options: Options = {}) =>
  ask(track("vide"), track("soun", { ...options, parts })).then(
    ({ sound }) => sound,
  );

describe("what is played of a movie", () => {
  it("is everything, if nobody has cut anything", async () => {
    const all = { picture: "whole", sound: "whole" };
    expect(await ask(track("vide"), track("soun"))).toEqual(all);
    expect(await ask(track("vide"), track("soun", { seconds: 4 }))).toEqual(
      all,
    );
    expect(await ask()).toEqual(all);
    // It is also everything that is known about other files.
    for (const file of [
      new Blob([]),
      new Blob([makeBox("ftyp", ascii("isom"))]),
      new Blob([makeBox("moov")]),
      new Blob([
        makeBox(
          "moov",
          track("vide", {
            parts: [
              [1, 0],
              [1, 5],
            ],
          }),
        ),
      ]),
      wavOf([new Float32Array(80)], 8000),
      new Blob([new Uint8Array(100).fill(0x47)]),
    ])
      expect(await editsOf(file)).toEqual(all);
  });

  it("can begin later than the track, and later than the film", async () => {
    expect(await played([[10, 0]])).toBe("whole");
    // Encoders need a while, and somebody can cut off the beginning.
    expect(await played([[9.98, 0.02]])).toBe("whole");
    expect(await played([[3, 7]])).toBe("whole");
    // The microphone was a bit slower than the camera.
    expect(await played([[0.5], [9.5, 0.5]])).toBe("whole");
    // Nobody hears what an encoder has filled up at the end.
    expect(await played([[9.95, 0]])).toBe("whole");
    // Programs may round, or end a list with nothing.
    expect(await played([[10.05, 0]])).toBe("whole");
    expect(await played([[10, 0], [2]])).toBe("whole");
  });

  it("can be over before the track is", async () => {
    const parts = [[4, 0]] as const;
    const shorter = track("soun", { parts });
    expect(await ask(track("vide", { parts }), shorter)).toEqual({
      picture: "ended",
      sound: "ended",
    });
    expect(await ask(shorter)).toEqual({ picture: "whole", sound: "ended" });
    // Something of it is missing then, if the film goes on.
    expect(await ask(track("vide"), shorter)).toEqual({
      picture: "whole",
      sound: "cut",
    });
    expect(await ask(track("vide", { parts }), track("soun"))).toEqual({
      picture: "cut",
      sound: "whole",
    });
    // Both hardly ever end at the very same moment.
    const near = track("vide", { parts: [[4.05, 0]] });
    expect(await ask(near, shorter)).toEqual({
      picture: "ended",
      sound: "ended",
    });
    expect(await played([[1], [4, 3]])).toBe("cut");
    expect(await played([[1], [9, 0.5]])).toBe("ended");
  });

  it("can leave out something between its parts", async () => {
    expect(
      await played([
        [3, 0],
        [5, 5],
      ]),
    ).toBe("cut");
    // Or play it in another order.
    expect(
      await played([
        [5, 5],
        [5, 0],
      ]),
    ).toBe("cut");
    // Nobody should hear the third second, but time goes on.
    expect(await played([[2, 0], [1], [7, 3]])).toBe("cut");
    expect(await played([[10, 0, 0.5]])).toBe("cut");
    expect(await played([[10]])).toBe("cut");
    // It is still all of it if they follow each other, whatever is rounded.
    const third = 10 / 3;
    expect(
      await played([
        [third, 0],
        [third, third + 0.005],
        [third, 2 * third],
      ]),
    ).toBe("whole");
    // Many small gaps are as bad as a large one.
    const many = Array.from(
      { length: 20 },
      (_, i) => [0.4, i * 0.408] as const,
    );
    expect(await played(many)).toBe("cut");
  });

  it("is everything while a movie is still being recorded", async () => {
    // It does not know yet how long it gets.
    expect(await played([[0, 0.02]], { seconds: 0 })).toBe("whole");
    expect(await played([[0, 0.02]])).toBe("whole");
    expect(await played([[4, 0]], { seconds: 0 })).toBe("whole");
    expect(await played([[4, 0]], { seconds: NOTHING / OWN })).toBe("whole");
    // But the film goes on until then.
    expect(
      await ask(
        track("vide", { parts: [[4, 0]] }),
        track("soun", { parts: [[1], [0, 5]] }),
      ),
    ).toEqual({ picture: "cut", sound: "whole" });
    expect(
      await ask(
        track("vide", { parts: [[5, 0]] }),
        track("soun", { parts: [[0, 5]] }),
      ),
    ).toEqual({ picture: "ended", sound: "whole" });
  });

  it("is also found where numbers can be larger", async () => {
    const isLong = true;
    expect(await played([[10, 0]], { isLong })).toBe("whole");
    expect(await played([[0.5], [9.5, 0.5]], { isLong })).toBe("whole");
    expect(await played([[4, 0]], { isLong })).toBe("cut");
    expect(
      await played(
        [
          [3, 0],
          [5, 5],
        ],
        { isLong },
      ),
    ).toBe("cut");
  });

  it("only depends on tracks that somebody sees or hears", async () => {
    const parts = [
      [3, 0],
      [5, 5],
    ] as const;
    expect(
      await ask(track("vide"), track("text", { parts }), track("tmcd")),
    ).toEqual({ picture: "whole", sound: "whole" });
    // One of two languages is reason enough to be careful.
    expect(
      await ask(track("vide"), track("soun"), track("soun", { parts })),
    ).toEqual({ picture: "whole", sound: "cut" });
  });

  it("does not depend on how long a list says that it is", async () => {
    const count = 2 ** 32 - 1;
    expect(await played([[10, 0]], { count })).toBe("whole");
    expect(await played([[1], [4, 3]], { count })).toBe("cut");
    expect(await played([], {})).toBe("whole");
  });

  it("is known for real files, too", async () => {
    const format = new Mp4OutputFormat({ fastStart: false });
    const film = await makeMedia(format, { picture: "avc", sound: "aac" });
    expect(await editsOf(film)).toEqual({ picture: "whole", sound: "whole" });
    const cut = [
      [0.3, 0],
      [0.2, 0.7],
    ] as const;
    expect(await editsOf(await withEdits(film, { vide: cut }))).toEqual({
      picture: "cut",
      sound: "whole",
    });
    expect(await editsOf(await withEdits(film, { soun: cut }))).toEqual({
      picture: "whole",
      sound: "cut",
    });
  });
});
