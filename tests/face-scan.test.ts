import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import {
  LOOKS_PER_SECOND,
  scanFaces,
  seenStretchError,
  timeOfLook,
  type FaceSearch,
  type SeenStretch,
  type Stretch,
} from "../src/lib/face-scan";
import { closerRects } from "../src/lib/face-tiles";
import type { FrameReader } from "../src/lib/frame-reader";

const size = { width: 1920, height: 1080 };
const PART_SCALE = closerRects(size.width, size.height)[0].w / 256;
const RATE = 30;

beforeAll(() => {
  // Only what the scan uses of it.
  vi.stubGlobal(
    "ImageData",
    class {
      data: Uint8ClampedArray;
      constructor(
        public width: number,
        public height: number,
      ) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
});
afterAll(() => vi.unstubAllGlobals());

type Scene = {
  /** How bright the picture is at some time, from 0 to 255. */
  light?: (time: number) => number;
  /** Where the middles of the faces are, in pixels of the video. */
  faces?: (time: number) => Somebody[];
};
/** A print only looks like a face to the model that finds them. */
type Somebody = { x: number; y: number; size?: number; print?: boolean };
const FACE = 200;
/** Faces have to fill this much of what the model sees. */
const TOO_SMALL = 0.08;

/** A video that is only described, with what the scan asks of it. */
function film({ light = () => 90, faces = () => [] }: Scene) {
  const asked = { times: [] as number[], between: [] as number[][] };
  let now = 0;
  let closed = false;
  const picture = (width: number, height: number, time: number) => {
    const image = new ImageData(width, height);
    image.data.fill(light(time));
    return image;
  };
  /** Which part of the video a picture shows. */
  const views = new WeakMap<
    ImageData,
    { x: number; y: number; scale: number }
  >();
  const reader: Pick<FrameReader, "at" | "between"> & {
    close: FrameReader["close"];
  } = {
    async *at(times) {
      try {
        for (const time of times) {
          asked.times.push(time);
          now = time;
          const small = picture(640, 360, time);
          views.set(small, { x: 0, y: 0, scale: 3 });
          yield {
            time,
            small,
            part(x, y, side, pixels) {
              const image = picture(pixels, pixels, time);
              views.set(image, { x, y, scale: side / pixels });
              return image;
            },
          };
        }
      } finally {
        closed = true;
      }
    },
    async *between(from, to) {
      asked.between.push([from, to]);
      for (
        let number = Math.ceil(from * RATE - 1e-6);
        number / RATE < to;
        number++
      )
        yield {
          time: number / RATE,
          small: picture(160, 90, number / RATE),
        };
    },
    close: () => {},
  };
  const looked = {
    everywhere: [] as number[],
    /** Times at which parts of the picture were searched in full size. */
    closer: [] as number[],
    closeUps: 0,
    mouths: 0,
  };
  const seenIn = (image: ImageData) => {
    const view = views.get(image)!;
    return faces(now).flatMap(({ x, y, size = FACE, print }) => {
      const box = {
        x: (x - size / 2 - view.x) / view.scale,
        y: (y - size / 2 - view.y) / view.scale,
        w: size / view.scale,
        h: size / view.scale,
      };
      const inside =
        box.x + box.w > 0 &&
        box.y + box.h > 0 &&
        box.x < image.width &&
        box.y < image.height;
      return inside && box.h > image.height * TOO_SMALL
        ? [{ box, confidence: print ? 0.65 : 0.9, print }]
        : [];
    });
  };
  const search: FaceSearch = {
    faces(image) {
      const view = views.get(image);
      // Parts of the small picture are searched as well; nobody is there.
      if (!view) return [];
      if (image.width === 640) looked.everywhere.push(now);
      else if (view.scale === PART_SCALE) {
        if (looked.closer.at(-1) !== now) looked.closer.push(now);
      } else looked.closeUps++;
      return seenIn(image);
    },
    mouth(image) {
      looked.mouths++;
      const middle = image.width / 2;
      const [nearest] = seenIn(image)
        .map(({ box, print }) => ({
          print,
          away: Math.hypot(
            box.x + box.w / 2 - middle,
            box.y + box.h / 2 - middle,
          ),
        }))
        .sort((a, b) => a.away - b.away);
      return nearest && !nearest.print ? 0.05 : undefined;
    },
  };
  return { reader, search, asked, looked, isClosed: () => closed };
}

async function scan(
  { reader, search }: ReturnType<typeof film>,
  stretches: Stretch[],
  options: { onLook?: () => void; signal?: AbortSignal } = {},
) {
  const seen: SeenStretch[] = [];
  for await (const stretch of scanFaces(reader, search, stretches, size, {
    onLook: options.onLook ?? (() => {}),
    signal: options.signal ?? new AbortController().signal,
  }))
    seen.push(stretch);
  return seen;
}

describe("looking through a video for faces", () => {
  it("takes every look that was asked for, stretch by stretch", async () => {
    const video = film({ faces: () => [{ x: 900, y: 500 }] });
    const stretches = [
      { first: 5, last: 7 },
      { first: 20, last: 20 },
    ];
    const onLook = vi.fn();
    const seen = await scan(video, stretches, { onLook });
    expect(video.asked.times).toEqual([5, 6, 7, 20].map(timeOfLook));
    expect(onLook).toHaveBeenCalledTimes(4);
    expect(seen.map(({ first, last }) => ({ first, last }))).toEqual(stretches);
    expect(seen[0].looks.map(({ time }) => time)).toEqual([1, 1.2, 1.4]);
    const [face] = seen[0].looks[1].faces;
    expect(face.x).toBeCloseTo(800, 3);
    expect(face.y).toBeCloseTo(400, 3);
    expect(face.width).toBeCloseTo(FACE, 3);
    expect(video.isClosed()).toBe(true);
  });

  it("only looks around known faces, and everywhere once a second", async () => {
    const video = film({ faces: (time) => [{ x: 600 + 80 * time, y: 500 }] });
    const [{ looks }] = await scan(video, [{ first: 0, last: 10 }]);
    expect(video.looked.everywhere).toEqual([0, 1, 2]);
    expect(video.looked.closeUps).toBe(8);
    for (const { time, faces } of looks)
      expect(faces[0].x + FACE / 2).toBeCloseTo(600 + 80 * time, 3);
    // A mouth shows once a second that this is a person. It need not talk.
    expect(video.looked.mouths).toBe(3);
    expect(looks.map(({ faces: [{ mouth }] }) => mouth)).toEqual(
      looks.map((_, look) => (look % 5 ? undefined : 0.05)),
    );
    expect(video.looked.closer).toEqual([]);
  });

  it("looks closer now and then while nobody is there", async () => {
    const video = film({
      faces: (time) =>
        time < 1.7 ? [] : [{ x: 1_210, y: 610, size: 60 - 10 * (time - 1.7) }],
    });
    const [{ looks }] = await scan(video, [{ first: 0, last: 14 }]);
    expect(video.looked.everywhere).toEqual([0, 1, 2]);
    expect(video.looked.closer).toEqual([0, 2]);
    expect(looks.map(({ faces }) => faces.length)).toEqual([
      ...Array(10).fill(0),
      ...Array(5).fill(1),
    ]);
    // From then on, a small face is as easy to follow as any other.
    const [face] = looks[14].faces;
    expect(face.x + face.width / 2).toBeCloseTo(1_210, 3);
    expect(face.width).toBeCloseTo(49, 3);
    expect(face.confidence).toBe(0.9);
  });

  it("does not let a print on a wall hide somebody small", async () => {
    const video = film({
      faces: () => [
        { x: 300, y: 300, print: true },
        { x: 1_500, y: 700, size: 60 },
      ],
    });
    const [{ looks }] = await scan(video, [{ first: 0, last: 4 }]);
    for (const { faces } of looks) {
      const [person, print] = faces.toSorted((a, b) => a.width - b.width);
      expect(person.x + person.width / 2).toBeCloseTo(1_500, 3);
      expect(person.mouth).toBe(0.05);
      expect(print.mouth).toBeNull();
    }
    expect(video.looked.closer).toEqual([0]);
  });

  it("looks at mouths as soon as there are two people", async () => {
    const video = film({
      faces: (time) => [
        { x: 500, y: 500 },
        ...(time >= 1 ? [{ x: 1_400, y: 500 }] : []),
      ],
    });
    const [{ looks }] = await scan(video, [{ first: 0, last: 9 }]);
    expect(looks.map(({ faces }) => faces.length)).toEqual([
      1, 1, 1, 1, 1, 2, 2, 2, 2, 2,
    ]);
    expect(looks[7].faces.every(({ mouth }) => mouth === 0.05)).toBe(true);
    expect(video.looked.mouths).toBe(11);
  });

  it("looks everywhere again as soon as somebody is gone", async () => {
    const video = film({
      faces: (time) =>
        time < 0.5 ? [{ x: 400, y: 500 }] : [{ x: 1_500, y: 500 }],
    });
    const [{ looks }] = await scan(video, [{ first: 0, last: 4 }]);
    expect(video.looked.everywhere).toEqual([0, 0.6]);
    expect(looks[3].faces[0].x + FACE / 2).toBeCloseTo(1_500, 3);
  });

  it("expects somebody back soon who was just there, but not forever", async () => {
    const back = 6.7;
    const video = film({
      faces: (time) => (time < 0.7 || time > back ? [{ x: 900, y: 500 }] : []),
    });
    const [{ looks }] = await scan(video, [{ first: 0, last: 40 }]);
    expect(video.looked.everywhere).toEqual([
      0, 0.8, 1, 1.4, 2.2, 3.2, 4.2, 5.2, 6.2, 7.2,
    ]);
    expect(looks.findLast(({ faces }) => !faces.length)!.time).toBe(7);
  });

  it("knows the exact picture that a camera cut begins with", async () => {
    const cut = 41 / RATE;
    const video = film({
      light: (time) => (time < cut - 1e-6 ? 60 : 160),
      faces: (time) => [{ x: time < cut ? 500 : 1_300, y: 500 }],
    });
    const [{ cuts, looks }] = await scan(video, [{ first: 0, last: 14 }]);
    expect(cuts).toEqual([cut]);
    expect(video.asked.between).toHaveLength(1);
    // A new picture is no place to look for old faces.
    expect(video.looked.everywhere).toContain(timeOfLook(7));
    expect(looks[7].faces[0].x + FACE / 2).toBeCloseTo(1_300, 3);
  });

  it("does not take a fast movement for a cut, nor a slow fade", async () => {
    // Fast: a third of a second, all of it at about the same speed.
    const swing = film({
      light: (time) => 60 + 100 * Math.max(0, Math.min(1, (time - 1) / 0.33)),
    });
    expect((await scan(swing, [{ first: 0, last: 12 }]))[0].cuts).toEqual([]);
    const fade = film({ light: (time) => 40 + 60 * time });
    expect((await scan(fade, [{ first: 0, last: 12 }]))[0].cuts).toEqual([]);
    expect(fade.asked.between).toEqual([]);
  });

  it("goes on where a video has no pictures", async () => {
    const video = film({ faces: () => [{ x: 900, y: 500 }] });
    const { at } = video.reader;
    video.reader.at = async function* (times) {
      for await (const frame of at(times))
        yield frame && frame.time > 0.5 && frame.time < 1.1 ? null : frame;
    };
    const onLook = vi.fn();
    const [{ looks }] = await scan(video, [{ first: 0, last: 8 }], { onLook });
    expect(looks.map(({ time }) => time)).toEqual([0, 0.2, 0.4, 1.2, 1.4, 1.6]);
    expect(onLook).toHaveBeenCalledTimes(9);
  });

  it("stops between two looks, and closes what it reads", async () => {
    const video = film({});
    const controller = new AbortController();
    let looks = 0;
    const running = scan(video, [{ first: 0, last: 50 }], {
      signal: controller.signal,
      onLook: () => {
        if (++looks === 3) controller.abort();
      },
    });
    await expect(running).rejects.toThrow(/abort/i);
    expect(looks).toBe(3);
    expect(video.isClosed()).toBe(true);
  });
});

describe("what comes back from a search", () => {
  const input = { ...size, stretches: [{ first: 5, last: 7 }] };
  const face = { x: 10, y: 20, width: 100, height: 120, confidence: 0.9 };
  const unsure = { ...face, x: 900, mouth: null };
  const good: SeenStretch = {
    first: 5,
    last: 7,
    looks: [
      { time: 1, faces: [face] },
      { time: 1.2, faces: [] },
      { time: 1.4, faces: [{ ...face, x: -40, mouth: 0.1 }, unsure] },
    ],
    cuts: [1.3],
  };
  const problem = (changes: Partial<SeenStretch>, index = 0) =>
    seenStretchError({ ...good, ...changes }, input, index);

  it("is taken as it is if it makes sense", () => {
    expect(problem({})).toBeUndefined();
    expect(problem({ looks: [], cuts: [] })).toBeUndefined();
  });

  it.each<[string, Partial<SeenStretch>]>([
    ["another stretch", { last: 8 }],
    ["looks out of order", { looks: [good.looks[1], good.looks[0]] }],
    ["looks from elsewhere", { looks: [{ time: 0.6, faces: [] }] }],
    ["cuts from elsewhere", { cuts: [1 + 3 / LOOKS_PER_SECOND] }],
    ["cuts out of order", { cuts: [1.3, 1.1] }],
    ["no numbers", { looks: [{ time: 1, faces: [{ ...face, x: NaN }] }] }],
    ["flat faces", { looks: [{ time: 1, faces: [{ ...face, height: 0 }] }] }],
    [
      "faces outside of the picture",
      { looks: [{ time: 1, faces: [{ ...face, x: 1_920 }] }] },
    ],
    [
      "impossible mouths",
      { looks: [{ time: 1, faces: [{ ...face, mouth: -1 }] }] },
    ],
  ])("is refused with %s", (_, changes) => {
    expect(problem(changes)).toMatch(/could not be read/);
  });

  it("is refused when nobody asked for it", () => {
    expect(problem({}, 1)).toMatch(/could not be read/);
  });
});
